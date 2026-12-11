import test from 'node:test';
import assert from 'node:assert/strict';
import { addAlias, applyFirmFix } from '../src/alias.js';

test('Alias wird nur bei aktiver Firma ergänzt, ohne Doppelte', () => {
  const state = { companies: [{ id: 'f1', name: 'Rafal', aliases: ['Rafal GmbH'] }, { id: 'f2', name: 'Alt', archived: true }], teams: [] };
  assert.deepEqual(addAlias(state, { companyId: 'f1', alias: 'Rafal Montage' }).companies[0].aliases, ['Rafal GmbH', 'Rafal Montage']);
  assert.deepEqual(addAlias(state, { companyId: 'f1', alias: 'rafal  gmbh' }).companies[0].aliases, ['Rafal GmbH']);
  assert.throws(() => addAlias(state, { companyId: 'f2', alias: 'X' }));
});

test('Zusammenführen verschiebt Mitarbeiter, Archivieren trifft nur die eine Person', () => {
  const state = { companies: [{ id: 'f1', name: 'A' }, { id: 'f2', name: 'A' }], workers: [{ id: 'w1', companyId: 'f1' }, { id: 'w2', companyId: 'f2' }] };
  assert.equal(applyFirmFix(state, { op: 'mergeFirms', companyId: 'f1', targetId: 'f2' }).workers[0].companyId, 'f2');
  assert.deepEqual(applyFirmFix(state, { op: 'archiveWorker', workerId: 'w1' }).workers.map((w) => !!w.archived), [true, false]);
});
