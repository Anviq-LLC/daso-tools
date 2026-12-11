import test from 'node:test';
import assert from 'node:assert/strict';
import { addAlias } from '../src/alias.js';

test('Alias wird nur bei aktiver Firma ergänzt, ohne Doppelte', () => {
  const state = { companies: [{ id: 'f1', name: 'Rafal', aliases: ['Rafal GmbH'] }, { id: 'f2', name: 'Alt', archived: true }], teams: [] };
  assert.deepEqual(addAlias(state, { companyId: 'f1', alias: 'Rafal Montage' }).companies[0].aliases, ['Rafal GmbH', 'Rafal Montage']);
  assert.deepEqual(addAlias(state, { companyId: 'f1', alias: 'rafal  gmbh' }).companies[0].aliases, ['Rafal GmbH']);
  assert.throws(() => addAlias(state, { companyId: 'f2', alias: 'X' }));
});
