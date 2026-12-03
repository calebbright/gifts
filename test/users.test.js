// User management: only admins manage users, links can be replaced, and admins cannot lock themselves out.
// Run with: npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './support.js';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.dispose(); });

test('an admin can add a user and their link signs them in', async () => {
  const token = await app.addUser('Hannah', 'adult');
  const me = await app.call('GET', '/api/me', { token });
  assert.equal(me.data.user.name, 'Hannah');
  assert.equal(me.data.user.is_admin, false);
  assert.equal(me.data.user.is_child, false);
});

test('user names are unique, ignoring case', async () => {
  await app.addUser('Jordan', 'adult');
  const res = await app.call('POST', '/api/users', { body: { name: 'jordan', role: 'adult' } });
  assert.equal(res.status, 409);
});

test('a non-admin cannot see or add users', async () => {
  const token = await app.addUser('Riley', 'adult');
  assert.equal((await app.call('GET', '/api/users', { token })).status, 403);
  assert.equal((await app.call('POST', '/api/users', { token, body: { name: 'Sneaky' } })).status, 403);
});

test('a new link replaces the old one', async () => {
  const old = await app.addUser('Casey', 'adult');
  const users = (await app.call('GET', '/api/users')).data.users;
  const casey = users.find((u) => u.name === 'Casey');
  const res = await app.call('POST', `/api/users/${casey.id}/link`);
  assert.equal(res.status, 200);
  const fresh = res.data.link.split('/l/')[1];
  assert.equal((await app.call('GET', '/api/me', { token: old })).status, 401);
  assert.equal((await app.call('GET', '/api/me', { token: fresh })).status, 200);
});

test('a turned-off user can no longer sign in', async () => {
  const token = await app.addUser('Morgan', 'adult');
  const id = (await app.call('GET', '/api/users')).data.users.find((u) => u.name === 'Morgan').id;
  const res = await app.call('PATCH', `/api/users/${id}`, { body: { active: false } });
  assert.equal(res.status, 200);
  assert.equal((await app.call('GET', '/api/me', { token })).status, 401);
});

test('an admin cannot remove their own admin access', async () => {
  const me = (await app.call('GET', '/api/me')).data.user;
  const res = await app.call('PATCH', `/api/users/${me.id}`, { body: { role: 'adult' } });
  assert.equal(res.status, 400);
});
