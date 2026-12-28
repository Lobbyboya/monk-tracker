/* Cache de leitura em IndexedDB, separado por projeto e usuário. */
import type { Stored } from './ops';
import type { Cache } from './store';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('monk-tracker', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('profiles');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function run<T>(mode: IDBTransactionMode, use: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction('profiles', mode), request = use(transaction.objectStore('profiles'));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = transaction.onerror = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

export const profileCache = (key: string): Cache => ({
  read: async () => (await run('readonly', s => s.get(key)) as Stored | undefined) ?? null,
  write: async data => { await run('readwrite', s => s.put(data, key)); }
});
export const clearCache = () => run('readwrite', s => s.clear());
