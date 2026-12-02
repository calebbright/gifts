// Run with: npm test   (node --test, no extra packages)
// The member rule on its own (src/member.js). The Access and Entra tests check it through each sign-in path.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ttaMember, isStaffEmail, TTA_TENANT_ID } from '../src/member.js';
import { SignInError } from '../src/jwt.js';

const member = { email: 'staff@thinktechnology.com.au', name: 'Staff', tid: TTA_TENANT_ID, oid: 'abc', acct: 0 };

test('a TTA member is identified by tid and oid', () => {
  assert.deepEqual(ttaMember(member), {
    id: `${TTA_TENANT_ID}.abc`,
    tenantId: TTA_TENANT_ID,
    objectId: 'abc',
    email: 'staff@thinktechnology.com.au',
    name: 'Staff',
  });
});

test('every part of the rule is required', () => {
  const cases = {
    'no tid': { tid: undefined },
    'tid in upper case': { tid: TTA_TENANT_ID.toUpperCase() },
    'no oid': { oid: undefined },
    'blank oid': { oid: '  ' },
    'no acct': { acct: undefined },
    'acct null': { acct: null },
    'acct 1': { acct: 1 },
    'acct false': { acct: false },
    'acct ""': { acct: '' },
    'foreign idp': { idp: 'https://sts.windows.net/11111111-2222-3333-4444-555555555555/' },
    'idp live.com': { idp: 'live.com' },
    'idp not a string': { idp: 7 },
    '#EXT# in upn': { upn: 'a_b.example#EXT#@thinktechnology.onmicrosoft.com' },
    'upn not a string': { upn: {} },
    '#EXT# in otherNames': { otherNames: ['a_b.example#EXT#@thinktechnology.com.au'] },
    'no email': { email: undefined },
    'other domain': { email: 'staff@othercorp.example' },
    'look-alike domain': { email: 'staff@thinktechnology.com.au.example' },
  };
  for (const [label, extra] of Object.entries(cases)) {
    assert.throws(() => ttaMember({ ...member, ...extra }), SignInError, label);
  }
});

test('admin lists only count TTA addresses', () => {
  assert.equal(isStaffEmail('Boss@ThinkTechnology.com.au'), true);
  for (const value of ['boss@othercorp.example', 'boss@sub.thinktechnology.com.au', 'a#EXT#@thinktechnology.com.au', 'a@b@thinktechnology.com.au', null, 7]) {
    assert.equal(isStaffEmail(value), false, String(value));
  }
});
