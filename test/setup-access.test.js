// Run with: npm test   (node --test, no extra packages)
// scripts/setup-access.mjs against a stubbed Cloudflare API. Nothing is sent to Cloudflare.
import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  run,
  parseArgs,
  appBody,
  policyBody,
  loginMethodProblems,
  wranglerDefaults,
  ACCOUNT_ID,
  LOGIN_METHOD_ID,
  TTA_TENANT_ID,
  POLICY_NAME,
} from '../scripts/setup-access.mjs';

const realFetch = globalThis.fetch;
const BASE = `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/access`;
const opts = { name: 'Widgets', host: 'widgets.ttaconnect.com.au', dryRun: false, skipClaimsCheck: false };
const readyIdp = {
  id: LOGIN_METHOD_ID,
  type: 'azureAD',
  name: 'Login with Microsoft Account',
  config: { directory_id: TTA_TENANT_ID, claims: ['tid', 'oid', 'acct', 'idp', 'upn'] },
};

let state;
let requests;

function ok(result) {
  return Response.json({ success: true, errors: [], result });
}

beforeEach(() => {
  requests = [];
  state = { idp: readyIdp, apps: [], policies: {} };
  globalThis.fetch = async (url, init = {}) => {
    const method = init.method || 'GET';
    const u = new URL(String(url));
    const path = `${u.origin}${u.pathname}`;
    const body = init.body ? JSON.parse(init.body) : undefined;
    requests.push({ method, path, query: u.searchParams, body });
    assert.equal(init.headers.Authorization, 'Bearer test-token');
    if (method === 'GET' && path === `${BASE}/identity_providers/${LOGIN_METHOD_ID}`) return ok(state.idp);
    if (method === 'GET' && path === `${BASE}/apps`) return ok(state.apps.filter((a) => a.name === u.searchParams.get('name')));
    if (method === 'POST' && path === `${BASE}/apps`) {
      const app = { ...body, id: 'app-1', aud: 'aud-tag-1' };
      state.apps.push(app);
      state.policies[app.id] = [];
      return ok(app);
    }
    const appMatch = path.match(/\/apps\/([^/]+)$/);
    if (method === 'PUT' && appMatch) return ok({ ...body, id: appMatch[1], aud: 'aud-tag-1' });
    const polList = path.match(/\/apps\/([^/]+)\/policies$/);
    if (polList && method === 'GET') return ok(state.policies[polList[1]] || []);
    if (polList && method === 'POST') {
      const p = { ...body, id: 'pol-1' };
      (state.policies[polList[1]] ||= []).push(p);
      return ok(p);
    }
    const polOne = path.match(/\/apps\/([^/]+)\/policies\/([^/]+)$/);
    if (polOne && method === 'PUT') return ok({ ...body, id: polOne[2] });
    throw new Error(`unexpected ${method} ${path}`);
  };
});

after(() => {
  globalThis.fetch = realFetch;
});

const writes = () => requests.filter((r) => r.method !== 'GET');
const quiet = { token: 'test-token', log: () => {} };

test('the application accepts only Login with Microsoft Account, with Instant Auth, on /admin and /api', () => {
  const app = appBody(opts);
  assert.deepEqual(app.allowed_idps, [LOGIN_METHOD_ID]);
  assert.equal(app.auto_redirect_to_identity, true);
  assert.equal(app.type, 'self_hosted');
  assert.deepEqual(app.destinations.map((d) => d.uri), ['widgets.ttaconnect.com.au/admin', 'widgets.ttaconnect.com.au/api']);
  assert.equal('policies' in app, false);
});

test('the policy includes the TTA domain and requires the login method, acct 0 and the TTA tenant', () => {
  const policy = policyBody();
  assert.equal(policy.decision, 'allow');
  assert.deepEqual(policy.include, [{ email_domain: { domain: 'thinktechnology.com.au' } }]);
  assert.deepEqual(policy.require, [
    { login_method: { id: LOGIN_METHOD_ID } },
    { oidc: { claim_name: 'acct', claim_value: '0', identity_provider_id: LOGIN_METHOD_ID } },
    { oidc: { claim_name: 'tid', claim_value: TTA_TENANT_ID, identity_provider_id: LOGIN_METHOD_ID } },
  ]);
  // No Service Auth, no "everyone", no reusable policy.
  const text = JSON.stringify(policy);
  for (const banned of ['service_token', 'any_valid_service_token', 'everyone', 'Any TTA account']) assert.ok(!text.includes(banned), banned);
  assert.equal(policy.decision === 'non_identity', false);
});

test('it stops before changing anything when the login method does not pass the claims', async () => {
  for (const config of [
    { directory_id: TTA_TENANT_ID },
    { directory_id: TTA_TENANT_ID, claims: [] },
    { directory_id: TTA_TENANT_ID, claims: ['tid', 'oid', 'upn'] },
    { directory_id: '11111111-2222-3333-4444-555555555555', claims: ['tid', 'oid', 'acct', 'idp'] },
  ]) {
    requests = [];
    state.idp = { ...readyIdp, config };
    await assert.rejects(run(opts, quiet), (err) => err.code === 'CLAIMS_MISSING' && /OIDC Claims/.test(err.message));
    assert.equal(writes().length, 0);
    assert.equal(requests.length, 1);
  }
});

test('the claims check names what is missing', () => {
  assert.deepEqual(loginMethodProblems(readyIdp), []);
  assert.match(loginMethodProblems({ ...readyIdp, config: { directory_id: TTA_TENANT_ID, claims: ['tid'] } }).join(), /oid, acct, idp/);
});

test('a first run creates the application and its policy, and prints the AUD tag', async () => {
  const lines = [];
  const result = await run(opts, { token: 'test-token', log: (l) => lines.push(l) });
  assert.deepEqual(writes().map((r) => `${r.method} ${r.path.replace(BASE, '')}`), ['POST /apps', 'POST /apps/app-1/policies']);
  assert.equal(result.aud, 'aud-tag-1');
  assert.ok(lines.some((l) => l.includes('aud-tag-1')));
  assert.equal(requests.find((r) => r.method === 'GET' && r.path === `${BASE}/apps`).query.get('exact'), 'true');
});

test('a second run updates the same application and policy in place', async () => {
  state.apps = [{ ...appBody(opts), id: 'app-1', aud: 'aud-tag-1' }];
  state.policies['app-1'] = [{ ...policyBody(), id: 'pol-9' }];
  const result = await run(opts, quiet);
  assert.deepEqual(writes().map((r) => `${r.method} ${r.path.replace(BASE, '')}`), ['PUT /apps/app-1', 'PUT /apps/app-1/policies/pol-9']);
  assert.equal(result.policyId, 'pol-9');
});

test('it refuses to finish while another policy can let people in', async () => {
  state.apps = [{ ...appBody(opts), id: 'app-1', aud: 'aud-tag-1' }];
  state.policies['app-1'] = [{ ...policyBody(), id: 'pol-9' }, { id: 'pol-x', name: 'Deploy check', decision: 'non_identity' }];
  await assert.rejects(run(opts, quiet), (err) => err.code === 'OTHER_POLICIES' && /Deploy check/.test(err.message));
});

test('a dry run reads but never writes', async () => {
  await run({ ...opts, dryRun: true }, quiet);
  assert.equal(writes().length, 0);
  assert.ok(requests.some((r) => r.path.endsWith(`/identity_providers/${LOGIN_METHOD_ID}`)));
});

test('a dry run with no token sends nothing and prints the request bodies', async () => {
  const lines = [];
  await run({ ...opts, dryRun: true, skipClaimsCheck: true }, { token: undefined, log: (l) => lines.push(l) });
  assert.equal(requests.length, 0);
  assert.ok(lines.join('\n').includes(POLICY_NAME));
});

test('the claims check can only be skipped in a dry run', () => {
  assert.throws(() => parseArgs(['--skip-claims-check']), /only works with --dry-run/);
  assert.deepEqual(parseArgs(['--dry-run', '--skip-claims-check', '--name', 'Widgets']), { dryRun: true, skipClaimsCheck: true, name: 'Widgets', host: null });
  assert.throws(() => parseArgs(['--name']), /needs a value/);
  assert.throws(() => parseArgs(['--yes']), /Unknown option/);
});

test('a real run needs a token, and a name and host other than the template defaults', async () => {
  await assert.rejects(run(opts, { token: undefined, log: () => {} }), /CLOUDFLARE_API_TOKEN/);
  await assert.rejects(run({ ...opts, name: 'app', host: 'app.ttaconnect.com.au' }, quiet), /wrangler\.jsonc/);
});

test('the defaults come from wrangler.jsonc', () => {
  const text = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  assert.deepEqual(wranglerDefaults(text), { name: 'app', host: 'app.ttaconnect.com.au' });
});
