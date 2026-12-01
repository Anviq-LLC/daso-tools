import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { masterStatements } from '../src/master.js';

const sql = (f) => readFileSync(new URL(`../migrations/${f}`, import.meta.url), 'utf8');
const blob = {
  settings: { nuMaster: true },
  companies: [{ id: 'c1', name: 'Firma Eins', aliases: ['F1'] }, { id: 'c2', name: 'Alt', archived: true }],
  teams: [{ id: 't1', companyId: 'c1', name: 'T1' }],
  workers: [{ id: 'w1', companyId: 'c1', teamId: 't1', name: 'Jan', role: 'Obermonteur' }, { id: 'w2', companyId: 'c1', name: 'Ola', inactive: true }],
  projectAgreements: [{ id: 'a1', companyId: 'c1', allProjects: true, fitterRateCents: 3500 }, { companyId: 'c1', projectId: 'p1', project: 'P', foremanRateCents: 4500 }],
};

function db() {
  const d = new DatabaseSync(':memory:');
  d.exec(sql('0001_state.sql'));
  d.prepare("INSERT INTO state VALUES ('main', ?, 't', 'now', 'x')").run(JSON.stringify(blob));
  d.exec(sql('0002_master.sql'));
  return d;
}
const rows = (d, t) => d.prepare(`SELECT * FROM ${t} ORDER BY id`).all().map((r) => ({ ...r }));
const stub = { prepare: (q) => ({ q, a: [], bind(...a) { return { q, a }; } }) };
function apply(d, state) {
  d.exec('BEGIN');
  for (const s of masterStatements(stub, state)) d.prepare(s.q).run(...s.a);
  d.exec('COMMIT');
}

test('the migration fills the tables from the existing row', () => {
  const d = db();
  assert.deepEqual(rows(d, 'nu_firms').map((r) => [r.id, r.aliases, r.archived]), [['c1', '["F1"]', 0], ['c2', '[]', 1]]);
  assert.deepEqual(rows(d, 'nu_workers').map((r) => [r.id, r.team_id, r.archived]), [['w1', 't1', 0], ['w2', null, 1]]);
  assert.equal(rows(d, 'nu_agreements').length, 1, 'rows without id are left to the first save');
  assert.equal(d.prepare("SELECT value FROM nu_settings WHERE key = 'nuMaster'").get().value, '1');
});

test('a save replaces the rows and the switch', () => {
  const d = db();
  apply(d, { ...blob, settings: {}, companies: [{ id: 'c3', name: 'Neu' }], workers: [], teams: [] });
  assert.deepEqual(rows(d, 'nu_firms').map((r) => r.id), ['c3']);
  assert.equal(rows(d, 'nu_workers').length, 0);
  assert.equal(rows(d, 'nu_agreements').length, 2, 'agreements without id get a stable one');
  assert.equal(d.prepare("SELECT value FROM nu_settings WHERE key = 'nuMaster'").get().value, '0');
});
