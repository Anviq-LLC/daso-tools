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
