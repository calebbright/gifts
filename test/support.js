// Shared set-up for the tests: runs the real Worker in wrangler's test harness (the local Workers runtime) with an empty D1
// database, applies every migration in migrations/, and adds one admin user.
// Not a test file on its own. node --test loads it too and finds no tests, which is fine.
import { createTestHarness } from 'wrangler';
import { readdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const root = new URL('../', import.meta.url);
export const ADMIN_TOKEN = 'testadmintoken_abcdefghijklmnop';
export const BUILD = '261203.9';
export const COMMIT = 'abc1234';
const BASE = 'https://gifts.test';

const sha256 = (s) => createHash('sha256').update(s).digest('hex');

// Splits a migration file into statements. Our migrations have no semicolons inside strings or triggers.
function statements(sql) {
  return sql
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
}

export async function startApp() {
  const server = createTestHarness({
    root: new URL('.', root).pathname,
    workers: [{ configPath: 'wrangler.jsonc', vars: { BUILD, COMMIT } }],
  });
  await server.listen();
  const worker = server.getWorker();
  const db = (await worker.getEnv()).DB;
  const dir = new URL('migrations/', root);
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    for (const stmt of statements(readFileSync(new URL(file, dir), 'utf8'))) await db.prepare(stmt).run();
  }
  const ts = new Date().toISOString();
  await db
    .prepare('INSERT INTO users (name, is_admin, active, token_hash, link_created_at, created_at) VALUES (?, 1, 1, ?, ?, ?)')
    .bind('Caleb', sha256(ADMIN_TOKEN), ts, ts)
    .run();

  // Sends a request as the person holding this token. Writes carry the header the page always sends.
  async function call(method, path, { token = ADMIN_TOKEN, body, headers = {} } = {}) {
    const h = { ...headers };
    if (token) h.cookie = `gl_session=${token}`;
    if (method !== 'GET' && !('x-requested-with' in h)) h['x-requested-with'] = 'gift-list';
    if (body !== undefined) h['content-type'] = 'application/json';
    const res = await worker.fetch(BASE + path, {
      method,
      headers: h,
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'manual',
    });
    const type = res.headers.get('content-type') || '';
    const data = type.includes('json') ? await res.json() : await res.text();
    return { status: res.status, headers: res.headers, data };
  }

  // Makes a user through the admin API and returns the token from their magic link.
  async function addUser(name, role) {
    const res = await call('POST', '/api/users', { body: { name, role } });
    if (res.status !== 201) throw new Error(`could not add ${name}: ${JSON.stringify(res.data)}`);
    return res.data.link.split('/l/')[1];
  }

  return { db, call, addUser, dispose: () => server.close() };
}
