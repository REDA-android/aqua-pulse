import test from 'node:test';
import assert from 'node:assert/strict';
import { ClientTtlCache } from './clientCache';

test('ClientTtlCache serves stale cached data as fallback when network fetch fails on weak/offline connections', async () => {
  const cache = new ClientTtlCache<{ score: number }>({
    namespace: 'test_stale',
    ttlMs: 5,
    maxEntries: 4,
    persistSession: false,
    persistLocal: false,
    staleOnError: true,
  });

  cache.set('k1', { score: 77 }, 1);
  // Wait past TTL so get() returns undefined, but getStale() still has the value
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(cache.get('k1'), undefined);
  assert.deepEqual(cache.getStale('k1'), { score: 77 });

  const recovered = await cache.getOrFetch('k1', async () => {
    throw new Error('Failed to fetch');
  });
  assert.deepEqual(recovered, { score: 77 });
});

test('ClientTtlCache rethrows error when no stale entry exists', async () => {
  const cache = new ClientTtlCache<{ score: number }>({
    namespace: 'test_empty',
    ttlMs: 1000,
    persistSession: false,
  });

  await assert.rejects(
    () =>
      cache.getOrFetch('missing', async () => {
        throw new Error('Offline');
      }),
    /Offline/
  );
});
