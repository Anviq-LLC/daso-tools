import test from 'node:test';
import assert from 'node:assert/strict';
import { applyImport } from '../dist/bulk-import.mjs';

let n = 0;
const uid = () => 'id' + ++n;

test('creates firms, teams and workers from a pasted list and keeps existing ones', () => {
  const state = { companies: [{ id: 'c0', name: 'Rafal', rate: 40 }], teams: [], workers: [] };
  const r = applyImport(state, 'Firma;Team;Name;Funktion;Stundensatz\nRafal;T1;Jan Kowalski;Obermonteur;45,50\nRafal;T1;Piotr Nowak;;\nUniq GmbH;;;;\nRafal;T1;Jan Kowalski;Monteur;1', uid);
  assert.deepEqual([r.firms, r.teams, r.workers, r.errors.length], [1, 1, 2, 0]);
  assert.equal(state.companies.length, 2);
  const [jan, piotr] = state.workers;
  assert.deepEqual([jan.role, jan.rate, jan.teamId], ['Obermonteur', 45.5, state.teams[0].id]);
  assert.deepEqual([piotr.role, piotr.rate], ['Monteur', 40]);
  assert.equal(applyImport(state, 'Rafal;T1;Jan Kowalski', uid).workers, 0);
});

test('reports bad lines and does not create anything for them', () => {
  const state = { companies: [], teams: [], workers: [] };
  const r = applyImport(state, ';T1;X\nUniq;T1;Y;Monteur;abc', uid);
  assert.equal(r.errors.length, 2);
  assert.equal(state.companies.length, 0);
});

test('Kompanets spellings merge into one firm', () => {
  const state = { companies: [], teams: [], workers: [] };
  applyImport(state, 'Olexi Kompanets;T1;A\nOleksii Kompanets;T2;B', uid);
  assert.equal(state.companies.length, 1);
  assert.equal(state.companies[0].name, 'Oleksii Kompanets');
});
