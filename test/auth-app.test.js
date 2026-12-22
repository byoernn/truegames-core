// Erkennung der App-WebView für den Rücksprung per App-Link (Weg A).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAuth, inAppWebView } from '../src/client/auth.js';

const WV = 'Mozilla/5.0 (Linux; Android 15; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36';
const CHROME = 'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';

test('inAppWebView erkennt Android-WebView und die Marke TrueGames/', () => {
  assert.equal(inAppWebView(WV), true);
  assert.equal(inAppWebView(CHROME), false);
  assert.equal(inAppWebView(`${CHROME} TrueGames/0.4.0`), true);
  assert.equal(inAppWebView(''), false);
});

test('login setzt app=1 nur in der WebView, außer es wird ausdrücklich angegeben', async () => {
  const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
  const urls = [];
  const auth = createAuth({ base: 'https://game.test', storage: mem(), session: mem(), navigate: (u) => urls.push(new URL(u)),
    fetchImpl: async () => new Response(JSON.stringify({ enabled: true, idUrl: 'https://id.test', client: 'spiel' })) });
  await auth.login({ app: true });
  await auth.login({ app: false });
  assert.equal(urls[0].searchParams.get('app'), '1');
  assert.equal(urls[1].searchParams.get('app'), null);
});
