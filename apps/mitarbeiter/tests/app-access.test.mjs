import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanGrant, groupGrants } from '../src/app-access.js';

test('apps without roles take no role, apps with roles require a valid one', () => {
  assert.equal(cleanGrant('portal', ''), '');
  assert.throws(() => cleanGrant('portal', 'gf'), /Ungültige Rolle/);
  assert.equal(cleanGrant('lohn', 'GF'), 'gf');
  assert.throws(() => cleanGrant('lohn', ''), /Ungültige Rolle/);
  assert.throws(() => cleanGrant('nope', ''), /Unbekannte App/);
});

test('grants are grouped per email', () => {
  assert.deepEqual(groupGrants([{ email: 'a@x', app: 'portal', role: '' }, { email: 'a@x', app: 'lohn', role: 'gf' }]), { 'a@x': { portal: '', lohn: 'gf' } });
});

import { ROLES, matchRole } from '../src/app-access.js';
test('every role preset only uses valid apps and roles', () => {
  for (const r of Object.values(ROLES)) for (const [app, role] of Object.entries(r.grants)) assert.equal(cleanGrant(app, role), role);
});
test('a person is matched to a role only on an exact fit', () => {
  assert.equal(matchRole({}), '');
  assert.equal(matchRole(ROLES.monteur.grants), 'monteur');
  assert.equal(matchRole({ ...ROLES.monteur.grants, aufmass: '' }), 'individuell');
});

test('roles with identical grants are told apart by the chosen role', () => {
  assert.deepEqual(ROLES.entwickler.grants, ROLES.gf.grants);
  assert.equal(matchRole(ROLES.entwickler.grants, 'entwickler'), 'entwickler');
  assert.equal(matchRole(ROLES.entwickler.grants), 'gf');
});
