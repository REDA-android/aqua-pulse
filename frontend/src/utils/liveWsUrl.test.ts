import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveLiveWebSocketUrl } from './liveWsUrl.ts';

test('resolveLiveWebSocketUrl defaults to same-origin ws/wss URL', () => {
  assert.equal(
    resolveLiveWebSocketUrl('/live', '', { protocol: 'https:', host: 'app.vercel.app' }),
    'wss://app.vercel.app/live'
  );
  assert.equal(
    resolveLiveWebSocketUrl('/live-translate', '', { protocol: 'http:', host: 'localhost:3000' }),
    'ws://localhost:3000/live-translate'
  );
});

test('resolveLiveWebSocketUrl uses VITE_LIVE_WS_URL when configured with wss or https', () => {
  assert.equal(
    resolveLiveWebSocketUrl('/live', 'wss://ws-relay.example.com/', {
      protocol: 'https:',
      host: 'app.vercel.app',
    }),
    'wss://ws-relay.example.com/live'
  );
  assert.equal(
    resolveLiveWebSocketUrl('/live-translate', 'https://ws-relay.example.com', {
      protocol: 'https:',
      host: 'app.vercel.app',
    }),
    'wss://ws-relay.example.com/live-translate'
  );
});
