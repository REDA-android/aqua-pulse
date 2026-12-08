interface StoredEntry<T> {
  value: T;
  expiresAt: number;
  savedAt?: number;
}

const STORAGE_PREFIX = 'aqua_pulse_cache_v1:';
const MAX_STALE_FALLBACK_MS = 7 * 24 * 60 * 60 * 1000; // 7 days offline fallback

export class ClientTtlCache<T> {
  private memory = new Map<string, StoredEntry<T>>();
  private inflight = new Map<string, Promise<T>>();
  private readonly namespace: string;
  private readonly ttlMs: number;
  private readonly maxEntries: number;
  private readonly persistSession: boolean;
  private readonly persistLocal: boolean;
  private readonly staleOnError: boolean;

  constructor(options: {
    namespace: string;
    ttlMs: number;
    maxEntries?: number;
    persistSession?: boolean;
    persistLocal?: boolean;
    staleOnError?: boolean;
  }) {
    this.namespace = options.namespace;
    this.ttlMs = options.ttlMs;
    this.maxEntries = options.maxEntries ?? 60;
    this.persistSession = options.persistSession ?? true;
    this.persistLocal = options.persistLocal ?? false;
    this.staleOnError = options.staleOnError ?? true;
  }

  private storageKey(key: string): string {
    return `${STORAGE_PREFIX}${this.namespace}:${key}`;
  }

  private getBackendStorage(): Storage | null {
    if (this.persistLocal && typeof localStorage !== 'undefined') {
      return localStorage;
    }
    if (this.persistSession && typeof sessionStorage !== 'undefined') {
      return sessionStorage;
    }
    return null;
  }

  private readRawEntry(key: string): StoredEntry<T> | undefined {
    const memEntry = this.memory.get(key);
    if (memEntry) return memEntry;

    const storage = this.getBackendStorage();
    if (storage) {
      try {
        const raw = storage.getItem(this.storageKey(key));
        if (raw) {
          const parsed = JSON.parse(raw) as StoredEntry<T>;
          if (parsed && typeof parsed.expiresAt === 'number') {
            return parsed;
          }
          storage.removeItem(this.storageKey(key));
        }
      } catch {
        // Ignore storage read/parse errors
      }
    }
    return undefined;
  }

  get(key: string): T | undefined {
    const now = Date.now();
    const entry = this.readRawEntry(key);
    if (!entry) return undefined;

    if (now <= entry.expiresAt) {
      this.setMemory(key, entry);
      return entry.value;
    }
    return undefined;
  }

  /**
   * Returns a previously cached value even if expired (up to 7 days),
   * enabling graceful fallback when a weak connection drops or times out.
   */
  getStale(key: string): T | undefined {
    const now = Date.now();
    const entry = this.readRawEntry(key);
    if (!entry) return undefined;
    const savedAt = entry.savedAt ?? entry.expiresAt - this.ttlMs;
    if (now - savedAt <= MAX_STALE_FALLBACK_MS) {
      return entry.value;
    }
    return undefined;
  }

  set(key: string, value: T, ttlMs = this.ttlMs): void {
    const now = Date.now();
    const entry: StoredEntry<T> = { value, expiresAt: now + ttlMs, savedAt: now };
    this.setMemory(key, entry);

    const storage = this.getBackendStorage();
    if (storage) {
      const sKey = this.storageKey(key);
      const serialized = JSON.stringify(entry);
      try {
        storage.setItem(sKey, serialized);
      } catch {
        // Quota exceeded — prune oldest keys in this namespace and retry once
        this.pruneStorageNamespace(storage);
        try {
          storage.setItem(sKey, serialized);
        } catch {
          // Memory cache still holds the entry
        }
      }
    }
  }

  update(key: string, updater: (prev: T) => T): void {
    const existing = this.get(key);
    if (existing !== undefined) {
      this.set(key, updater(existing));
    }
  }

  delete(key: string): void {
    this.memory.delete(key);
    this.inflight.delete(key);
    const storage = this.getBackendStorage();
    if (storage) {
      try {
        storage.removeItem(this.storageKey(key));
      } catch {
        // Ignore storage removal errors
      }
    }
  }

  async getOrFetch(key: string, fetcher: () => Promise<T>, ttlMs = this.ttlMs): Promise<T> {
    const cached = this.get(key);
    if (cached !== undefined) {
      return cached;
    }

    const pending = this.inflight.get(key);
    if (pending) {
      return pending;
    }

    const promise = fetcher()
      .then((data) => {
        this.set(key, data, ttlMs);
        return data;
      })
      .catch((err) => {
        if (this.staleOnError) {
          const stale = this.getStale(key);
          if (stale !== undefined) {
            return stale;
          }
        }
        throw err;
      })
      .finally(() => {
        this.inflight.delete(key);
      });

    this.inflight.set(key, promise);
    return promise;
  }

  private pruneStorageNamespace(storage: Storage): void {
    try {
      const prefix = `${STORAGE_PREFIX}${this.namespace}:`;
      const keys: string[] = [];
      for (let i = 0; i < storage.length; i += 1) {
        const k = storage.key(i);
        if (k && k.startsWith(prefix)) keys.push(k);
      }
      const removeCount = Math.max(1, Math.ceil(keys.length / 2));
      for (let i = 0; i < removeCount && i < keys.length; i += 1) {
        storage.removeItem(keys[i]);
      }
    } catch {
      // Ignore prune failures
    }
  }

  private setMemory(key: string, entry: StoredEntry<T>): void {
    if (this.memory.has(key)) {
      this.memory.delete(key);
    } else if (this.memory.size >= this.maxEntries) {
      const oldestKey = this.memory.keys().next().value;
      if (oldestKey !== undefined) {
        this.memory.delete(oldestKey);
      }
    }
    this.memory.set(key, entry);
  }
}
