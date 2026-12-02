import test from 'node:test';
import assert from 'node:assert/strict';
import { aliasesOnRename, addAliases, mergePreview, mergeCompanies, deleteTeam, deleteWorker, setWorkerArchived, workerBlockers } from '../dist/admin.mjs';
import { companyForFirm } from '../dist/firms.mjs';
import { directory } from '../src/directory.js';
import { masterStatements } from '../src/master.js';
import { addToRoster } from '../src/roster.js';

const base = () => ({
  companies: [{ id: 'a', name: 'Alpha GmbH', aliases: ['Alpha'] }, { id: 'b', name: 'Beta', aliases: ['Beta Bau'] }],
  teams: [{ id: 't1', companyId: 'a', name: 'Team 1' }, { id: 't2', companyId: 'b', name: 'team 1' }, { id: 't3', companyId: 'b', name: 'Nord' }],
  workers: [{ id: 'w1', companyId: 'b', teamId: 't2', name: 'Jan K' }, { id: 'w2', companyId: 'b', teamId: 't3', name: 'Ola M' }, { id: 'w3', companyId: 'a', teamId: 't1', name: 'Eva S' }],
  projectAgreements: [{ id: 'g1', companyId: 'b', project: 'P' }],
  docs: [{ id: 'd1', companyId: 'b' }, { id: 'd2', companyId: 'b', workerId: 'w1' }],
  rows: [{ id: 'r1', companyId: 'b', workerId: 'w2' }],
  invoiceReviews: { '2026-W1|P|b': { x: 1 }, '2026-W1|P|a': { x: 2 } },
  approvals: { '2026-W2|P|b': true },
  settings: {},
});

test('rename adds the old name as alias without duplicates', () => {
  assert.deepEqual(aliasesOnRename('Alt', 'Neu', ['x']), ['x', 'Alt']);
  assert.deepEqual(aliasesOnRename('Alt', 'Neu', ['alt ']), ['alt']);
  assert.deepEqual(aliasesOnRename('Same', ' same', []), []);
  assert.deepEqual(addAliases(['A'], ['a', 'B', 'Own'], 'own'), ['A', 'B']);
});

test('merge moves everything, keeps worker ids, adds aliases and archives the source', () => {
  const s = base(), p = mergePreview(s, 'b', 'a');
  assert.equal(p.workers, 2); assert.equal(p.teams, 2); assert.equal(p.mergedTeams, 1); assert.equal(p.docs, 2); assert.equal(p.keyConflicts, 1);
  assert.deepEqual(p.aliases, ['Beta', 'Beta Bau']);
  const n = mergeCompanies(s, 'b', 'a', 'T');
  assert.deepEqual(n.workers.map((w) => [w.id, w.companyId, w.teamId]), [['w1', 'a', 't1'], ['w2', 'a', 't3'], ['w3', 'a', 't1']]);
  assert.deepEqual(n.teams.map((t) => [t.id, t.companyId]), [['t1', 'a'], ['t3', 'a']]);
  assert.ok(n.projectAgreements.every((x) => x.companyId === 'a') && n.docs.every((x) => x.companyId === 'a') && n.rows[0].companyId === 'a');
  assert.deepEqual(n.companies[0].aliases, ['Alpha', 'Beta', 'Beta Bau']);
  assert.deepEqual(n.companies[1], { id: 'b', name: 'Beta', aliases: [], archived: true, archivedAt: 'T', mergedInto: 'a' });
  assert.deepEqual(Object.keys(n.invoiceReviews), ['2026-W1|P|a']);
  assert.deepEqual(n.invoiceReviews['2026-W1|P|a'], { x: 2 });
  assert.ok('2026-W2|P|a' in n.approvals);
  assert.equal(s.workers[0].companyId, 'b');
  assert.throws(() => mergeCompanies(s, 'a', 'a'), /verschieden/);
});

test('after a merge hours under the old name resolve to the target', () => {
  const n = mergeCompanies(base(), 'b', 'a');
  assert.equal(companyForFirm(n.companies, 'Beta Bau').id, 'a');
  assert.equal(companyForFirm(n.companies, 'beta').id, 'a');
  assert.equal(companyForFirm(n.companies, 'Alpha').id, 'a');
});

test('the nu_* mirror shows the merged state', () => {
  const n = mergeCompanies(base(), 'b', 'a');
  const d = directory(n);
  assert.deepEqual(d.companies.map((c) => [c.id, c.archived]), [['a', false], ['b', true]]);
  assert.ok(d.workers.every((w) => w.companyId === 'a'));
  const calls = [];
  const db = { prepare: (sql) => ({ bind: (...a) => (calls.push([sql, a]), {}) }) };
  masterStatements(db, n);
  const firm = calls.find(([q, a]) => q.includes('nu_firms') && a[0] === 'a');
  assert.equal(firm[1][2], JSON.stringify(['Alpha', 'Beta', 'Beta Bau']));
});

test('team-delete only for empty teams', () => {
  const s = base();
  assert.throws(() => deleteTeam(s, 't1'), /noch 2 Mitarbeiter|noch 1 Mitarbeiter/);
  assert.throws(() => deleteTeam(s, 'nope'), /nicht gefunden/);
  const out = deleteTeam({ ...s, teams: [...s.teams, { id: 't9', companyId: 'a', name: 'Leer' }] }, 't9');
  assert.equal(out.teams.length, 3);
});

test('archived workers can be restored and deleted unless referenced', () => {
  const s = base();
  assert.throws(() => deleteWorker(s, 'w1'), /zuerst archiviert/);
  const arch = setWorkerArchived(s, 'w1', true, 'T');
  assert.equal(arch.workers[0].archived, true);
  assert.equal(directory(arch).workers[0].archived, true);
  const del = deleteWorker(arch, 'w1');
  assert.equal(del.workers.some((w) => w.id === 'w1'), false);
  assert.deepEqual(del.docs.map((d) => d.id), ['d1']);
  assert.equal(setWorkerArchived(arch, 'w1', false).workers[0].archived, undefined);
  const ref = setWorkerArchived(s, 'w2', true);
  assert.match(deleteWorkerMsg(ref, 'w2'), /gebuchte Stunden/);
  const ag = setWorkerArchived({ ...s, rows: [], projectAgreements: [{ id: 'g', companyId: 'b', rates: { w3: 1 } }] }, 'w3', true);
  assert.equal(workerBlockers(ag, 'w3').length, 1);
});
const deleteWorkerMsg = (s, id) => { try { deleteWorker(s, id); } catch (e) { return e.message; } return ''; };

test('Obermonteur roster ignores archived firms and still adds teams and workers', () => {
  const s = mergeCompanies(base(), 'b', 'a');
  assert.throws(() => addToRoster(s, { op: 'team', companyId: 'b', name: 'X' }, 'n1'), /nicht gefunden/);
  const out = addToRoster(s, { op: 'team', companyId: 'a', name: 'Süd' }, 'n1');
  assert.equal(out.teams.at(-1).name, 'Süd');
});
