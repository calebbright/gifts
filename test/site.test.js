// The public parts of the site: health, the page, robots.txt, bot blocking and magic links.
// Run with: npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, BUILD, COMMIT, ADMIN_TOKEN } from './support.js';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.dispose(); });

test('health is public and returns only ok, build and commit', async () => {
  const res = await app.call('GET', '/api/health', { token: null });
  assert.equal(res.status, 200);
  assert.deepEqual(res.data, { ok: true, build: BUILD, commit: COMMIT });
});

test('the signed-in user gets the build number for the menu', async () => {
  const res = await app.call('GET', '/api/me');
  assert.equal(res.status, 200);
  assert.equal(res.data.build, BUILD);
  assert.equal(res.data.user.name, 'Caleb');
  assert.equal(res.data.user.is_admin, true);
});

test('the page is served with no-index headers', async () => {
  const res = await app.call('GET', '/', { token: null });
  assert.equal(res.status, 200);
  assert.match(res.data, /<html/i);
  assert.match(res.headers.get('x-robots-tag'), /noindex/);
  assert.match(res.headers.get('x-robots-tag'), /noai/);
  assert.equal(res.headers.get('tdm-reservation'), '1');
});

test('robots.txt turns every crawler away', async () => {
  const res = await app.call('GET', '/robots.txt', { token: null });
  assert.equal(res.status, 200);
  assert.match(res.data, /User-agent: \*\nDisallow: \//);
  assert.match(res.data, /User-agent: GPTBot/);
});

test('search and AI crawlers get 403, a phone gets the page', async () => {
  for (const ua of ['Mozilla/5.0 (compatible; Googlebot/2.1)', 'GPTBot/1.1', 'ClaudeBot/1.0', 'CCBot/2.0']) {
    const res = await app.call('GET', '/', { token: null, headers: { 'user-agent': ua } });
    assert.equal(res.status, 403, ua);
  }
  const phone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile Safari/604.1';
  assert.equal((await app.call('GET', '/', { token: null, headers: { 'user-agent': phone } })).status, 200);
});

test('the API needs a magic link sign-in', async () => {
  assert.equal((await app.call('GET', '/api/presents', { token: null })).status, 401);
  assert.equal((await app.call('GET', '/api/presents', { token: 'not-a-real-token-1234567890' })).status, 401);
});

test('writes without the page header are blocked', async () => {
  const res = await app.call('POST', '/api/presents', {
    body: { recipient: 'Mum', giver: 'Dad' },
    headers: { 'x-requested-with': 'other' },
  });
  assert.equal(res.status, 403);
});

test('a magic link sets the session cookie, a bad one does not', async () => {
  const good = await app.call('GET', `/l/${ADMIN_TOKEN}`, { token: null });
  assert.equal(good.status, 302);
  assert.match(good.headers.get('set-cookie'), /gl_session=.+HttpOnly; Secure; SameSite=Lax/);

  const bad = await app.call('GET', '/l/abcdefghijklmnopqrstuvwxyz', { token: null });
  assert.equal(bad.status, 302);
  assert.match(bad.headers.get('location'), /link=invalid/);
  assert.equal(bad.headers.get('set-cookie'), null);
});
