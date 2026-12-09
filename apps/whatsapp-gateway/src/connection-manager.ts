import type { AuthenticationCreds, AuthenticationState } from '@whiskeysockets/baileys';
import { createBaileysAuth } from './baileys-auth.js';
import type { openSessionStore } from './session-store.js';
import type { DeliveryReceipt } from './queue-types.js';
import { writeReceiptDiagnostic } from './receipt-trace.js';

type Store = Awaited<ReturnType<typeof openSessionStore>>;
type Auth = Awaited<ReturnType<typeof createBaileysAuth>>;
type Status = 'connecting' | 'pairing' | 'connected' | 'stopping' | 'failed';
type Transport = { close(): Promise<void>; requestPairingCode?(phone: string): Promise<string>; sendText?(phone: string, text: string, messageId?: string): Promise<boolean>; quiescenceUnproven?: true };
type Factory = (options: {
  auth: AuthenticationState;
  onCredentials(update: Partial<AuthenticationCreds>): void;
  onConnection(state: 'connecting' | 'open' | 'close', reason?: 'restart_required', disconnectCode?: number): void;
  onReceipt?(messageId: string, receipt: DeliveryReceipt, traceId?: string): void;
  onReceiptObservation?(messageId: string | undefined, kind: string, traceId?: string): void;
  onMessage?(message: { id?: string; remoteJid?: string; fromMe?: boolean; text?: string }): void;
  mode?: 'resume' | 'pair-code' | 'pair-qrcode' | 'pair-resume';
  onPairingReady?(): void;
  onPairingQr?(qr: string): void;
}) => Promise<Transport>;
export type IncomingMessage = { id?: string; remoteJid?: string; fromMe?: boolean; text?: string };
type PairRequest = {
  phone?: string;
  method: 'code' | 'qrcode';
  qr?: string;
  ready: boolean;
  requested: boolean;
  timer?: ReturnType<typeof setTimeout>;
  resolve?: (code: string) => void;
  reject?: (error: Error) => void;
};
type Slot = {
  status: Status; auth?: Auth; transport?: Transport; starting?: Promise<void>;
  stopping?: Promise<void>; dirty?: boolean; factoryEntered?: boolean;
  pair?: PairRequest; pairingTimer?: ReturnType<typeof setTimeout>;
  restarting?: Promise<void>; generation?: number; restartUsed?: boolean;
  diagnostic?: 'waiting_for_socket' | 'waiting_for_ready' | 'requesting_code' | 'saving_code' | 'connection_closed' | 'timeout' | 'storage_error' | 'connection_validation';
  disconnectCode?: number;
  sending?: Promise<boolean>;
  interruptSend?: () => void;
  closed?: boolean;
  reconnecting?: boolean;
  everConnected?: boolean;
};

export function createConnectionManager(store: Store, factory: Factory, {
  closeTimeoutMs = 5000, pairTimeoutMs = 45000, pairingWindowMs = 120000, sendTimeoutMs = 30000
} = {}) {
  if (![closeTimeoutMs, pairTimeoutMs, pairingWindowMs, sendTimeoutMs].every((value) => Number.isInteger(value) && value > 0)) throw new Error('Invalid timeout');
  const slots = new Map<string, Slot>();
  const reconnectTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const reconnectAttempts = new Map<string, number>();
  const receiptListeners = new Set<(sessionId: string, messageId: string, receipt: DeliveryReceipt, traceId?: string) => void>();
  const observationListeners = new Set<(sessionId: string, messageId: string | undefined, kind: string, traceId?: string) => void>();
  const messageListeners = new Set<(sessionId: string, message: IncomingMessage) => void>();
  let shuttingDown = false;
  const cannotContinue = (slot: Slot) => slot.status === 'failed' || slot.status === 'stopping' || shuttingDown;
  async function withDeadline(work: Promise<unknown>) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([work, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('Close timeout')), closeTimeoutMs); })]);
    } finally { if (timer) clearTimeout(timer); }
  }
  function settlePair(slot: Slot, error?: Error, code?: string) {
    const pair = slot.pair;
    if (!pair) return;
    slot.pair = undefined;
    if (pair.timer) clearTimeout(pair.timer);
    pair.phone = undefined;
    pair.qr = undefined;
    const resolve = pair.resolve;
    const reject = pair.reject;
    pair.resolve = undefined;
    pair.reject = undefined;
    if (error) reject?.(error);
    else if (code) resolve?.(code);
  }
  function clearPairingTimer(slot: Slot) {
    if (slot.pairingTimer) clearTimeout(slot.pairingTimer);
    slot.pairingTimer = undefined;
  }
  function failPair(id: string, slot: Slot) {
    if (!slot.pair || slots.get(id) !== slot) return;
    slot.status = 'failed';
    if (slot.diagnostic === 'waiting_for_socket' || slot.diagnostic === 'waiting_for_ready') slot.diagnostic = 'timeout';
    settlePair(slot, new Error('Pairing unavailable'));
    void stop(id).catch(() => {});
  }
  function requestCodeWhenReady(id: string, slot: Slot) {
    const pair = slot.pair;
    if (!pair || pair.method !== 'code' || !pair.ready || pair.requested || !slot.transport || !slot.auth || cannotContinue(slot)) return;
    pair.requested = true;
    slot.diagnostic = 'requesting_code';
    const phone = pair.phone;
    pair.phone = undefined;
    if (!phone || !slot.transport.requestPairingCode) { failPair(id, slot); return; }
    const transport = slot.transport;
    const auth = slot.auth;
    void (async () => {
      const code = await transport.requestPairingCode!(phone);
      // Baileys mutates auth.creds before emitting creds.update. Explicitly
      // snapshot it: the event buffer may delay listener delivery past return.
      if (!/^[A-Z0-9]{8}$/.test(code) || auth.state.creds.pairingCode !== code ||
          auth.state.creds.me?.id !== `${phone}@s.whatsapp.net`) throw new Error('Pairing unavailable');
      slot.diagnostic = 'saving_code';
      await auth.persistCredentials({});
      await auth.flush();
      if (slot.pair !== pair || cannotContinue(slot)) throw new Error('Pairing unavailable');
      if (slot.status !== 'connected') {
        slot.status = 'pairing';
        slot.pairingTimer = setTimeout(() => {
          if (slots.get(id) !== slot || slot.status !== 'pairing') return;
          slot.status = 'failed';
          void stop(id).catch(() => {});
        }, pairingWindowMs);
        slot.pairingTimer.unref();
      }
      settlePair(slot, undefined, code);
    })().catch(() => failPair(id, slot));
  }

  async function stop(id: string): Promise<void> {
    const scheduled = reconnectTimers.get(id); if (scheduled) { clearTimeout(scheduled); reconnectTimers.delete(id); }
    const slot = slots.get(id);
    if (!slot) return;
    if (slot.stopping) return slot.stopping;
    const wasFailed = slot.status === 'failed';
    slot.status = 'stopping';
    slot.interruptSend?.();
    clearPairingTimer(slot);
    settlePair(slot, new Error('Pairing stopped'));
    slot.stopping = (async () => {
      try {
        if (slot.starting) await withDeadline(slot.starting.catch(() => {}));
        if (slot.restarting) await withDeadline(slot.restarting.catch(() => {}));
        if (slot.transport) await withDeadline(slot.transport.close());
        if (slot.auth) await withDeadline(slot.auth.close());
        if (slot.factoryEntered && !slot.transport) throw new Error('Connection requires inspection');
        if (wasFailed) { slot.closed = true; slot.status = 'failed'; return; }
        if (slot.dirty) await withDeadline(store.markConnectionClean(id));
        if (slots.get(id) === slot) slots.delete(id);
      } catch {
        slot.status = 'failed';
        throw new Error('Unable to stop connection safely');
      }
    })();
    return slot.stopping;
  }

  async function reconnect(id: string, options: { autoReconnect?: boolean; mapped?: { branch: string; slot: 'primary' | 'backup' } } = {}): Promise<void> {
    const timer = reconnectTimers.get(id); if (timer) { clearTimeout(timer); reconnectTimers.delete(id); }
    const old = slots.get(id);
    if (old) {
      if (old.status !== 'failed' || old.reconnecting || !old.stopping) throw new Error('Session is not available');
      old.reconnecting = true;
      try {
        await old.stopping;
        if (!old.closed || slots.get(id) !== old || shuttingDown) throw new Error('Session is not available');
        slots.delete(id);
      } catch (error) { old.reconnecting = false; throw error; }
    }
    await start(id, { resumeLinked: true, recovering: true, ...options });
  }

  function scheduleReconnect(id: string, slot: Slot) {
    const recoverable = [408, 428, 503, 515].includes(slot.disconnectCode ?? 0) || (slot.disconnectCode === undefined && slot.diagnostic === 'waiting_for_ready');
    if (shuttingDown || !slot.everConnected || !slot.closed || !recoverable || reconnectTimers.has(id)) return;
    const tries = reconnectAttempts.get(id) ?? 0;
    const delay = Math.min(3000 * 2 ** Math.min(tries, 4), 30_000);
    const timer = setTimeout(() => {
      reconnectTimers.delete(id);
      void (async () => {
        if (shuttingDown || slots.get(id) !== slot || slot.status !== 'failed') return;
        const recovery = await store.getRecovery(id);
        if (recovery.retired || recovery.paused) return;
        const mapped = (await store.listMappedLinkedSessions()).find((entry) => entry.id === id);
        const pending = mapped ? undefined : await store.getDashboardPair(id);
        if (!mapped && !pending) return;
        reconnectAttempts.set(id, tries + 1);
        await reconnect(id, { autoReconnect: true, ...(mapped ? { mapped: { branch: mapped.branch, slot: mapped.slot } } : {}) });
      })().catch(() => {});
    }, delay);
    timer.unref(); reconnectTimers.set(id, timer);
  }

  function start(id: string, { automatic = false, pair, resumeLinked = false, mapped, recovering = false, autoReconnect = false }: { automatic?: boolean; pair?: PairRequest; resumeLinked?: boolean; mapped?: { branch: string; slot: 'primary' | 'backup' }; recovering?: boolean; autoReconnect?: boolean } = {}): Promise<void> {
    if (shuttingDown || slots.has(id) || (automatic && pair) || (resumeLinked && pair)) return Promise.reject(new Error('Session is already managed or shutting down'));
    const slot: Slot = { status: 'connecting', pair, diagnostic: 'waiting_for_socket', everConnected: recovering || resumeLinked };
    slots.set(id, slot);
    if (pair) {
      pair.timer = setTimeout(() => failPair(id, slot), pairTimeoutMs);
    }
    slot.starting = (async () => {
      try {
        slot.auth = await createBaileysAuth(store, id, () => {
          if (slot.status === 'stopping' || slot.status === 'failed') return;
          slot.status = 'failed';
          slot.diagnostic = 'storage_error';
          settlePair(slot, new Error('Pairing unavailable'));
          clearPairingTimer(slot);
          if (slot.transport) void stop(id).catch(() => {});
        });
        if (slot.status !== 'connecting' || shuttingDown) throw new Error('Connection cancelled');
        if (pair) {
          const creds = slot.auth.state.creds;
          if (creds.registered || creds.me?.id || creds.account || creds.pairingCode) throw new Error('Session is not new');
        }
        await store.markConnectionStarting(id, { automatic, resumeLinked, mapped, autoReconnect });
        slot.dirty = true;
        if (cannotContinue(slot)) throw new Error('Connection cancelled');
        slot.factoryEntered = true;
        slot.diagnostic = 'waiting_for_ready';
        const launch = async (mode: 'pair-code' | 'pair-qrcode' | 'resume' | 'pair-resume') => {
          const generation = (slot.generation ?? 0) + 1;
          slot.generation = generation;
          return factory({
          auth: slot.auth!.state,
          mode,
          onReceipt(messageId, receipt, traceId) {
            if (slot.generation !== generation || shuttingDown) {
              const reason = shuttingDown ? 'shutdown' : 'generasi_kedaluwarsa';
              writeReceiptDiagnostic(`tahap=manager_status keputusan=buang alasan=${reason} korelasi=${traceId ?? 'tidak_ada'}`);
              return;
            }
            writeReceiptDiagnostic(`tahap=manager_status keputusan=teruskan korelasi=${traceId ?? 'tidak_ada'}`);
            for (const listener of receiptListeners) listener(id, messageId, receipt, traceId);
          },
          onReceiptObservation(messageId, kind, traceId) {
            if (slot.generation !== generation || shuttingDown) {
              const reason = shuttingDown ? 'shutdown' : 'generasi_kedaluwarsa';
              writeReceiptDiagnostic(`tahap=manager_stanza keputusan=buang alasan=${reason} korelasi=${traceId ?? 'tidak_ada'}`);
              return;
            }
            writeReceiptDiagnostic(`tahap=manager_stanza keputusan=teruskan korelasi=${traceId ?? 'tidak_ada'}`);
            for (const listener of observationListeners) listener(id, messageId, kind, traceId);
          },
          onMessage(message) {
            if (slot.generation !== generation || shuttingDown) return;
            for (const listener of messageListeners) listener(id, message);
          },
          onPairingReady() {
            if (!slot.pair || cannotContinue(slot)) return;
            slot.pair.ready = true;
            requestCodeWhenReady(id, slot);
          },
          onPairingQr(qr: string) {
            // QR pairing data is a secret: keep only the latest value in
            // memory for the authorized dashboard poll, never persist or log it.
            if (!slot.pair || slot.pair.method !== 'qrcode' || cannotContinue(slot) || slot.generation !== generation) return;
            slot.pair.qr = qr;
            if (slot.status === 'connecting') {
              slot.status = 'pairing';
              slot.pairingTimer = setTimeout(() => {
                if (slots.get(id) !== slot || slot.status !== 'pairing') return;
                slot.status = 'failed';
                void stop(id).catch(() => {});
              }, pairingWindowMs);
              slot.pairingTimer.unref();
            }
          },
          onCredentials(update) {
            if (!slot.auth || slot.status === 'failed' || slot.generation !== generation) return;
            void slot.auth.persistCredentials(update).catch(() => {});
          },
          onConnection(state, reason, disconnectCode) {
            if (slot.status === 'stopping' || slot.status === 'failed' || slot.generation !== generation) return;
            if (state === 'close') {
              slot.interruptSend?.();
              if (pair && reason === 'restart_required' && !slot.restartUsed) {
                slot.restartUsed = true;
                slot.status = 'connecting';
                clearPairingTimer(slot);
                slot.restarting = Promise.resolve().then(async () => {
                  await slot.starting;
                  if (cannotContinue(slot)) return;
                  if (slot.transport) await withDeadline(slot.transport.close());
                  if (cannotContinue(slot)) return;
                  const auth = slot.auth!;
                  await auth.persistCredentials({});
                  await auth.flush();
                  if (cannotContinue(slot)) return;
                  const creds = auth.state.creds;
                  if (!creds.me?.id || !creds.account) throw new Error('Incomplete linked credentials');
                  slot.transport = await launch('pair-resume');
                  if (cannotContinue(slot)) await slot.transport.close();
                }).catch(() => {
                  if (slot.status === 'stopping') return;
                  slot.status = 'failed';
                  settlePair(slot, new Error('Pairing unavailable'));
                });
                return;
              }
              slot.diagnostic = 'connection_closed';
              slot.disconnectCode = disconnectCode;
              slot.status = 'failed';
              clearPairingTimer(slot);
              settlePair(slot, new Error('Pairing unavailable'));
              if (slot.transport) void stop(id).then(() => scheduleReconnect(id, slot)).catch(() => {});
              return;
            }
            if (state === 'connecting') {
              // Do not downgrade a pending pairing code on a repeated event.
              if (slot.status !== 'pairing') slot.status = 'connecting';
              return;
            }
            const auth = slot.auth;
            if (!auth) return;
            void auth.flush().then(() => {
              if (cannotContinue(slot) || slots.get(id) !== slot) return;
              const creds = auth.state.creds;
              if ((!pair && !creds.registered) || !creds.me?.id || !creds.account) throw new Error('Incomplete linked credentials');
              clearPairingTimer(slot);
              slot.status = 'connected';
              settlePair(slot);
              slot.everConnected = true;
              reconnectAttempts.delete(id);
            }).catch(() => {
              if (cannotContinue(slot)) return;
              slot.status = 'failed';
              slot.diagnostic = 'connection_validation';
              clearPairingTimer(slot);
              settlePair(slot, new Error('Pairing unavailable'));
              if (slot.transport) void stop(id).catch(() => {});
            });
          }
          });
        };
        slot.transport = await launch(pair ? (pair.method === 'qrcode' ? 'pair-qrcode' : 'pair-code') : 'resume');
        if (cannotContinue(slot)) throw new Error('Connection failed');
        if (pair) requestCodeWhenReady(id, slot);
      } catch (error) {
        settlePair(slot, new Error('Pairing unavailable'));
        clearPairingTimer(slot);
        if (slot.status !== 'stopping') {
          const disabled = (error as NodeJS.ErrnoException)?.code === 'RECOVERY_DISABLED' && !slot.factoryEntered && !slot.dirty;
          slot.status = 'failed';
          try {
            await slot.transport?.close();
            await slot.auth?.close();
            if (disabled && slots.get(id) === slot) slots.delete(id);
            else { slot.closed = true; slot.stopping = Promise.resolve(); if (slot.everConnected) scheduleReconnect(id, slot); }
          } catch { /* remain failed */ }
        }
        throw new Error('Unable to start connection');
      }
    })();
    return slot.starting;
  }

  function startPairCode(id: string, phone: string): Promise<string> {
    if (!/^[1-9]\d{7,14}$/.test(phone)) return Promise.reject(new Error('Invalid phone'));
    let resolve!: (code: string) => void;
    let reject!: (error: Error) => void;
    const code = new Promise<string>((res, rej) => { resolve = res; reject = rej; });
    const pair: PairRequest = { phone, method: 'code', ready: false, requested: false, resolve, reject };
    void start(id, { pair }).catch(() => {
      const slot = slots.get(id);
      if (slot?.pair === pair) settlePair(slot, new Error('Pairing unavailable'));
      else {
        pair.phone = undefined;
        pair.resolve = undefined;
        const rejectPending = pair.reject;
        pair.reject = undefined;
        rejectPending?.(new Error('Pairing unavailable'));
      }
    });
    return code;
  }

  function startPairQr(id: string): void {
    const pair: PairRequest = { method: 'qrcode', ready: false, requested: false };
    void start(id, { pair }).catch(() => {
      const slot = slots.get(id);
      if (slot?.pair === pair) settlePair(slot, new Error('Pairing unavailable'));
    });
  }

  function retire(id: string): Promise<void> {
    if (shuttingDown || slots.has(id)) {
      const error = new Error('Session is managed or shutting down') as NodeJS.ErrnoException;
      error.code = 'SESSION_BUSY';
      return Promise.reject(error);
    }
    const slot: Slot = { status: 'stopping' };
    slots.set(id, slot);
    slot.starting = store.retireSession(id);
    return slot.starting.finally(() => {
      if (!slot.stopping && slots.get(id) === slot) slots.delete(id);
    });
  }

  return {
    start,
    reconnect,
    startPairCode,
    startPairQr,
    pairingQr(id: string): string | undefined {
      const pair = slots.get(id)?.pair;
      if (!pair || pair.method !== 'qrcode' || slots.get(id)?.status !== 'pairing') return undefined;
      return pair.qr;
    },
    stop,
    retire,
    status(id: string): Status | 'disconnected' { return slots.get(id)?.status ?? 'disconnected'; },
    pairingDiagnostic(id: string) { return slots.get(id)?.diagnostic; },
    pairingDisconnectCode(id: string) { return slots.get(id)?.disconnectCode; },
    reconnectPending(id: string) { return reconnectTimers.has(id); },
    isFenced() { return shuttingDown; },
    onReceipt(listener: (sessionId: string, messageId: string, receipt: DeliveryReceipt, traceId?: string) => void) { receiptListeners.add(listener); return () => { receiptListeners.delete(listener); }; },
    onReceiptObservation(listener: (sessionId: string, messageId: string | undefined, kind: string, traceId?: string) => void) { observationListeners.add(listener); return () => { observationListeners.delete(listener); }; },
    onMessage(listener: (sessionId: string, message: IncomingMessage) => void) { messageListeners.add(listener); return () => { messageListeners.delete(listener); }; },
    async sendText(id: string, phone: string, message: string, onLate?: (result: 'submitted' | 'unknown') => void, messageId?: string): Promise<'submitted' | 'unknown' | 'unavailable' | 'busy'> {
      const slot = slots.get(id);
      if (shuttingDown || !slot || slot.status !== 'connected' || !slot.transport?.sendText) return 'unavailable';
      if (slot.sending) return 'busy';
      const work = Promise.resolve().then(() => slot.transport!.sendText!(phone, message, messageId));
      slot.sending = work;
      let timedOut = false;
      void work.then((sent) => { if (timedOut) onLate?.(sent ? 'submitted' : 'unknown'); }, () => { if (timedOut) onLate?.('unknown'); }).catch(() => {});
      void work.finally(() => { if (slot.sending === work) slot.sending = undefined; }).catch(() => {});
      let timer: ReturnType<typeof setTimeout> | undefined;
      let interrupt!: () => void;
      const interrupted = new Promise<undefined>((resolve) => { interrupt = () => { timedOut = true; resolve(undefined); }; });
      slot.interruptSend = interrupt;
      try {
        const sent = await Promise.race([work, interrupted, new Promise<undefined>((resolve) => { timer = setTimeout(() => { timedOut = true; resolve(undefined); }, sendTimeoutMs); })]);
        return sent === true ? 'submitted' : 'unknown';
      } catch { return 'unknown'; }
      finally { if (timer) clearTimeout(timer); if (slot.sending === work) slot.sending = undefined; if (slot.interruptSend === interrupt) slot.interruptSend = undefined; }
    },
    async fenceAll() {
      shuttingDown = true;
      for (const timer of reconnectTimers.values()) clearTimeout(timer); reconnectTimers.clear();
      for (const slot of slots.values()) {
        if (slot.status !== 'stopping') slot.status = 'failed';
        clearPairingTimer(slot);
        settlePair(slot, new Error('Pairing unavailable'));
      }
      await Promise.allSettled([...slots.keys()].map(stop));
    },
    async close() {
      shuttingDown = true;
      for (const timer of reconnectTimers.values()) clearTimeout(timer); reconnectTimers.clear();
      const results = await Promise.allSettled([...slots.keys()].map(stop));
      if (results.some((result) => result.status === 'rejected')) throw new Error('Connections require inspection');
      // A session that already failed and was stopped cleanly stays in the map
      // for reconnect/inspection. Shutdown must still signal that it needs
      // inspection instead of reporting a clean stop.
      if ([...slots.values()].some((slot) => slot.status === 'failed')) throw new Error('Connections require inspection');
    }
  };
}
