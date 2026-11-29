interface StoredEntry<T> {
  value: T;
  expiresAt: number;
}

const STORAGE_PREFIX = 'aqua_pulse_cache_v1:';

export class ClientTtlCache<T> {
  private memory = new Map<string, StoredEntry<T>>();
  private inflight = new Map<string, Promise<T>>();
  private readonly namespace: string;
  private readonly ttlMs: number;
  private readonly maxEntries: number;
  private readonly persistSession: boolean;

  constructor(options: {
    namespace: string;
    ttlMs: number;
    maxEntries?: number;
    persistSession?: boolean;
  }) {
    this.namespace = options.namespace;
    this.ttlMs = options.ttlMs;
    this.maxEntries = options.maxEntries ?? 60;
    this.persistSession = options.persistSession ?? true;
  }

  private storageKey(key: string): string {
    return `${STORAGE_PREFIX}${this.namespace}:${key}`;
  }

  get(key: string): T | undefined {
    const now = Date.now();
    const memEntry = this.memory.get(key);
    if (memEntry) {
      if (now <= memEntry.expiresAt) {
        // Refresh LRU order
        this.memory.delete(key);
        this.memory.set(key, memEntry);
        return memEntry.value;
      }
      this.memory.delete(key);
    }

    if (this.persistSession && typeof sessionStorage !== 'undefined') {
      try {
        const raw = sessionStorage.getItem(this.storageKey(key));
        if (raw) {
          const parsed = JSON.parse(raw) as StoredEntry<T>;
          if (parsed && typeof parsed.expiresAt === 'number' && now <= parsed.expiresAt) {
            this.setMemory(key, parsed);
            return parsed.value;
          }
          sessionStorage.removeItem(this.storageKey(key));
        }
      } catch {
        // Ignore storage read/parse errors
      }
    }

    return undefined;
  }

  set(key: string, value: T, ttlMs = this.ttlMs): void {
    const entry: StoredEntry<T> = { value, expiresAt: Date.now() + ttlMs };
    this.setMemory(key, entry);

    if (this.persistSession && typeof sessionStorage !== 'undefined') {
      try {
        sessionStorage.setItem(this.storageKey(key), JSON.stringify(entry));
      } catch {
        // Quota exceeded or restricted storage — memory cache still works
      }
    }
  }

  update(key: string, updater: (prev: T) => T): void {
    const existing = this.get(key);
    if (existing !== undefined) {
      this.set(key, updater(existing));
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
      .finally(() => {
        this.inflight.delete(key);
      });

    this.inflight.set(key, promise);
    return promise;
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
