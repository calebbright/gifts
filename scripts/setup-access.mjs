#!/usr/bin/env node
// Creates or updates this app's Cloudflare Access application and its policy, so only TTA members get in.
// Safe to re-run: it finds the app by name and updates it and its policy in place.
//
// How to run it. docs/SETUP.md section 5a has the same steps, with how to make the token:
//   1. Open a terminal. On a Mac: press Command + Space, type Terminal, then press Return. On Windows: select
//      Start, type Terminal, then press Enter.
//   2. Type  cd ~/code/<repo>  and press Return. (The first time, type  cd ~  then
//      gh repo clone onthink/<repo> code/<repo>  first, pressing Return after each.)
//   3. Type  git pull  and press Return.
//   4. Give it the API token, for this terminal window only. On a Mac type
//        export CLOUDFLARE_API_TOKEN='<the token>'
//      and on Windows type
//        $env:CLOUDFLARE_API_TOKEN = '<the token>'
//      with the token pasted in place of <the token>, then press Return.
//   5. Type  node scripts/setup-access.mjs --dry-run  and press Return. It reads only, and prints what it would send.
//   6. If that worked, type  node scripts/setup-access.mjs  and press Return. It creates or updates the app.
//   With no token,  node scripts/setup-access.mjs --dry-run --skip-claims-check  prints the request bodies only.
//
// Options: --name <Access app name> (default: "name" in wrangler.jsonc)
//          --host <public address>  (default: the first route pattern in wrangler.jsonc)
//
// The API token needs, on the Think Technology Australia account:
//   Access: Apps and Policies Edit, and Access: Organizations, Identity Providers, and Groups Read.
//
// What it sets up (docs/SETUP.md step 5 does the same by hand):
//   - destinations <host>/admin and <host>/api
//   - only the login method "Login with Microsoft Account", with Instant Auth
//   - one app policy: include emails ending @thinktechnology.com.au; require that login method, OIDC claim
//     acct = 0 and OIDC claim tid = TTA's tenant. No Service Auth rule, no reusable policy.
// Before it changes anything it reads the login method and stops unless it passes the claims tid, oid, acct and
// idp (docs/SETUP.md, "Before you start"). Without them the Worker refuses everyone.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const ACCOUNT_ID = '69c2a89e81c224a090be4fe5879924d0';
export const LOGIN_METHOD_ID = '70539966-3a1e-4f10-b93c-a65dca22e20e';
export const TTA_TENANT_ID = 'd87e3b32-9e6d-4bba-9733-6af3397b627e';
export const STAFF_DOMAIN = 'thinktechnology.com.au';
export const POLICY_NAME = 'TTA members (Microsoft)';
export const REQUIRED_CLAIMS = ['tid', 'oid', 'acct', 'idp'];
const API = 'https://api.cloudflare.com/client/v4';

export const CLAIMS_STEPS = `The login method "Login with Microsoft Account" does not pass the Entra claims yet.
Without them every sign-in to this app is refused. Do these one-off steps first (docs/SETUP.md, "Before you start"):

1. In your web browser, open https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationMenuBlade/~/TokenConfiguration/appId/30ce0fc5-55d2-4388-9bd4-5f590f584320
   (Entra admin centre > Identity > Applications > App registrations > All applications > Cloudflare SSO > Token configuration).
   Sign in with your TTA admin account if it asks.
2. Select Add optional claim, then ID.
3. Tick acct and upn, then select Add. If Entra asks to add the Microsoft Graph profile permission, tick it and select Add.
4. Open https://one.dash.cloudflare.com/69c2a89e81c224a090be4fe5879924d0/
   (Cloudflare Zero Trust, Think Technology Australia account). Sign in if it asks.
5. Go to Integrations > Identity providers.
6. Select Login with Microsoft Account, then Edit.
7. Under Optional configurations > OIDC Claims, add tid, oid, acct, idp and upn. Type each one and press Return after it.
   Do not add groups.
8. Select Save, then Test, and sign in.
9. Check that oidc_fields shows tid as ${TTA_TENANT_ID} and acct as 0.
10. Come back to this terminal, type  node scripts/setup-access.mjs --dry-run  and press Return (Enter on Windows).`;

export function appBody({ name, host }) {
  return {
    name,
    type: 'self_hosted',
    domain: `${host}/admin`,
    destinations: [
      { type: 'public', uri: `${host}/admin` },
      { type: 'public', uri: `${host}/api` },
    ],
    allowed_idps: [LOGIN_METHOD_ID],
    auto_redirect_to_identity: true,
    app_launcher_visible: false,
    session_duration: '24h',
  };
}

export function policyBody() {
  return {
    name: POLICY_NAME,
    decision: 'allow',
    precedence: 1,
    include: [{ email_domain: { domain: STAFF_DOMAIN } }],
    require: [
      { login_method: { id: LOGIN_METHOD_ID } },
      { oidc: { claim_name: 'acct', claim_value: '0', identity_provider_id: LOGIN_METHOD_ID } },
      { oidc: { claim_name: 'tid', claim_value: TTA_TENANT_ID, identity_provider_id: LOGIN_METHOD_ID } },
    ],
    exclude: [],
  };
}

// The claims the login method is missing, or a reason it cannot be used. Empty when it is ready.
export function loginMethodProblems(idp) {
  const problems = [];
  if (!idp || idp.type !== 'azureAD') problems.push('it is not a Microsoft Entra ID login method');
  if (idp?.config?.directory_id !== TTA_TENANT_ID) problems.push(`its directory is not the TTA tenant ${TTA_TENANT_ID}`);
  const claims = Array.isArray(idp?.config?.claims) ? idp.config.claims : [];
  const missing = REQUIRED_CLAIMS.filter((c) => !claims.includes(c));
  if (missing.length) problems.push(`it does not pass the OIDC claims ${missing.join(', ')}`);
  return problems;
}

export function parseArgs(argv) {
  const opts = { dryRun: false, skipClaimsCheck: false, name: null, host: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--skip-claims-check') opts.skipClaimsCheck = true;
    else if (arg === '--name' || arg === '--host') {
      const value = argv[++i];
      if (!value || value.startsWith('--')) throw new Error(`${arg} needs a value. Type it after ${arg}, in quotes if it has spaces, for example  node scripts/setup-access.mjs --dry-run ${arg} ${arg === '--name' ? '"Asset register"' : 'asset-register.ttaconnect.com.au'}  and press Return.`);
      opts[arg.slice(2)] = value;
    } else throw new Error(`Unknown option ${arg}. The options are --dry-run, --skip-claims-check, --name and --host. Type the command again without ${arg} and press Return.`);
  }
  if (opts.skipClaimsCheck && !opts.dryRun) {
    throw new Error('--skip-claims-check only works with --dry-run. A real run always checks the login method. Type  node scripts/setup-access.mjs --dry-run --skip-claims-check  and press Return, or leave out --skip-claims-check.');
  }
  return opts;
}

// Name and host from wrangler.jsonc, so the script runs with no arguments.
export function wranglerDefaults(text) {
  const json = text.replace(/("(?:[^"\\]|\\.)*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m, str) => str ?? '');
  const config = JSON.parse(json);
  return { name: config.name, host: config.routes?.[0]?.pattern };
}

async function api(token, method, path, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    const errors = (data?.errors || []).map((e) => `${e.code}: ${e.message}`).join('; ');
    throw new Error(`${method} ${path} failed (${res.status})${errors ? `: ${errors}` : ''}.`);
  }
  return data.result;
}

// Runs the setup. log prints a line. Returns { aud, appId, policyId } (null ids in a dry run that would create).
export async function run(opts, { token, log = console.log }) {
  const { name, host } = opts;
  if (!name || !host || name === 'app' || host === 'app.ttaconnect.com.au') {
    throw new Error(`Set "name" and the route pattern in wrangler.jsonc (or pass --name and --host) first:
1. In your web browser, open https://github.com/onthink/<repo>/edit/main/wrangler.jsonc (your repo's name in place of <repo>).
2. On the line "name": "app", replace app with the Worker name.
3. On the line with "pattern": "app.ttaconnect.com.au", replace app.ttaconnect.com.au with the app's public address.
4. Select Commit changes..., then Create a new branch for this commit and start a pull request, then Propose changes.
5. Select Create pull request. When it shows All checks have passed, select Merge pull request, then Confirm merge.
6. Back in this terminal, type  git pull  and press Return, then type  node scripts/setup-access.mjs --dry-run  and press Return.`);
  }
  if (!token && !(opts.dryRun && opts.skipClaimsCheck)) {
    throw new Error(`Set CLOUDFLARE_API_TOKEN. Without one, only --dry-run --skip-claims-check works.
1. Make the token as in docs/SETUP.md section 5a steps 1 to 8, and copy it.
2. On a Mac, type  export CLOUDFLARE_API_TOKEN='<the token>'  with the token in place of <the token>, and press Return.
   On Windows, type  $env:CLOUDFLARE_API_TOKEN = '<the token>'  with the token in place of <the token>, and press Enter.
3. Type  node scripts/setup-access.mjs --dry-run  and press Return.`);
  }
  const base = `/accounts/${ACCOUNT_ID}/access`;
  const app = appBody({ name, host });
  const policy = policyBody();

  if (!token) {
    log('Dry run with no token: nothing was read or sent. The login method claims were not checked.');
    log(`Would create or update the Access application:\n${JSON.stringify(app, null, 2)}`);
    log(`Would create or update its policy:\n${JSON.stringify(policy, null, 2)}`);
    return { aud: null, appId: null, policyId: null };
  }

  if (opts.skipClaimsCheck) {
    log('Skipping the login method check (dry run only).');
  } else {
    const idp = await api(token, 'GET', `${base}/identity_providers/${LOGIN_METHOD_ID}`);
    const problems = loginMethodProblems(idp);
    if (problems.length) {
      const err = new Error(`Login with Microsoft Account is not ready: ${problems.join('; ')}.\n\n${CLAIMS_STEPS}`);
      err.code = 'CLAIMS_MISSING';
      throw err;
    }
    log('Login with Microsoft Account passes tid, oid, acct and idp.');
  }

  const found = await api(token, 'GET', `${base}/apps?name=${encodeURIComponent(name)}&exact=true`);
  const existing = (Array.isArray(found) ? found : []).filter((a) => a.name === name);
  if (existing.length > 1) {
    throw new Error(`More than one Access application is named "${name}". Rename or remove the extra one first:
1. In your web browser, open https://one.dash.cloudflare.com/${ACCOUNT_ID}/access/apps (Zero Trust > Access > Applications).
2. Find the applications named "${name}". Open the one you do not want, then rename it or select Delete.
3. Back in this terminal, type  node scripts/setup-access.mjs --dry-run  and press Return.`);
  }
  let current = existing[0] || null;

  if (opts.dryRun) {
    log(`${current ? `Would update application ${current.id}` : 'Would create the application'}:\n${JSON.stringify(app, null, 2)}`);
  } else if (current) {
    current = await api(token, 'PUT', `${base}/apps/${current.id}`, app);
    log(`Updated application ${current.id}.`);
  } else {
    current = await api(token, 'POST', `${base}/apps`, app);
    log(`Created application ${current.id}.`);
  }

  let policyId = null;
  let others = [];
  if (current) {
    const policies = await api(token, 'GET', `${base}/apps/${current.id}/policies`);
    const list = Array.isArray(policies) ? policies : [];
    const ours = list.find((p) => p.name === POLICY_NAME);
    others = list.filter((p) => p !== ours);
    if (opts.dryRun) {
      log(`${ours ? `Would update policy ${ours.id}` : 'Would create the policy'}:\n${JSON.stringify(policy, null, 2)}`);
    } else if (ours) {
      policyId = (await api(token, 'PUT', `${base}/apps/${current.id}/policies/${ours.id}`, policy)).id;
      log(`Updated policy ${policyId}.`);
    } else {
      policyId = (await api(token, 'POST', `${base}/apps/${current.id}/policies`, policy)).id;
      log(`Created policy ${policyId}.`);
    }
  } else {
    log(`Would create the policy:\n${JSON.stringify(policy, null, 2)}`);
  }

  if (others.length) {
    const names = others.map((p) => `"${p.name}" (${p.decision})`).join(', ');
    const err = new Error(`The application also has other policies: ${names}. Remove them, so only "${POLICY_NAME}" lets people in. Never attach "TTA MCP - Any TTA account" or a Service Auth policy.
1. In your web browser, open https://one.dash.cloudflare.com/${ACCOUNT_ID}/access/apps (Zero Trust > Access > Applications).
2. Select "${name}", then open Policies.
3. Remove each policy named above. Keep "${POLICY_NAME}".
4. Save the application.
5. Back in this terminal, type  node scripts/setup-access.mjs  and press Return (Enter on Windows).`);
    err.code = 'OTHER_POLICIES';
    throw err;
  }

  const aud = current?.aud || null;
  if (aud) {
    log(`Audience (AUD) tag: ${aud}
Put it in ACCESS_AUD in wrangler.jsonc and merge that change (docs/SETUP.md section 5a steps 22 to 26):
1. Copy the tag above.
2. In your web browser, open https://github.com/onthink/<repo>/edit/main/wrangler.jsonc (your repo's name in place of <repo>).
3. On the line "ACCESS_AUD": "", paste the tag between the two quotes.
4. Select Commit changes..., then Create a new branch for this commit and start a pull request, then Propose changes.
5. Select Create pull request. When it shows All checks have passed, select Merge pull request, then Confirm merge.`);
  }
  return { aud, appId: current?.id || null, policyId };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const root = fileURLToPath(new URL('..', import.meta.url));
  const defaults = wranglerDefaults(readFileSync(`${root}wrangler.jsonc`, 'utf8'));
  opts.name ??= defaults.name;
  opts.host ??= defaults.host;
  await run(opts, { token: process.env.CLOUDFLARE_API_TOKEN });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(err.code === 'CLAIMS_MISSING' ? 3 : 1);
  });
}
