import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeMaStaff, readMaOffice, nameKey, type MaPerson } from '../src/worker/staff.ts';
import { officeRows } from '../src/worker/office-feed.ts';

const ma = (id: string, name: string, role = 'Büro', archived_at: string | null = null): MaPerson => ({ id, name, role, email: null, archived_at });
const local = [{ id: 'pay-1', name_key: nameKey('Anna  Beck'), role: 'Büro' }];

test('same name as a payroll entry keeps that entry and only links the time data', () => {
  const out = mergeMaStaff([ma('ma-1', 'anna beck')], [], local);
  assert.deepEqual(out.extras, []);
  assert.deepEqual(out.links, [{ id: 'pay-1', role: 'Büro', maId: 'ma-1' }]);
});

test('new office staff appear under their Mitarbeiter id, archived or planned ones do not', () => {
  const out = mergeMaStaff(
    [ma('ma-2', 'Ben Roth', 'Geschäftsführung'), ma('ma-3', 'Cem Alt', 'Büro', '2026-01-01'), ma('ma-4', 'Dora Plan'), ma('ma-5', 'Eva Gleich')],
    [{ id: 'ma-4', name: 'Dora Plan', role: 'Büro' }, { id: 'pl-9', name: 'Eva Gleich', role: 'Büro' }], local);
  assert.deepEqual(out.extras.map(e => [e.id, e.name, e.from_month, e.removed_from_month]), [['ma-2', 'Ben Roth', '0000-00', null]]);
  assert.deepEqual(out.links.map(l => l.id), ['ma-2']);
});

test('an archived person with a payroll entry stays linked, so past time data is not lost', () => {
  assert.equal(mergeMaStaff([ma('ma-1', 'Anna Beck', 'Büro', '2026-01-01')], [], local).links.length, 1);
});

function db(master: string | null, rows: MaPerson[]) {
  return { prepare: (sql: string) => ({ first: async () => (master === null ? null : { value: master }), all: async () => ({ results: rows }), bind() { return this; }, sql }) } as unknown as D1Database;
}

test('Mitarbeiter staff count only when the tool is in charge, and only office roles', async () => {
  const rows = [ma('a', 'A'), ma('b', 'B', 'Monteur')];
  assert.deepEqual((await readMaOffice(db('1', rows))).map(p => p.id), ['a']);
  assert.deepEqual(await readMaOffice(db('0', rows)), []);
  assert.deepEqual(await readMaOffice(db(null, rows)), []);
  assert.deepEqual(await readMaOffice(undefined), []);
  assert.deepEqual(await readMaOffice({ prepare: () => { throw new Error('no table'); } } as unknown as D1Database), []);
});

test('time data keyed by the Mitarbeiter id comes out under the payroll id', async () => {
  const feed = { prepare: (sql: string) => ({ bind: () => ({ all: async () => ({ results: sql.includes('FROM absences')
    ? [{ employee_id: 'ma-1', day: '2026-11-03', type: 'vacation' }]
    : [{ employee_id: 'ma-1', started: '2026-11-02T07:00:00.000Z', ended: '2026-11-02T15:00:00.000Z', pause: null }] }) }) }) } as unknown as D1Database;
  const out = await officeRows(feed, [{ id: 'pay-1', role: 'Büro', maId: 'ma-1' }], { from: '2026-11-01', to: '2026-11-30' }, { from: '2026-10-30', to: '2026-12-03' });
  assert.equal(out.assignments[0].resource_id, 'pay-1');
  assert.equal(out.punches[0].resource_id, 'pay-1');
});
