import test from 'node:test';
import assert from 'node:assert/strict';
import { importRows, deleteBlockers } from '../src/employees.js';
import worker from '../src/worker.js';

test('import never brings deleted people back', () => {
  const plan = [{ id: 'a', name: 'A', role: 'Monteur', archived_at: null }, { id: 'b', name: 'B', role: 'Monteur', archived_at: null }];
  assert.deepEqual(importRows(plan, [], ['a']).map((r) => r.id), ['b']);
});

test('deleting needs an archived person without any reference, with a German reason otherwise', () => {
  const none = { punches: 0, absences: 0, vacations: 0, planAssignments: 0 };
  assert.match(deleteBlockers({ name: 'A', archived_at: null }, none)[0], /zuerst archivieren/);
  assert.match(deleteBlockers({ name: 'Anna', archived_at: 'x' }, { ...none, punches: 3, planAssignments: 2 })[0], /3 Stempelzeiten, 2 Einteilungen/);
  assert.deepEqual(deleteBlockers({ name: 'A', archived_at: 'x' }, none), []);
  assert.deepEqual(deleteBlockers(null, none), ['Mitarbeiter nicht gefunden.']);
});

function fakeDb(emp, counts, log) {
  return {
    prepare: (sql) => ({
      bind() { return this; },
      first: async () => (/FROM employees WHERE id/.test(sql) ? emp : { n: counts[sql.match(/FROM (\w+)/)[1]] ?? 0 }),
      all: async () => ({ results: [] }),
      _sql: sql,
    }),
    batch: async (stmts) => { log.push(...stmts.map((s) => s._sql)); return []; },
  };
}
const del = (env) => worker.fetch(new Request('https://x/api/employees/delete', { method: 'POST', headers: { 'sec-fetch-site': 'same-origin' }, body: JSON.stringify({ id: 'e1' }) }), { DEV_IDENTITY: '1', ...env });

test('delete endpoint: refuses active or referenced people, deletes archived unreferenced ones and leaves a tombstone', async () => {
  const log = [];
  assert.equal((await del({ DB: fakeDb({ id: 'e1', name: 'A', archived_at: null }, {}, log) })).status, 409);
  const used = await del({ DB: fakeDb({ id: 'e1', name: 'A', archived_at: 'x' }, {}, log), PLAN: fakeDb(null, { assignments: 4 }, log) });
  assert.equal(used.status, 409);
  assert.match((await used.json()).error, /4 Einteilungen/);
  assert.equal(log.length, 0);
  const ok = await del({ DB: fakeDb({ id: 'e1', name: 'A', archived_at: 'x' }, {}, log), PLAN: fakeDb(null, {}, log) });
  assert.equal(ok.status, 200);
  assert.ok(log.some((s) => /deleted_employees/.test(s)) && log.some((s) => /DELETE FROM employees/.test(s)));
});
