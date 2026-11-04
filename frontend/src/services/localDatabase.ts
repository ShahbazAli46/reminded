import { Platform } from 'react-native';
import type { SQLiteDatabase } from 'expo-sqlite';

type Values = Record<string, string | null>;
type Update<T> = { values: Values; result: T };
let nativeDatabase: SQLiteDatabase | undefined;
let webDatabase: Promise<IDBDatabase> | undefined;
let ready: Promise<void> | undefined;
let queue: Promise<unknown> = Promise.resolve();

function serialize<T>(work: () => Promise<T>): Promise<T> {
  const result = queue.then(work);
  queue = result.catch(() => {});
  return result;
}

async function initialize(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      if (Platform.OS === 'web') {
        if (typeof indexedDB === 'undefined') throw new Error('Persistent browser storage is unavailable');
        webDatabase = new Promise((resolve, reject) => {
          const request = indexedDB.open('reminded-local-v2', 1);
          request.onupgradeneeded = () => request.result.createObjectStore('records');
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        await webDatabase;
      } else {
        // SDK 50's stable SQLite API. Load only on native; web uses IndexedDB.
        const SQLite: typeof import('expo-sqlite') = require('expo-sqlite');
        nativeDatabase = SQLite.openDatabase('reminded-local-v2.db');
        await new Promise<void>((resolve, reject) => nativeDatabase!.transaction((tx) => {
          tx.executeSql('CREATE TABLE IF NOT EXISTS records (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL)');
        }, reject, resolve));
      }
    })().catch((error) => { ready = undefined; throw error; });
  }
  return ready;
}

async function read(keys: string[]): Promise<Values> {
  const values: Values = Object.fromEntries(keys.map((key) => [key, null]));
  if (!keys.length) return values;
  if (Platform.OS === 'web') {
    const db = await webDatabase!;
    return new Promise((resolve, reject) => {
      const tx = db.transaction('records', 'readonly');
      keys.forEach((key) => {
        const request = tx.objectStore('records').get(key);
        request.onsuccess = () => { values[key] = request.result ?? null; };
      });
      tx.oncomplete = () => resolve(values);
      tx.onabort = () => reject(tx.error || new Error('Local read aborted'));
      tx.onerror = () => {};
    });
  }
  return new Promise((resolve, reject) => nativeDatabase!.readTransaction((tx) => {
    tx.executeSql(`SELECT key, value FROM records WHERE key IN (${keys.map(() => '?').join(',')})`, keys,
      (_, result) => {
        for (let index = 0; index < result.rows.length; index++) {
          const row = result.rows.item(index);
          values[row.key] = row.value;
        }
      });
  }, reject, () => resolve(values)));
}

async function write(values: Values): Promise<void> {
  if (Platform.OS === 'web') {
    const db = await webDatabase!;
    return new Promise((resolve, reject) => {
      const tx = db.transaction('records', 'readwrite');
      for (const [key, value] of Object.entries(values)) {
        if (value === null) tx.objectStore('records').delete(key);
        else tx.objectStore('records').put(value, key);
      }
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error || new Error('Local write aborted'));
      tx.onerror = () => {};
    });
  }
  return new Promise((resolve, reject) => nativeDatabase!.transaction((tx) => {
    for (const [key, value] of Object.entries(values)) {
      if (value === null) tx.executeSql('DELETE FROM records WHERE key = ?', [key]);
      else tx.executeSql('INSERT OR REPLACE INTO records (key, value) VALUES (?, ?)', [key, value]);
    }
  }, reject, resolve));
}

/** All callers share a write queue. Batch writes commit or roll back together;
 * storage errors propagate, so a cursor is never acknowledged from memory alone. */
export const LocalDatabase = {
  getMany(keys: string[]): Promise<Values> {
    return serialize(async () => { await initialize(); return read(keys); });
  },
  update<T>(keys: string[], update: (current: Values) => Update<T>): Promise<T> {
    return serialize(async () => {
      await initialize();
      const next = update(await read(keys));
      await write(next.values);
      return next.result;
    });
  },
  async getItem(key: string): Promise<string | null> {
    return (await this.getMany([key]))[key];
  },
  async setItem(key: string, value: string): Promise<void> {
    await this.update([], () => ({ values: { [key]: value }, result: undefined }));
  },
  async removeItem(key: string): Promise<void> {
    await this.update([], () => ({ values: { [key]: null }, result: undefined }));
  },
};
