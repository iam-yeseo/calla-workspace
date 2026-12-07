import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';

class TestStorage implements Storage {
  private readonly entries = new Map<string, string>();
  failWrites = false;
  get length() { return this.entries.size; }
  clear() { this.entries.clear(); }
  key(index: number) { return Array.from(this.entries.keys())[index] ?? null; }
  getItem(key: string) { return this.entries.get(key) ?? null; }
  setItem(key: string, value: string) {
    if (this.failWrites) throw new DOMException('Storage quota exceeded', 'QuotaExceededError');
    this.entries.set(key, value);
  }
  removeItem(key: string) { this.entries.delete(key); }
}

export function mockBrowser() {
  const storage = new TestStorage();
  const window = Object.assign(new EventTarget(), { localStorage: storage, indexedDB: new IDBFactory(), crypto: globalThis.crypto });
  Object.defineProperty(globalThis, 'window', { value: window, configurable: true });
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });

  return { storage, database: window.indexedDB };
}
