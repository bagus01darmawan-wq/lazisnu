import { BufferJSON } from '@whiskeysockets/baileys';
import type { AuthenticationCreds, AuthenticationState, SignalDataSet, SignalDataTypeMap } from '@whiskeysockets/baileys';
import type { openSessionStore } from './session-store.js';

type Store = Awaited<ReturnType<typeof openSessionStore>>;

// Storage adapter only: constructing it never opens a socket. A caller must
// stop its connection on ANY error, and await close before releasing the store.
// WhatsApp connection remains disabled until lifecycle/side effects are proven.
export async function createBaileysAuth(store: Store, id: string, onFailure: () => void = () => {}) {
  const creds = await store.loadCredentials(id);
  let tail: Promise<void> = Promise.resolve();
  let failed = false;
  let closed = false;
  function markFailed() {
    if (failed) return;
    failed = true;
    try { onFailure(); } catch { /* Never expose raw error or state. */ }
  }

  function operation<T>(work: () => Promise<T>): Promise<T> {
    if (closed || failed) return Promise.reject(new Error('Auth adapter unavailable'));
    const result = tail.then(async () => {
      if (failed) throw new Error('Auth adapter unavailable');
      return work();
    });
    tail = result.then(() => {}, () => { markFailed(); });
    return result;
  }
  const state: AuthenticationState = {
    creds,
    keys: {
      async get<T extends keyof SignalDataTypeMap>(type: T, ids: string[]) {
        return operation(async () => await store.getKeys(id, type, ids) as { [key: string]: SignalDataTypeMap[T] });
      },
      async set(data: SignalDataSet) {
        if (closed || failed) throw new Error('Auth adapter unavailable');
        try {
          // Snapshot on receipt, not when the delayed write eventually begins.
          const snapshot = JSON.parse(JSON.stringify(data, BufferJSON.replacer), BufferJSON.reviver) as SignalDataSet;
          return operation(() => store.setKeys(id, snapshot));
        } catch {
          markFailed();
          throw new Error('Auth adapter failed');
        }
      }
    }
  };
  return {
    state,
    persistCredentials(update: Partial<AuthenticationCreds>) {
      if (closed || failed) return Promise.reject(new Error('Auth adapter unavailable'));
      try {
        Object.assign(creds, update);
        const snapshot = JSON.parse(JSON.stringify(creds, BufferJSON.replacer), BufferJSON.reviver) as AuthenticationCreds;
        return operation(() => store.saveCredentials(id, snapshot));
      } catch {
        markFailed();
        return Promise.reject(new Error('Auth adapter failed'));
      }
    },
    async flush() {
      await tail;
      if (failed) throw new Error('Auth adapter failed');
    },
    async close() {
      closed = true;
      await tail;
      if (failed) throw new Error('Auth adapter failed');
    }
  };
}
