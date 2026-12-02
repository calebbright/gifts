// Worker entry point. Routes:
//   /api/health   public: status, build and commit (the deploy checks it)
//   /api/*        staff only: Cloudflare Access JWT checked on every request
//   /admin, /admin/*  staff only, then served from public/
//   anything else public, served from public/
// The protected paths are also listed in assets.run_worker_first in wrangler.jsonc, so the Worker checks them
// before any static file is served.
//
// Sign-in is Cloudflare Access (src/access.js). Only TTA tenant members get in (src/member.js): the Access token
// must carry the Entra claims tid, oid and acct, or the request is refused. An app with no Access in front of it
// switches to src/entra.js instead (docs/SETUP.md, "Sign in to Entra directly").

import { verifyAccessJwt, AccessError } from './access.js';

const STAFF_ONLY = [/^\/api\//, /^\/admin(\/|$)/];

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/api/health') return health(env);

    if (STAFF_ONLY.some((pattern) => pattern.test(url.pathname))) {
      let user;
      try {
        user = await verifyAccessJwt(request, env);
      } catch (err) {
        if (err instanceof AccessError) {
          console.warn(`Access check failed for ${url.pathname}: ${err.message}`);
          return json({ error: 'Sign in required.' }, 401);
        }
        throw err;
      }

      if (url.pathname === '/api/me') return json({ email: user.email, name: user.name });
      if (url.pathname.startsWith('/api/')) return json({ error: 'Not found.' }, 404);
    }

    return env.ASSETS.fetch(request);
  },
};

// Always 200 while the Worker is serving. "ok" is false when a part it depends on (the D1 database, once bound)
// does not answer, so the deploy check and a person can both see it.
async function health(env) {
  let ok = true;
  if (env.DB) {
    try {
      await env.DB.prepare('SELECT 1').first();
    } catch {
      ok = false;
    }
  }
  return json({ ok, build: env.BUILD || 'dev', commit: env.COMMIT || '' });
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}
