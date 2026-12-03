// The present list rules: numbering, duplicates, edits, soft delete, opening, and what children can see.
// Run with: npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './support.js';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.dispose(); });

const add = (body, opts = {}) => app.call('POST', '/api/presents', { body, ...opts });

test('numbers are given in order and never reused after a removal', async () => {
  const a = await add({ recipient: 'Nan', giver: 'Ollie', message: 'Merry Christmas' });
  const b = await add({ recipient: 'Pop', giver: 'Ollie' });
  assert.equal(a.status, 201);
  assert.equal(b.data.present.number, a.data.present.number + 1);

  const del = await app.call('DELETE', `/api/presents/${b.data.present.id}`, { body: { version: b.data.present.version } });
  assert.equal(del.status, 200);
  const c = await add({ recipient: 'Aunty Jo', giver: 'Ollie' });
  assert.equal(c.data.present.number, b.data.present.number + 1);
});

test('the same For and From is flagged as a possible duplicate until confirmed', async () => {
  await add({ recipient: 'Grace', giver: 'Sam' });
  const dup = await add({ recipient: 'grace', giver: 'SAM' });
  assert.equal(dup.status, 409);
  assert.equal(dup.data.error, 'possible_duplicate');
  assert.equal(dup.data.duplicates.length, 1);

  const ok = await add({ recipient: 'grace', giver: 'SAM', confirmDuplicate: true });
  assert.equal(ok.status, 201);
  // Names take the spelling already on the list.
  assert.equal(ok.data.present.recipient, 'Grace');
  assert.equal(ok.data.present.giver, 'Sam');
});

test('For and From are required', async () => {
  const res = await add({ recipient: '  ', giver: 'Sam' });
  assert.equal(res.status, 400);
});

test('an edit from an old copy is refused with the current record', async () => {
  const { data } = await add({ recipient: 'Ben', giver: 'Lucy' });
  const p = data.present;
  const first = await app.call('PUT', `/api/presents/${p.id}`, { body: { ...p, message: 'First edit' } });
  assert.equal(first.status, 200);
  const stale = await app.call('PUT', `/api/presents/${p.id}`, { body: { ...p, message: 'Second edit' } });
  assert.equal(stale.status, 409);
  assert.equal(stale.data.error, 'stale');
  assert.equal(stale.data.present.message, 'First edit');
});

test('every change is written to the history with who made it', async () => {
  const { data } = await add({ recipient: 'Tom', giver: 'Kate' });
  const id = data.present.id;
  await app.call('PUT', `/api/presents/${id}`, { body: { ...data.present, message: 'Hi Tom' } });
  const res = await app.call('GET', `/api/presents/${id}/history`);
  assert.deepEqual(res.data.history.map((h) => h.action), ['updated', 'created']);
  assert.ok(res.data.history.every((h) => h.user_name === 'Caleb'));
});

test('a present can be marked as opened and back again', async () => {
  const { data } = await add({ recipient: 'Mia', giver: 'Jack' });
  const id = data.present.id;
  const open = await app.call('POST', `/api/presents/${id}/opened`, { body: { opened: true } });
  assert.ok(open.data.present.opened_at);
  assert.equal(open.data.present.opened_by_name, 'Caleb');
  const undo = await app.call('POST', `/api/presents/${id}/opened`, { body: { opened: false } });
  assert.equal(undo.data.present.opened_at, null);
});

test('only admins can restore a removed present', async () => {
  const { data } = await add({ recipient: 'Zoe', giver: 'Max' });
  await app.call('DELETE', `/api/presents/${data.present.id}`, { body: { version: data.present.version } });
  const adult = await app.addUser('Alex', 'adult');
  const denied = await app.call('POST', `/api/presents/${data.present.id}/restore`, { token: adult });
  assert.equal(denied.status, 403);
  const ok = await app.call('POST', `/api/presents/${data.present.id}/restore`);
  assert.equal(ok.status, 200);
  assert.equal(ok.data.present.deleted, 0);
});

test('a child sees only their own presents and the total count', async () => {
  const kid = await app.addUser('Ruby', 'child');
  const mine = await add({ recipient: 'Mum', giver: 'Ruby' }, { token: kid });
  assert.equal(mine.status, 201);

  const list = await app.call('GET', '/api/presents', { token: kid });
  assert.equal(list.status, 200);
  assert.deepEqual(list.data.presents.map((p) => p.id), [mine.data.present.id]);
  const all = await app.call('GET', '/api/presents');
  assert.equal(list.data.total, all.data.total);
  assert.ok(list.data.total > 1);
});

test('a child cannot open, change or look at other presents', async () => {
  const kid = await app.addUser('Leo', 'child');
  const other = (await add({ recipient: 'Leo', giver: 'Santa' })).data.present;

  assert.equal((await app.call('PUT', `/api/presents/${other.id}`, { token: kid, body: { ...other, message: 'peek' } })).status, 404);
  assert.equal((await app.call('DELETE', `/api/presents/${other.id}`, { token: kid, body: { version: other.version } })).status, 404);
  assert.equal((await app.call('GET', `/api/presents/${other.id}/history`, { token: kid })).status, 404);
  assert.equal((await app.call('POST', `/api/presents/${other.id}/opened`, { token: kid, body: {} })).status, 403);
  assert.equal((await app.call('GET', '/api/history', { token: kid })).status, 403);
  assert.equal((await app.call('GET', '/api/export.csv', { token: kid })).status, 403);
  assert.equal((await app.call('GET', '/api/users', { token: kid })).status, 403);
});

test('a child can edit and remove their own present', async () => {
  const kid = await app.addUser('Ivy', 'child');
  const p = (await add({ recipient: 'Dad', giver: 'Ivy' }, { token: kid })).data.present;
  const edit = await app.call('PUT', `/api/presents/${p.id}`, { token: kid, body: { ...p, message: 'Love Ivy' } });
  assert.equal(edit.status, 200);
  const del = await app.call('DELETE', `/api/presents/${p.id}`, { token: kid, body: { version: edit.data.present.version } });
  assert.equal(del.status, 200);
});

test('the download has a header row and one line per present', async () => {
  const res = await app.call('GET', '/api/export.csv');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/csv/);
  const lines = res.data.trim().split('\r\n');
  assert.match(lines[0], /"Number","For","From","Message"/);
  const all = await app.call('GET', '/api/presents');
  assert.equal(lines.length - 1, all.data.presents.length);
});
