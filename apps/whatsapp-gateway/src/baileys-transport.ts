import { randomUUID } from 'node:crypto';
import makeWASocket, { Browsers, DisconnectReason, fetchLatestWaWebVersion, getBinaryNodeChild } from '@whiskeysockets/baileys';
import type { AuthenticationCreds, AuthenticationState, BinaryNode, ConnectionState, UserFacingSocketConfig } from '@whiskeysockets/baileys';
import pino from 'pino';
import type { installDependencyGuard } from './dependency-guard.js';
import type { BaileysEventMap, WAMessageUpdate } from '@whiskeysockets/baileys';
import type { DeliveryReceipt } from './queue-types.js';
import { receiptFromMessageAck, receiptFromStatus } from './delivery-receipts.js';
import { receiptTraceId, writeReceiptDiagnostic } from './receipt-trace.js';

type Guard = ReturnType<typeof installDependencyGuard>;
type Update = Partial<ConnectionState>;
type Socket = {
  ws: {
    on(event: 'CB:receipt', listener: (node: { attrs: Record<string, string> }) => void): unknown;
    on(event: 'frame', listener: (frame: BinaryNode | Uint8Array) => void): unknown;
    on(event: 'message', listener: () => void): unknown;
    off(event: 'CB:receipt', listener: (node: { attrs: Record<string, string> }) => void): unknown;
    off(event: 'frame', listener: (frame: BinaryNode | Uint8Array) => void): unknown;
    off(event: 'message', listener: () => void): unknown;
  };
  ev: {
    on(event: 'creds.update', listener: (update: Partial<AuthenticationCreds>) => void): unknown;
    on(event: 'connection.update', listener: (update: Update) => void): unknown;
    on(event: 'messages.update', listener: (updates: WAMessageUpdate[]) => void): unknown;
    on(event: 'messages.upsert', listener: (update: BaileysEventMap['messages.upsert']) => void): unknown;
    on(event: 'message-receipt.update', listener: (updates: BaileysEventMap['message-receipt.update']) => void): unknown;
    off(event: 'creds.update', listener: (update: Partial<AuthenticationCreds>) => void): unknown;
    off(event: 'connection.update', listener: (update: Update) => void): unknown;
    off(event: 'messages.update', listener: (updates: WAMessageUpdate[]) => void): unknown;
    off(event: 'messages.upsert', listener: (update: BaileysEventMap['messages.upsert']) => void): unknown;
    off(event: 'message-receipt.update', listener: (updates: BaileysEventMap['message-receipt.update']) => void): unknown;
  };
  end(error: Error | undefined): Promise<void>;
  requestPairingCode(phone: string): Promise<string>;
  sendMessage(jid: string, content: { text: string }, options?: { messageId?: string }): Promise<{ key?: { id?: string | null } } | undefined>;
};
type SocketMaker = (options: UserFacingSocketConfig) => Socket;

// Accept only bounded counts from protocol attributes, never their raw values.
function diagnosticCount(value: string | undefined): number | 'tidak_diketahui' {
  return value && /^\d{1,9}$/.test(value) ? Number(value) : 'tidak_diketahui';
}

// Experimental factory; importing does not start a socket. The caller must
// install one process-wide guard whose fatal callback fences every connection.
// Never use this experimental service with production sessions.
export function createBaileysTransportFactory(guard: Guard, makeSocket: SocketMaker = makeWASocket,
  resolveVersion = makeSocket === makeWASocket ? () => fetchLatestWaWebVersion({ signal: AbortSignal.timeout(10000) }) : undefined) {
  return async ({ auth, onCredentials, onConnection, onReceipt, onReceiptObservation, onMessage, mode = 'resume', onPairingReady, onPairingQr }: {
    auth: AuthenticationState;
    onCredentials(update: Partial<AuthenticationCreds>): void;
    onConnection(state: 'connecting' | 'open' | 'close', reason?: 'restart_required', disconnectCode?: number): void;
    onReceipt?(messageId: string, receipt: DeliveryReceipt, traceId?: string): void;
    onReceiptObservation?(messageId: string | undefined, kind: string, traceId?: string): void;
    onMessage?(message: { id?: string; remoteJid?: string; fromMe?: boolean; text?: string }): void;
    mode?: 'resume' | 'pair-code' | 'pair-qrcode' | 'pair-resume';
    onPairingReady?(): void;
    onPairingQr?(qr: string): void;
  }) => {
    if (!guard.isActive() || guard.isFailed()) throw new Error('Dependency guard unavailable');
    if (mode === 'resume' && (!auth.creds.registered || !auth.creds.me?.id || !auth.creds.account)) throw new Error('Session is not linked');
    if (mode === 'pair-resume' && (!auth.creds.me?.id || !auth.creds.account)) throw new Error('Session is not linked');
    if ((mode === 'pair-code' || mode === 'pair-qrcode') && (auth.creds.registered || auth.creds.me?.id || auth.creds.account || auth.creds.pairingCode)) throw new Error('Session is not new');

    const resolved = resolveVersion ? await resolveVersion() : undefined;
    if (resolved && (!resolved.isLatest || !Array.isArray(resolved.version) || resolved.version.length !== 3 || !resolved.version.every((part) => Number.isSafeInteger(part) && part > 0))) throw new Error('WhatsApp Web version unavailable');
    if (!guard.isActive() || guard.isFailed()) throw new Error('Dependency guard unavailable');
    const logger = pino({ level: 'silent' });
    // Baileys may log sensitive objects. Keep all methods silent. A per-message
    // decrypt failure is handled by Baileys as a ciphertext stub, not a socket-
    // fatal error, so it must not fence every linked session.
    logger.error = (() => {}) as typeof logger.error;
    logger.child = (() => logger) as unknown as typeof logger.child;
    const socket = makeSocket({
      auth,
      ...(resolved ? { version: resolved.version } : {}),
      logger,
      browser: Browsers.ubuntu('Chrome'),
      printQRInTerminal: false,
      syncFullHistory: false,
      shouldSyncHistoryMessage: () => false,
      markOnlineOnConnect: false,
      fireInitQueries: false,
      enableRecentMessageCache: false,
      enableAutoSessionRecreation: false,
      getMessage: async () => undefined
    });
    const socketTag = randomUUID();
    let closing = false;
    let acceptingCredentials = true;
    let closingPromise: Promise<void> | undefined;
    let frameSummary: ReturnType<typeof setInterval> | undefined;
    let connectionStatus: 'connecting' | 'open' | 'close' = 'connecting';
    let offlineSyncComplete = false;
    let incomingWebSocketMessages = 0;
    let decodedFrames = 0;
    let decodedNodes = 0;
    let decodedReceiptNodes = 0;
    const trackedMessageTraces = new Set<string>();
    const rememberTrackedMessage = (messageId: string | undefined) => {
      const traceId = receiptTraceId(messageId);
      if (!traceId) return traceId;
      trackedMessageTraces.add(traceId);
      if (trackedMessageTraces.size > 64) trackedMessageTraces.delete(trackedMessageTraces.values().next().value!);
      return traceId;
    };
    const emitFrameSummary = () => {
      writeReceiptDiagnostic(`socket=${socketTag} tahap=frame_ringkasan koneksi=${connectionStatus} sinkron_offline=${offlineSyncComplete ? 'selesai' : 'belum_teramati'} ws_pesan=${incomingWebSocketMessages} frame_decode=${decodedFrames} node_decode=${decodedNodes} node_receipt=${decodedReceiptNodes}`);
      incomingWebSocketMessages = 0;
      decodedFrames = 0;
      decodedNodes = 0;
      decodedReceiptNodes = 0;
    };
    // Continue accepting credential updates while end() runs; they are flushed
    // by the manager before auth closes. Later updates are not guaranteed to
    // be observable, which is why transport reuse is still fenced.
    const creds = (update: Partial<AuthenticationCreds>) => { if (acceptingCredentials) onCredentials(update); };
    const connection = (update: Update) => {
      if (closing) {
        if (update.connection === 'connecting' || update.connection === 'open' || update.connection === 'close') writeReceiptDiagnostic(`socket=${socketTag} tahap=koneksi keputusan=abaikan alasan=transport_menutup status=${update.connection}`);
        return;
      }
      if (update.connection === 'connecting' || update.connection === 'open' || update.connection === 'close') connectionStatus = update.connection;
      if (update.receivedPendingNotifications === true) {
        offlineSyncComplete = true;
        writeReceiptDiagnostic(`socket=${socketTag} tahap=sinkron_offline status=selesai`);
      }
      // QR data is a secret inference: it is only a readiness signal in
      // code mode. In QR mode it goes solely to the manager's in-memory slot
      // for the authorized dashboard poll; never log, print, or store it.
      if (mode === 'pair-code' && typeof update.qr === 'string' && update.qr.length > 0) onPairingReady?.();
      if (mode === 'pair-qrcode' && typeof update.qr === 'string' && update.qr.length > 0) onPairingQr?.(update.qr);
      if (update.connection === 'connecting' || update.connection === 'open' || update.connection === 'close') {
        writeReceiptDiagnostic(`socket=${socketTag} tahap=koneksi status=${update.connection} listener=aktif`);
        const error = update.lastDisconnect?.error as { output?: { statusCode?: unknown } } | undefined;
        const reason = update.connection === 'close' && error?.output?.statusCode === DisconnectReason.restartRequired ? 'restart_required' : undefined;
        const value = error?.output?.statusCode;
        const code = update.connection === 'close' && typeof value === 'number' && [401, 403, 405, 408, 428, 440, 500, 503, 515, 516].includes(value) ? value : undefined;
        onConnection(update.connection, reason, code);
      }
    };
    const reportStatus = (key: WAMessageUpdate['key'], status: unknown, source: 'update' | 'upsert') => {
      if (status === undefined || status === null) return;
      const receipt = receiptFromStatus(status);
      const statusName = status === 2 ? 'server' : status === 3 ? 'delivered' : status === 4 ? 'read' : status === 5 ? 'played' : 'other';
      const direction = key.fromMe === true ? 'outgoing' : key.fromMe === false ? 'incoming' : 'unspecified';
      const messageId = typeof key.id === 'string' && key.id ? key.id : undefined;
      const traceId = receiptTraceId(messageId);
      const decision = !receipt ? 'bukan_receipt' : key.fromMe !== true ? 'abaikan_bukan_keluar' : !messageId ? 'abaikan_tanpa_id' : 'teruskan';
      // Metadata only: never print message IDs, numbers, JIDs or content.
      writeReceiptDiagnostic(`socket=${socketTag} tahap=status_baileys sumber=${source} status=${statusName} arah=${direction} id=${messageId ? 'ada' : 'tidak'} korelasi=${traceId ?? 'tidak_ada'} keputusan=${decision}`);
      if (receipt && key.fromMe === true && messageId) onReceipt?.(messageId, receipt, traceId);
    };
    const messages = (updates: WAMessageUpdate[]) => {
      if (closing) { writeReceiptDiagnostic(`socket=${socketTag} tahap=messages_update keputusan=abaikan alasan=transport_menutup`); return; }
      if (!Array.isArray(updates)) return;
      for (const { key, update } of updates) {
        if (key && update) reportStatus(key, update.status, 'update');
      }
    };
    // Baileys may merge a buffered messages.update into messages.upsert.
    const upsert = (update: BaileysEventMap['messages.upsert']) => {
      if (closing) { writeReceiptDiagnostic(`socket=${socketTag} tahap=messages_upsert keputusan=abaikan alasan=transport_menutup`); return; }
      if (!Array.isArray(update.messages)) return;
      for (const message of update.messages) {
        if (!message.key) continue;
        reportStatus(message.key, message.status, 'upsert');
        // GW-09: teruskan teks pesan masuk (privat) ke handler perintah.
        // Isi pesan/nomor tidak pernah dicatat; hanya korelasi bertoken.
        if (message.key.fromMe === true || !onMessage) continue;
        const rawContent = (message.message as { ephemeralMessage?: { message?: unknown } } | undefined)?.ephemeralMessage?.message ?? message.message;
        const content = rawContent as { conversation?: unknown; extendedTextMessage?: { text?: unknown } } | undefined;
        const text = typeof content?.conversation === 'string' ? content.conversation
          : typeof content?.extendedTextMessage?.text === 'string' ? content.extendedTextMessage.text : undefined;
        const id = typeof message.key.id === 'string' && message.key.id ? message.key.id : undefined;
        if (!text || !id) continue;
        const altJid = (message.key as { remoteJidAlt?: unknown }).remoteJidAlt;
        const remoteJid = typeof altJid === 'string' && altJid ? altJid : typeof message.key.remoteJid === 'string' ? message.key.remoteJid : undefined;
        const traceId = receiptTraceId(id);
        writeReceiptDiagnostic(`socket=${socketTag} tahap=pesan_masuk keputusan=teruskan korelasi=${traceId ?? 'tidak_ada'}`);
        onMessage({ id, remoteJid, fromMe: false, text });
      }
    };
    const messageReceiptUpdates = (updates: BaileysEventMap['message-receipt.update']) => {
      if (closing) { writeReceiptDiagnostic(`socket=${socketTag} tahap=message_receipt_update keputusan=abaikan alasan=transport_menutup`); return; }
      if (!Array.isArray(updates)) return;
      for (const { key, receipt } of updates) {
        if (!key || !receipt) continue;
        const kind = receipt.readTimestamp !== undefined ? 'read' : receipt.receiptTimestamp !== undefined ? 'delivered' : receipt.playedTimestamp !== undefined ? 'played' : 'other';
        const messageId = typeof key.id === 'string' && key.id ? key.id : undefined;
        const traceId = receiptTraceId(messageId);
        const direction = key.fromMe === true ? 'outgoing' : key.fromMe === false ? 'incoming' : 'unspecified';
        writeReceiptDiagnostic(`socket=${socketTag} tahap=status_baileys sumber=message_receipt_update status=${kind} arah=${direction} id=${messageId ? 'ada' : 'tidak'} korelasi=${traceId ?? 'tidak_ada'} keputusan=observasi_partisipan`);
        onReceiptObservation?.(messageId, kind, traceId);
      }
    };
    // Baileys emits this after Noise decryption and BinaryNode decoding, before
    // routing a decoded node to callbacks such as CB:receipt. Never retain or
    // print node contents or attributes other than a private correlation token.
    const decodedFrame = (frame: BinaryNode | Uint8Array) => {
      if (closing) return;
      decodedFrames += 1;
      if (frame instanceof Uint8Array) return;
      decodedNodes += 1;
      // Baileys rc14 emits messages.update on bad message ACKs, but does not
      // publish a status for successful server ACKs. This is confirmation of
      // server acceptance only; device delivery and reads use receipt events.
      const ack = receiptFromMessageAck(frame);
      if (ack) {
        const messageId = frame.attrs.id;
        const traceId = receiptTraceId(messageId);
        writeReceiptDiagnostic(`socket=${socketTag} tahap=ack_pesan status=${ack} korelasi=${traceId ?? 'tidak_ada'}`);
        onReceipt?.(messageId, ack, traceId);
        return;
      }
      // A stuck offline batch or an unacknowledged top-level status can stop
      // live receipts while the transport is still open (Baileys #2954/#2858).
      if (frame.tag === 'ib') {
        const preview = getBinaryNodeChild(frame, 'offline_preview');
        if (preview) {
          writeReceiptDiagnostic(`socket=${socketTag} tahap=sinkron_offline status=preview tertunda=${diagnosticCount(preview.attrs.count)} receipt=${diagnosticCount(preview.attrs.receipt)} status_kontak=${diagnosticCount(preview.attrs.status)}`);
        }
      } else if (frame.tag === 'status') {
        writeReceiptDiagnostic(`socket=${socketTag} tahap=frame_decode jenis=status_kontak atribut_offline=${frame.attrs.offline === undefined ? 'tidak_ada' : 'ada'}`);
      } else if (frame.tag === 'stream:error' && getBinaryNodeChild(frame, 'ack')?.attrs.class === 'status') {
        writeReceiptDiagnostic(`socket=${socketTag} tahap=frame_decode jenis=stream_error_ack_status`);
      }
      if (frame.tag !== 'receipt') return;
      decodedReceiptNodes += 1;
      const type = frame.attrs?.type;
      const kind = type === undefined ? 'delivery' : ['read', 'read-self', 'played', 'sender', 'retry'].includes(type) ? type : 'other';
      const messageId = typeof frame.attrs?.id === 'string' && frame.attrs.id ? frame.attrs.id : undefined;
      const traceId = receiptTraceId(messageId);
      writeReceiptDiagnostic(`socket=${socketTag} tahap=frame_decode jenis=${kind} id=${messageId ? 'ada' : 'tidak'} korelasi=${traceId ?? 'tidak_ada'} target=${traceId && trackedMessageTraces.has(traceId) ? 'ya' : 'tidak'} keputusan=node_receipt_terurai`);
    };
    const incomingMessage = () => { incomingWebSocketMessages += 1; };
    // Observe only the event category and match it in the queue; never log raw
    // nodes, IDs, JIDs, message contents or phone numbers.
    const rawReceipt = (node: { attrs: Record<string, string> }) => {
      if (closing) { writeReceiptDiagnostic(`socket=${socketTag} tahap=cb_receipt keputusan=abaikan alasan=transport_menutup`); return; }
      if (!node?.attrs) { writeReceiptDiagnostic(`socket=${socketTag} tahap=cb_receipt keputusan=abaikan alasan=attrs_tidak_valid`); return; }
      const type = node.attrs.type;
      const kind = type === undefined ? 'delivery' : ['read', 'read-self', 'played', 'sender', 'retry'].includes(type) ? type : 'other';
      const id = typeof node.attrs.id === 'string' && node.attrs.id ? node.attrs.id : undefined;
      const traceId = receiptTraceId(id);
      writeReceiptDiagnostic(`socket=${socketTag} tahap=cb_receipt jenis=${kind} id=${id ? 'ada' : 'tidak'} korelasi=${traceId ?? 'tidak_ada'} keputusan=teramati`);
      onReceiptObservation?.(id, kind, traceId);
    };
    socket.ev.on('creds.update', creds);
    socket.ev.on('connection.update', connection);
    socket.ev.on('messages.update', messages);
    socket.ev.on('messages.upsert', upsert);
    socket.ev.on('message-receipt.update', messageReceiptUpdates);
    socket.ws.on('CB:receipt', rawReceipt);
    socket.ws.on('frame', decodedFrame);
    socket.ws.on('message', incomingMessage);
    frameSummary = setInterval(emitFrameSummary, 15_000);
    frameSummary.unref();
    writeReceiptDiagnostic(`socket=${socketTag} tahap=transport_listener keputusan=aktif`);
    if (guard.isFailed() || !guard.isActive()) {
      closing = true;
      writeReceiptDiagnostic(`socket=${socketTag} tahap=transport_listener keputusan=menutup alasan=dependency_guard`);
      try { await socket.end(undefined); }
      finally {
        acceptingCredentials = false;
        socket.ev.off('creds.update', creds);
        socket.ev.off('connection.update', connection);
        socket.ev.off('messages.update', messages);
        socket.ev.off('messages.upsert', upsert);
        socket.ev.off('message-receipt.update', messageReceiptUpdates);
        socket.ws.off('CB:receipt', rawReceipt);
        socket.ws.off('frame', decodedFrame);
        socket.ws.off('message', incomingMessage);
        if (frameSummary) clearInterval(frameSummary);
      }
      throw new Error('Dependency guard unavailable');
    }
    return {
      // end() does not prove every in-flight Signal operation has drained.
      // Until proven, manager must not allow reuse in this process.
      quiescenceUnproven: true as const,
      async requestPairingCode(phone: string) {
        if (mode !== 'pair-code' || closing || !/^[1-9]\d{7,14}$/.test(phone)) throw new Error('Pairing unavailable');
        return socket.requestPairingCode(phone);
      },
      async sendText(phone: string, text: string, messageId?: string) {
        if (closing || !/^[1-9]\d{7,14}$/.test(phone) || !text.trim() || Buffer.byteLength(text) > 512) throw new Error('Invalid message');
        const traceId = rememberTrackedMessage(messageId);
        if (traceId) writeReceiptDiagnostic(`socket=${socketTag} tahap=pesan_dikirim jejak=${traceId} keputusan=menunggu_frame_receipt`);
        const result = await socket.sendMessage(`${phone}@s.whatsapp.net`, { text }, messageId ? { messageId } : undefined);
        return typeof result?.key?.id === 'string' && result.key.id.length > 0 && (!messageId || result.key.id === messageId);
      },
      close() {
        if (closingPromise) return closingPromise;
        closing = true;
        closingPromise = (async () => {
          emitFrameSummary();
          if (frameSummary) clearInterval(frameSummary);
          writeReceiptDiagnostic(`socket=${socketTag} tahap=transport_listener keputusan=menutup`);
          try { await socket.end(undefined); }
          finally {
            acceptingCredentials = false;
            socket.ev.off('creds.update', creds);
            socket.ev.off('connection.update', connection);
            socket.ev.off('messages.update', messages);
            socket.ev.off('messages.upsert', upsert);
            socket.ev.off('message-receipt.update', messageReceiptUpdates);
            socket.ws.off('CB:receipt', rawReceipt);
            socket.ws.off('frame', decodedFrame);
            socket.ws.off('message', incomingMessage);
          }
        })();
        return closingPromise;
      }
    };
  };
}
