import { beginWrite } from './app-activity.ts';
import { applyAcknowledgement, canCorrect, skipBlocksTask, validCollectionNominal } from './domain.ts';
import type { BatchResult, CollectionEntry, CorrectionEntry, DashboardSnapshot, HistoryItem, SkipEntry, SyncTarget, VisitEntry, Workspace } from './domain.ts';

let connection: Promise<IDBDatabase> | undefined;

function database(): Promise<IDBDatabase> {
  if (!connection) {
    connection = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('lazisnu-pwa', 5);
      request.onupgradeneeded = event => {
        const db = request.result;
        if (event.oldVersion < 1) {
          db.createObjectStore('workspaces', { keyPath: 'account' });
          const entries = db.createObjectStore('collections', { keyPath: ['account', 'assignment_id'] });
          entries.createIndex('account', 'account');
        }
        if (event.oldVersion < 2) {
          const history = db.createObjectStore('history', { keyPath: ['account', 'assignment_id'] });
          history.createIndex('account', 'account');
          const corrections = db.createObjectStore('corrections', { keyPath: ['account', 'source.id'] });
          corrections.createIndex('account', 'account');
        }
        if (event.oldVersion < 3) {
          const visits = db.createObjectStore('visits', { keyPath: ['account', 'assignment_id'] });
          visits.createIndex('account', 'account');
        }
        if (event.oldVersion < 4) {
          db.createObjectStore('dashboards', { keyPath: 'account' });
          db.createObjectStore('taskOrders', { keyPath: ['account', 'period'] });
        }
        if (event.oldVersion < 5) {
          const skips = db.createObjectStore('skips', { keyPath: ['account', 'operation_id'] });
          skips.createIndex('account', 'account');
          skips.createIndex('assignment', ['account', 'assignment_id']);
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); connection = undefined; };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
    }).catch(error => {
      connection = undefined;
      throw error;
    });
  }
  return connection;
}

function waitForTransaction(transaction: IDBTransaction): Promise<void> {
  const finishWrite = transaction.mode === 'readwrite' ? beginWrite() : undefined;
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => {
      finishWrite?.();
      resolve();
    };
    transaction.onabort = () => {
      finishWrite?.();
      reject(transaction.error ?? new Error('Penyimpanan dibatalkan.'));
    };
    transaction.onerror = () => reject(transaction.error ?? new Error('Penyimpanan gagal.'));
  });
}

async function read<T>(
  store: string, select: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await database();
  const transaction = db.transaction(store);
  const request = select(transaction.objectStore(store));
  await waitForTransaction(transaction);
  return request.result;
}

type StoredVisit = VisitEntry & { history_assignment_id?: string };

export const storage = {
  workspace(account: string): Promise<Workspace | undefined> {
    return read('workspaces', store => store.get(account));
  },

  async putWorkspace(workspace: Workspace, authoritative = false) {
    const db = await database();
    const transaction = db.transaction(authoritative ? ['workspaces', 'visits'] : ['workspaces'], 'readwrite');
    transaction.objectStore('workspaces').put(workspace);
    if (authoritative) {
      const visits = transaction.objectStore('visits');
      for (const task of workspace.tasks) {
        const revision = task.updated_at;
        if (!revision) continue;
        const key = [workspace.account, task.id];
        const request = visits.get(key);
        request.onsuccess = () => {
          const visit = request.result as StoredVisit | undefined;
          if (visit?.state !== 'synced' || visit.outcome !== 'TIDAK_DIKUNJUNGI'
            || (visit.assignment_updated_at && visit.assignment_updated_at >= revision)) return;
          // Preserve the whole acknowledged record while freeing the v5
          // assignment key. Older v5 bundles can still display this synced row.
          const archived: StoredVisit = { ...visit, history_assignment_id: task.id, assignment_id: 'visit-history:' + visit.offline_id };
          visits.put(archived);
          visits.delete(key);
        };
      }
    }
    await waitForTransaction(transaction);
  },

  dashboard(account: string): Promise<DashboardSnapshot | undefined> {
    return read('dashboards', store => store.get(account));
  },

  async putDashboard(snapshot: DashboardSnapshot) {
    const db = await database();
    const transaction = db.transaction('dashboards', 'readwrite');
    const store = transaction.objectStore('dashboards');
    const request = store.get(snapshot.account);
    request.onsuccess = () => {
      const previous = request.result as DashboardSnapshot | undefined;
      if (!previous || snapshot.fetchedAt >= previous.fetchedAt) store.put(snapshot);
    };
    await waitForTransaction(transaction);
  },

  async taskOrder(account: string, period: string): Promise<string[]> {
    const order = await read<{ ids: string[] } | undefined>('taskOrders', store => store.get([account, period]));
    return order?.ids ?? [];
  },

  async moveTask(
    account: string, period: string, taskIds: string[], id: string, neighbor: string, direction: 'up' | 'down',
  ): Promise<string[]> {
    const db = await database();
    const transaction = db.transaction('taskOrders', 'readwrite');
    const store = transaction.objectStore('taskOrders');
    const request = store.get([account, period]);
    let ids: string[] = [];
    request.onsuccess = () => {
      const previous = request.result as { ids: string[] } | undefined;
      ids = [...new Set([...(previous?.ids ?? []), ...taskIds])];
      const from = ids.indexOf(id);
      const to = ids.indexOf(neighbor);
      if (from === -1 || to === -1) return;
      if (direction === 'up' ? from <= to : from >= to) return;
      [ids[from], ids[to]] = [ids[to], ids[from]];
      store.put({ account, period, ids });
    };
    await waitForTransaction(transaction);
    return ids;
  },

  entries(account: string): Promise<CollectionEntry[]> {
    return read('collections', store => store.index('account').getAll(account));
  },

  async visits(account: string): Promise<VisitEntry[]> {
    const rows = await read<StoredVisit[]>('visits', store => store.index('account').getAll(account));
    return rows.map(({ history_assignment_id, ...row }) => history_assignment_id
      ? { ...row, assignment_id: history_assignment_id, archived: true }
      : row);
  },

  skips(account: string): Promise<SkipEntry[]> {
    return read('skips', store => store.index('account').getAll(account));
  },

  async enqueue(entry: CollectionEntry | VisitEntry | SkipEntry, assignmentUpdatedAt?: string) {
    if ('nominal' in entry && !validCollectionNominal(entry.nominal, entry.visit_outcome === 'ISI')) {
      throw new Error('Nominal penjemputan di luar batas.');
    }
    const db = await database();
    const transaction = db.transaction(['collections', 'visits', 'skips'], 'readwrite');
    const collections = transaction.objectStore('collections');
    const visits = transaction.objectStore('visits');
    const skips = transaction.objectStore('skips');
    const key = [entry.account, entry.assignment_id];
    const collection = collections.getKey(key);
    const visit = visits.getKey(key);
    const priorSkips = skips.index('assignment').getAll(key);
    let blocked = false;
    priorSkips.onsuccess = () => {
      blocked = collection.result !== undefined || visit.result !== undefined
        || (priorSkips.result as SkipEntry[]).some(item => skipBlocksTask(item, {
          id: entry.assignment_id, updated_at: 'assignment_updated_at' in entry ? entry.assignment_updated_at : assignmentUpdatedAt,
        }));
      if (!blocked) {
        const target = 'outcome' in entry ? visits : 'reason_code' in entry ? skips : collections;
        target.add(entry);
      }
    };
    await waitForTransaction(transaction);
    if (blocked) throw new DOMException('Tugas sudah dicatat.', 'ConstraintError');
  },

  async finishSkip(entry: SkipEntry, state: 'synced' | 'review', error?: string) {
    const db = await database();
    const transaction = db.transaction('skips', 'readwrite');
    const store = transaction.objectStore('skips');
    const request = store.get([entry.account, entry.operation_id]);
    request.onsuccess = () => {
      const current = request.result as SkipEntry | undefined;
      if (current?.state === 'queued') store.put({ ...current, state, error });
    };
    await waitForTransaction(transaction);
  },

  async finishVisit(entry: VisitEntry, state: 'synced' | 'review', error?: string) {
    const db = await database();
    const transaction = db.transaction('visits', 'readwrite');
    const store = transaction.objectStore('visits');
    const request = store.get([entry.account, entry.assignment_id]);
    request.onsuccess = () => {
      const current = request.result as VisitEntry | undefined;
      if (current?.offline_id === entry.offline_id && current.state === 'queued') {
        store.put({ ...current, state, error });
      }
    };
    await waitForTransaction(transaction);
  },

  async removeCachedTasks(account: string, exclude: (task: Workspace['tasks'][number]) => boolean) {
    const db = await database();
    const transaction = db.transaction('workspaces', 'readwrite');
    const store = transaction.objectStore('workspaces');
    const request = store.get(account);
    request.onsuccess = () => {
      const current = request.result as Workspace | undefined;
      if (current) store.put({ ...current, tasks: current.tasks.filter(task => !exclude(task)) });
    };
    await waitForTransaction(transaction);
  },

  async prepareBatch(account: string, assignmentIds: string[]): Promise<CollectionEntry[]> {
    const db = await database();
    const transaction = db.transaction('collections', 'readwrite');
    const store = transaction.objectStore('collections');
    const batch: CollectionEntry[] = [];
    for (const assignment of assignmentIds) {
      const request = store.get([account, assignment]);
      request.onsuccess = () => {
        const current = request.result as CollectionEntry | undefined;
        if (current?.state !== 'queued') return;
        const entry = { ...current, attempted: true };
        store.put(entry);
        batch.push(entry);
      };
    }
    await waitForTransaction(transaction);
    return batch;
  },

  async updatePendingNominal(account: string, assignment: string, nominal: number): Promise<boolean> {
    const db = await database();
    const transaction = db.transaction('collections', 'readwrite');
    const store = transaction.objectStore('collections');
    const request = store.get([account, assignment]);
    let updated = false;
    request.onsuccess = () => {
      const current = request.result as CollectionEntry | undefined;
      if (current?.state === 'queued' && current.attempted === false && canCorrect(current.collected_at)
          && validCollectionNominal(nominal, current.visit_outcome === 'ISI')) {
        store.put({ ...current, nominal });
        updated = true;
      }
    };
    await waitForTransaction(transaction);
    return updated;
  },

  history(account: string): Promise<HistoryItem[]> {
    return read('history', store => store.index('account').getAll(account));
  },

  async putHistory(account: string, items: HistoryItem[]) {
    const db = await database();
    const transaction = db.transaction('history', 'readwrite');
    const store = transaction.objectStore('history');
    for (const item of items) {
      const request = store.get([account, item.assignment_id]);
      request.onsuccess = () => {
        const previous = request.result as HistoryItem | undefined;
        if (!previous || previous.submit_sequence <= item.submit_sequence) store.put({ ...item, account });
      };
    }
    await waitForTransaction(transaction);
  },

  corrections(account: string): Promise<CorrectionEntry[]> {
    return read('corrections', store => store.index('account').getAll(account));
  },

  async enqueueCorrection(correction: CorrectionEntry) {
    if (!validCollectionNominal(correction.nominal)) throw new Error('Nominal koreksi di luar batas.');
    const db = await database();
    const transaction = db.transaction('corrections', 'readwrite');
    transaction.objectStore('corrections').add(correction);
    await waitForTransaction(transaction);
  },

  async finishCorrection(entry: CorrectionEntry, result: Pick<CorrectionEntry, 'state' | 'server_id' | 'submit_sequence' | 'error'>) {
    const db = await database();
    const transaction = db.transaction('corrections', 'readwrite');
    const store = transaction.objectStore('corrections');
    const request = store.get([entry.account, entry.source.id]);
    request.onsuccess = () => {
      const current = request.result as CorrectionEntry | undefined;
      if (current?.operation_id === entry.operation_id && current.state === 'queued') {
        store.put({ ...current, ...result });
      }
    };
    await waitForTransaction(transaction);
  },

  async dismissCorrection(account: string, sourceId: string) {
    const db = await database();
    const transaction = db.transaction('corrections', 'readwrite');
    transaction.objectStore('corrections').delete([account, sourceId]);
    await waitForTransaction(transaction);
  },

  async discard(account: string, target: SyncTarget) {
    const db = await database();
    if (target.kind === 'collection' || target.kind === 'visit') {
      const storeName = target.kind === 'collection' ? 'collections' : 'visits';
      const transaction = db.transaction(storeName, 'readwrite');
      const store = transaction.objectStore(storeName);
      const request = store.index('account').getAll(account);
      request.onsuccess = () => {
        const rows = request.result as Array<CollectionEntry | VisitEntry>;
        const row = rows.find(item => item.offline_id === target.id);
        if (row) store.delete([account, row.assignment_id]);
      };
      await waitForTransaction(transaction);
      return;
    }
    if (target.kind === 'skip') {
      const transaction = db.transaction('skips', 'readwrite');
      const store = transaction.objectStore('skips');
      const request = store.index('account').getAll(account);
      request.onsuccess = () => {
        const rows = request.result as SkipEntry[];
        const row = rows.find(item => item.operation_id === target.id);
        if (row) store.delete([account, row.operation_id]);
      };
      await waitForTransaction(transaction);
      return;
    }
    const transaction = db.transaction('corrections', 'readwrite');
    const store = transaction.objectStore('corrections');
    const request = store.index('account').getAll(account);
    request.onsuccess = () => {
      const rows = request.result as CorrectionEntry[];
      const row = rows.find(item => item.operation_id === target.id);
      if (row) store.delete([account, row.source.id]);
    };
    await waitForTransaction(transaction);
  },

  async acknowledge(account: string, sent: CollectionEntry[], results: BatchResult[]) {
    const db = await database();
    const transaction = db.transaction('collections', 'readwrite');
    const store = transaction.objectStore('collections');
    const expected = new Map(sent.map(entry => [entry.offline_id, entry.assignment_id]));
    const seen = new Set<string>();
    for (const result of results) {
      const assignment = expected.get(result.offline_id);
      if (!assignment || seen.has(result.offline_id)) continue;
      seen.add(result.offline_id);
      const request = store.get([account, assignment]);
      request.onsuccess = () => {
        const entry = request.result as CollectionEntry | undefined;
        if (entry) {
          const updated = applyAcknowledgement(entry, result);
          if (updated !== entry) store.put(updated);
        }
      };
    }
    await waitForTransaction(transaction);
  },
};
