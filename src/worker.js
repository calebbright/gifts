import PAGE_HTML from './index.html';

const COOKIE = 'gl_session';
const ONE_YEAR = 60 * 60 * 24 * 365;
const MAX_NAME = 60;
const MAX_MESSAGE = 500;

// ---------- helpers ----------
const now = () => new Date().toISOString();

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}

const err = (status, message, extra = {}) => json({ error: message, ...extra }, status);

async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function newToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function getCookie(request, name) {
  const header = request.headers.get('cookie') || '';
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return null;
}

function cleanName(v) {
  return String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
}

function cleanMessage(v) {
  return String(v ?? '').replace(/\r\n/g, '\n').trim().slice(0, MAX_MESSAGE);
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

// Reuse the existing spelling of a name (case-insensitive), so "nan" becomes "Nan".
async function canonicalName(db, name) {
  const row = await db
    .prepare(
      `SELECT n FROM (
         SELECT recipient AS n, updated_at FROM presents WHERE deleted = 0 AND recipient = ?1 COLLATE NOCASE
         UNION ALL
         SELECT giver AS n, updated_at FROM presents WHERE deleted = 0 AND giver = ?1 COLLATE NOCASE
       ) ORDER BY updated_at ASC LIMIT 1`
    )
    .bind(name)
    .first();
  return row ? row.n : name;
}

async function currentUser(request, env) {
  const token = getCookie(request, COOKIE);
  if (!token) return null;
  const hash = await sha256(token);
  const user = await env.DB.prepare('SELECT id, name, is_admin, is_child, active, last_seen_at FROM users WHERE token_hash = ?')
    .bind(hash)
    .first();
  if (!user || !user.active) return null;
  // Update last seen at most once every 10 minutes.
  if (!user.last_seen_at || Date.now() - Date.parse(user.last_seen_at) > 10 * 60 * 1000) {
    await env.DB.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').bind(now(), user.id).run();
  }
  return user;
}

const PRESENT_COLS = `p.id, p.number, p.recipient, p.giver, p.message, p.deleted, p.version,
  p.created_at, p.updated_at, p.opened_at, cu.name AS created_by_name, uu.name AS updated_by_name, ob.name AS opened_by_name`;
const PRESENT_FROM = `presents p LEFT JOIN users cu ON cu.id = p.created_by LEFT JOIN users uu ON uu.id = p.updated_by
  LEFT JOIN users ob ON ob.id = p.opened_by`;

async function getPresent(db, id) {
  return db.prepare(`SELECT ${PRESENT_COLS} FROM ${PRESENT_FROM} WHERE p.id = ?`).bind(id).first();
}

async function logHistory(db, present, action, user, changes) {
  await db
    .prepare('INSERT INTO history (present_id, number, action, user_id, user_name, at, changes) VALUES (?,?,?,?,?,?,?)')
    .bind(present.id, present.number, action, user.id, user.name, now(), changes ? JSON.stringify(changes) : null)
    .run();
}

function diff(before, after) {
  const changes = {};
  for (const k of ['recipient', 'giver', 'message']) {
    if ((before[k] ?? '') !== (after[k] ?? '')) changes[k] = [before[k] ?? '', after[k] ?? ''];
  }
  return changes;
}

function linkFor(request, token) {
  const url = new URL(request.url);
  return `${url.origin}/l/${token}`;
}

// ---------- route handlers ----------
// Children only ever get back presents they added themselves.
async function listPresents(env, url, user) {
  const total = (await env.DB.prepare('SELECT COUNT(*) AS n FROM presents WHERE deleted = 0').first()).n;
  if (user.is_child) {
    const { results } = await env.DB.prepare(
      `SELECT ${PRESENT_COLS} FROM ${PRESENT_FROM} WHERE p.deleted = 0 AND p.created_by = ? ORDER BY p.number ASC`
    ).bind(user.id).all();
    return json({ presents: results, total });
  }
  const includeDeleted = url.searchParams.get('deleted') === '1';
  const { results } = await env.DB.prepare(
    `SELECT ${PRESENT_COLS} FROM ${PRESENT_FROM} ${includeDeleted ? '' : 'WHERE p.deleted = 0'} ORDER BY p.number ASC`
  ).all();
  return json({ presents: results, total });
}

// Names already on the list, for typing suggestions. Names only, never who gives what to whom.
async function listNames(env) {
  const { results } = await env.DB.prepare(
    `SELECT n FROM (SELECT recipient AS n FROM presents WHERE deleted = 0 UNION SELECT giver AS n FROM presents WHERE deleted = 0)
     ORDER BY n COLLATE NOCASE`
  ).all();
  const seen = new Set();
  return json({ names: results.map((r) => r.n).filter((n) => !seen.has(n.toLowerCase()) && seen.add(n.toLowerCase())) });
}

// A child may only see or change presents they added.
async function ownPresent(env, user, id) {
  const p = await getPresent(env.DB, id);
  if (!p) return null;
  if (user.is_child) {
    const row = await env.DB.prepare('SELECT created_by FROM presents WHERE id = ?').bind(id).first();
    if (!row || row.created_by !== user.id) return null;
  }
  return p;
}

async function createPresent(request, env, user) {
  const body = await readJson(request);
  let recipient = cleanName(body.recipient);
  let giver = cleanName(body.giver);
  const message = cleanMessage(body.message);
  if (!recipient || !giver) return err(400, 'Please fill in who the present is for and who it is from.');

  recipient = await canonicalName(env.DB, recipient);
  giver = await canonicalName(env.DB, giver);

  // Possible duplicate: same "for" and "from" already on the list.
  if (!body.confirmDuplicate) {
    const { results } = await env.DB.prepare(
      `SELECT ${PRESENT_COLS} FROM ${PRESENT_FROM}
       WHERE p.deleted = 0 AND p.recipient = ? COLLATE NOCASE AND p.giver = ? COLLATE NOCASE
       ${user.is_child ? 'AND p.created_by = ?' : ''} ORDER BY p.number`
    )
      .bind(recipient, giver, ...(user.is_child ? [user.id] : []))
      .all();
    if (results.length) return err(409, 'possible_duplicate', { duplicates: results });
  }

  const ts = now();
  let row = null;
  // The number is worked out inside the insert, and the UNIQUE index blocks any clash.
  for (let attempt = 0; attempt < 5 && !row; attempt++) {
    try {
      row = await env.DB.prepare(
        `INSERT INTO presents (number, recipient, giver, message, created_at, created_by, updated_at, updated_by)
         SELECT COALESCE(MAX(number), 0) + 1, ?, ?, ?, ?, ?, ?, ? FROM presents
         RETURNING id, number`
      )
        .bind(recipient, giver, message, ts, user.id, ts, user.id)
        .first();
    } catch (e) {
      if (!String(e.message || e).includes('UNIQUE')) throw e;
    }
  }
  if (!row) return err(503, 'Could not get a free number. Please try again.');
  await logHistory(env.DB, row, 'created', user, { recipient: ['', recipient], giver: ['', giver], message: ['', message] });
  return json({ present: await getPresent(env.DB, row.id) }, 201);
}

async function updatePresent(request, env, user, id) {
  const body = await readJson(request);
  const before = await ownPresent(env, user, id);
  if (!before || before.deleted) return err(404, 'That present was not found. It may have been removed.');

  let recipient = cleanName(body.recipient);
  let giver = cleanName(body.giver);
  const message = cleanMessage(body.message);
  if (!recipient || !giver) return err(400, 'Please fill in who the present is for and who it is from.');
  recipient = await canonicalName(env.DB, recipient);
  giver = await canonicalName(env.DB, giver);

  const changes = diff(before, { recipient, giver, message });
  if (!Object.keys(changes).length) return json({ present: before });

  const res = await env.DB.prepare(
    `UPDATE presents SET recipient = ?, giver = ?, message = ?, version = version + 1, updated_at = ?, updated_by = ?
     WHERE id = ? AND version = ? AND deleted = 0`
  )
    .bind(recipient, giver, message, now(), user.id, id, Number(body.version))
    .run();
  if (!res.meta.changes) {
    return err(409, 'stale', { present: await getPresent(env.DB, id) });
  }
  await logHistory(env.DB, before, 'updated', user, changes);
  return json({ present: await getPresent(env.DB, id) });
}

async function deletePresent(request, env, user, id) {
  const body = await readJson(request);
  const before = await ownPresent(env, user, id);
  if (!before || before.deleted) return err(404, 'That present was not found. It may have been removed.');
  const res = await env.DB.prepare(
    `UPDATE presents SET deleted = 1, version = version + 1, updated_at = ?, updated_by = ? WHERE id = ? AND version = ? AND deleted = 0`
  )
    .bind(now(), user.id, id, Number(body.version))
    .run();
  if (!res.meta.changes) return err(409, 'stale', { present: await getPresent(env.DB, id) });
  await logHistory(env.DB, before, 'removed', user, null);
  return json({ ok: true });
}

async function restorePresent(env, user, id) {
  const before = await getPresent(env.DB, id);
  if (!before || !before.deleted) return err(404, 'That present is not in the removed list.');
  await env.DB.prepare(
    'UPDATE presents SET deleted = 0, version = version + 1, updated_at = ?, updated_by = ? WHERE id = ?'
  )
    .bind(now(), user.id, id)
    .run();
  await logHistory(env.DB, before, 'restored', user, null);
  return json({ present: await getPresent(env.DB, id) });
}

async function setOpened(request, env, user, id) {
  const body = await readJson(request);
  const before = await getPresent(env.DB, id);
  if (!before || before.deleted) return err(404, 'That present was not found. It may have been removed.');
  const open = body.opened !== false;
  const res = open
    ? await env.DB.prepare('UPDATE presents SET opened_at = ?, opened_by = ? WHERE id = ? AND opened_at IS NULL').bind(now(), user.id, id).run()
    : await env.DB.prepare('UPDATE presents SET opened_at = NULL, opened_by = NULL WHERE id = ? AND opened_at IS NOT NULL').bind(id).run();
  // Only log a change when something actually changed (two people tapping at once logs once).
  if (res.meta.changes) await logHistory(env.DB, before, open ? 'opened' : 'unopened', user, null);
  return json({ present: await getPresent(env.DB, id) });
}

async function presentHistory(env, user, id) {
  if (!(await ownPresent(env, user, id))) return err(404, 'Not found.');
  const { results } = await env.DB.prepare('SELECT * FROM history WHERE present_id = ? ORDER BY at DESC, id DESC')
    .bind(id)
    .all();
  return json({ history: results });
}

async function recentHistory(env) {
  const { results } = await env.DB.prepare('SELECT * FROM history ORDER BY at DESC, id DESC LIMIT 150').all();
  return json({ history: results });
}

async function exportCsv(env) {
  const { results } = await env.DB.prepare(
    `SELECT ${PRESENT_COLS} FROM ${PRESENT_FROM} WHERE p.deleted = 0 ORDER BY p.number`
  ).all();
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [['Number', 'For', 'From', 'Message', 'Added by', 'Added', 'Last updated by', 'Last updated', 'Opened', 'Opened by'].map(esc).join(',')];
  for (const p of results) {
    lines.push(
      [p.number, p.recipient, p.giver, p.message, p.created_by_name, p.created_at, p.updated_by_name, p.updated_at, p.opened_at || '', p.opened_by_name || '']
        .map(esc)
        .join(',')
    );
  }
  return new Response('﻿' + lines.join('\r\n'), {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': 'attachment; filename="present-list.csv"',
      'cache-control': 'no-store',
    },
  });
}

// ---------- admin ----------
async function listUsers(env) {
  const { results } = await env.DB.prepare(
    `SELECT u.id, u.name, u.is_admin, u.is_child, u.active, u.link_created_at, u.last_seen_at, u.created_at,
            (SELECT COUNT(*) FROM presents p WHERE p.created_by = u.id) AS added_count
     FROM users u ORDER BY u.active DESC, u.name COLLATE NOCASE`
  ).all();
  return json({ users: results });
}

function roleOf(body, fallback = 'adult') {
  if (['admin', 'adult', 'child'].includes(body.role)) return body.role;
  if (body.is_admin !== undefined) return body.is_admin ? 'admin' : 'adult';
  return fallback;
}

async function createUser(request, env, admin) {
  const body = await readJson(request);
  const name = cleanName(body.name);
  if (!name) return err(400, 'Please enter a name.');
  const exists = await env.DB.prepare('SELECT id FROM users WHERE name = ? COLLATE NOCASE').bind(name).first();
  if (exists) return err(409, `There is already a user called ${name}.`);
  const token = newToken();
  const ts = now();
  const role = roleOf(body);
  const row = await env.DB.prepare(
    'INSERT INTO users (name, is_admin, is_child, active, token_hash, link_created_at, created_at, created_by) VALUES (?,?,?,1,?,?,?,?) RETURNING id'
  )
    .bind(name, role === 'admin' ? 1 : 0, role === 'child' ? 1 : 0, await sha256(token), ts, ts, admin.id)
    .first();
  return json({ id: row.id, name, link: linkFor(request, token) }, 201);
}

async function newLink(request, env, id) {
  const user = await env.DB.prepare('SELECT id, name FROM users WHERE id = ?').bind(id).first();
  if (!user) return err(404, 'User not found.');
  const token = newToken();
  await env.DB.prepare('UPDATE users SET token_hash = ?, link_created_at = ? WHERE id = ?')
    .bind(await sha256(token), now(), id)
    .run();
  return json({ id, name: user.name, link: linkFor(request, token) });
}

async function updateUser(request, env, admin, id) {
  const body = await readJson(request);
  const user = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first();
  if (!user) return err(404, 'User not found.');

  const role = roleOf(body, user.is_admin ? 'admin' : user.is_child ? 'child' : 'adult');
  const next = {
    name: body.name !== undefined ? cleanName(body.name) : user.name,
    is_admin: role === 'admin' ? 1 : 0,
    is_child: role === 'child' ? 1 : 0,
    active: body.active !== undefined ? (body.active ? 1 : 0) : user.active,
  };
  if (!next.name) return err(400, 'Please enter a name.');
  if (id === admin.id && (!next.is_admin || !next.active)) {
    return err(400, 'You cannot remove your own admin access or turn yourself off.');
  }
  if (next.name.toLowerCase() !== user.name.toLowerCase()) {
    const clash = await env.DB.prepare('SELECT id FROM users WHERE name = ? COLLATE NOCASE AND id != ?').bind(next.name, id).first();
    if (clash) return err(409, `There is already a user called ${next.name}.`);
  }
  await env.DB.prepare('UPDATE users SET name = ?, is_admin = ?, is_child = ?, active = ? WHERE id = ?')
    .bind(next.name, next.is_admin, next.is_child, next.active, id)
    .run();
  return json({ ok: true });
}

// ---------- theme images ----------
const SLOTS = ['header', 'inside', ...Array.from({ length: 10 }, (_, i) => `card-${i + 1}`)];

async function artManifest(env) {
  const { results } = await env.DB.prepare('SELECT slot, panel, updated_at FROM art').all();
  const v = (r) => `${r.slot}?v=${Date.parse(r.updated_at)}`;
  const by = Object.fromEntries(results.map((r) => [r.slot, r]));
  return json({
    header: by.header ? v(by.header) : null,
    inside: by.inside ? v(by.inside) : null,
    cards: Array.from({ length: 10 }, (_, i) => {
      const r = by[`card-${i + 1}`];
      return r ? { file: v(r), panel: r.panel || null } : null;
    }),
  });
}

async function artImage(request, env, ctx, slot) {
  const cache = caches.default;
  const hit = await cache.match(request);
  if (hit) return hit;
  const row = await env.DB.prepare('SELECT mime, data FROM art WHERE slot = ?').bind(slot).first();
  if (!row) return new Response('Not found', { status: 404 });
  const bin = atob(row.data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const res = new Response(bytes, {
    headers: { 'content-type': row.mime, 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' },
  });
  if (new URL(request.url).searchParams.has('v')) ctx.waitUntil(cache.put(request, res.clone()));
  return res;
}

// ---------- health ----------
// Always 200 while the Worker is serving. ok is false when the database does not answer.
async function health(env) {
  let ok = true;
  try {
    await env.DB.prepare('SELECT 1').first();
  } catch {
    ok = false;
  }
  return json({ ok, build: env.BUILD || 'dev', commit: env.COMMIT || '' });
}

// ---------- pages ----------
function page(status = 200) {
  return new Response(PAGE_HTML, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'x-frame-options': 'DENY',
      'referrer-policy': 'no-referrer',
      'x-content-type-options': 'nosniff',
    },
  });
}

async function handleMagicLink(request, env, token) {
  const hash = await sha256(token);
  const user = await env.DB.prepare('SELECT id, active FROM users WHERE token_hash = ?').bind(hash).first();
  const url = new URL(request.url);
  if (!user || !user.active) {
    return Response.redirect(`${url.origin}/?link=invalid`, 302);
  }
  await env.DB.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').bind(now(), user.id).run();
  return new Response(null, {
    status: 302,
    headers: {
      location: '/',
      'set-cookie': `${COOKIE}=${token}; Path=/; Max-Age=${ONE_YEAR}; HttpOnly; Secure; SameSite=Lax`,
      'referrer-policy': 'no-referrer',
      'cache-control': 'no-store',
    },
  });
}

// ---------- router ----------
// ---------- keep search engines and AI crawlers out ----------
const ROBOTS_TAG = 'noindex, nofollow, noarchive, nosnippet, noimageindex, notranslate, noai, noimageai';
const BOT_UA = /(googlebot|google-extended|googleother|google-inspectiontool|storebot-google|adsbot|mediapartners|bingbot|bingpreview|msnbot|adidxbot|slurp|duckduckbot|duckassistbot|baiduspider|yandex|sogou|exabot|seznambot|naverbot|yeti|applebot|petalbot|gptbot|chatgpt-user|oai-searchbot|claudebot|claude-web|claude-user|claude-searchbot|anthropic-ai|ccbot|perplexitybot|perplexity-user|bytespider|amazonbot|meta-externalagent|meta-externalfetcher|facebookbot|cohere-ai|cohere-training-data-crawler|diffbot|youbot|ai2bot|omgili|imagesiftbot|timpibot|velenpublicwebcrawler|webzio|iaskspider|kangaroo bot|mistralai-user|novaact|semrushbot|ahrefsbot|mj12bot|dotbot|dataforseobot|ia_archiver|archive\.org_bot|scrapy|crawler|spider)/i;

const ROBOTS_TXT = `# This is a private family site. Please do not crawl, index or use it for AI.
User-agent: *
Disallow: /
${['GPTBot', 'ChatGPT-User', 'OAI-SearchBot', 'ClaudeBot', 'Claude-User', 'Claude-SearchBot', 'anthropic-ai', 'Google-Extended',
  'GoogleOther', 'CCBot', 'PerplexityBot', 'Perplexity-User', 'Bytespider', 'Amazonbot', 'Applebot-Extended', 'meta-externalagent',
  'FacebookBot', 'cohere-ai', 'Diffbot', 'YouBot', 'AI2Bot', 'ImagesiftBot', 'Timpibot', 'MistralAI-User', 'DuckAssistBot']
  .map((b) => `\nUser-agent: ${b}\nDisallow: /`).join('\n')}
`;

function withPrivacyHeaders(res) {
  const out = new Response(res.body, res);
  out.headers.set('x-robots-tag', ROBOTS_TAG);
  out.headers.set('tdm-reservation', '1'); // opt out of text and data mining (AI training)
  return out;
}

export default {
  async fetch(request, env, ctx) {
    const path = new URL(request.url).pathname;
    if (path === '/robots.txt') {
      return withPrivacyHeaders(new Response(ROBOTS_TXT, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' } }));
    }
    if (BOT_UA.test(request.headers.get('user-agent') || '')) {
      return withPrivacyHeaders(new Response('This is a private site.', { status: 403, headers: { 'content-type': 'text/plain; charset=utf-8' } }));
    }
    return withPrivacyHeaders(await handle(request, env, ctx));
  },
};

async function handle(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;

    try {
      const magic = path.match(/^\/l\/([A-Za-z0-9_-]{20,64})$/);
      if (magic && method === 'GET') return handleMagicLink(request, env, magic[1]);

      if (path === '/logout') {
        return new Response(null, {
          status: 302,
          headers: { location: '/', 'set-cookie': `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax` },
        });
      }

      // Theme images are public so the sign-in screen can show them too.
      if (path === '/art/manifest.json' && method === 'GET') return artManifest(env);
      const art = path.match(/^\/art\/([a-z0-9-]+)$/);
      if (art && method === 'GET' && SLOTS.includes(art[1])) return artImage(request, env, ctx, art[1]);

      // Public: the Deploy workflow reads this to confirm the new build is live. Only ok, build and commit.
      if (path === '/api/health' && method === 'GET') return health(env);

      if (!path.startsWith('/api/')) {
        if (path === '/' || path === '/index.html') return page();
        if (path === '/favicon.ico') return new Response(null, { status: 204 });
        return Response.redirect(`${url.origin}/`, 302);
      }

      // Block cross-site writes: browsers cannot add this header from another site without CORS.
      if (method !== 'GET' && request.headers.get('x-requested-with') !== 'gift-list') {
        return err(403, 'Request blocked.');
      }

      const user = await currentUser(request, env);
      if (!user) return err(401, 'Please open your magic link to sign in.');

      if (path === '/api/me' && method === 'GET') {
        return json({
          user: { id: user.id, name: user.name, is_admin: !!user.is_admin, is_child: !!user.is_child },
          build: env.BUILD || 'dev',
        });
      }
      if (path === '/api/presents' && method === 'GET') return listPresents(env, url, user);
      if (path === '/api/presents' && method === 'POST') return createPresent(request, env, user);
      if (path === '/api/names' && method === 'GET') return listNames(env);
      // Children cannot see the full history, the export or the opening screen.
      if (user.is_child && (path === '/api/history' || path === '/api/export.csv' || path.endsWith('/opened'))) {
        return err(403, 'This part of the list is for grown-ups only.');
      }
      if (path === '/api/history' && method === 'GET') return recentHistory(env);
      if (path === '/api/export.csv' && method === 'GET') return exportCsv(env);

      const pm = path.match(/^\/api\/presents\/(\d+)(\/history|\/restore|\/opened)?$/);
      if (pm) {
        const id = Number(pm[1]);
        if (pm[2] === '/history' && method === 'GET') return presentHistory(env, user, id);
        if (pm[2] === '/opened' && method === 'POST') return setOpened(request, env, user, id);
        if (pm[2] === '/restore' && method === 'POST') {
          if (!user.is_admin) return err(403, 'Only admins can restore presents.');
          return restorePresent(env, user, id);
        }
        if (!pm[2] && method === 'PUT') return updatePresent(request, env, user, id);
        if (!pm[2] && method === 'DELETE') return deletePresent(request, env, user, id);
      }

      if (path.startsWith('/api/users')) {
        if (!user.is_admin) return err(403, 'Only admins can manage users.');
        if (path === '/api/users' && method === 'GET') return listUsers(env);
        if (path === '/api/users' && method === 'POST') return createUser(request, env, user);
        const um = path.match(/^\/api\/users\/(\d+)(\/link)?$/);
        if (um && um[2] && method === 'POST') return newLink(request, env, Number(um[1]));
        if (um && !um[2] && method === 'PATCH') return updateUser(request, env, user, Number(um[1]));
      }

      return err(404, 'Not found.');
    } catch (e) {
      console.error(e);
      return err(500, 'Something went wrong. Please try again.');
    }
}
