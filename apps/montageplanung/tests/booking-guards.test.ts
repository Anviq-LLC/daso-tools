import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { absenceConflictSql, futureBookingsSql, germanDay, mayEndProject } from '../lib/booking-guards';

const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE assignments (id TEXT, resource_id TEXT, project_id TEXT, day TEXT, assignment_type TEXT);
  INSERT INTO assignments VALUES ('1','m1','p1','2026-12-16','project'),('2','m1','p1','2026-12-17','project'),('3','m1',NULL,'2026-12-21','vacation'),('4','m2','p1','2026-12-22','project'),('5','m2',NULL,'2026-12-23','sick');`);
const one = (q: { sql: string; args: string[] }) => JSON.parse(JSON.stringify(db.prepare(q.sql).all(...q.args))) as Record<string, unknown>[];

test('only bookings after today count, vacation days do not count as project bookings', () => {
  assert.equal(one(futureBookingsSql('project', 'p1', '2026-12-16'))[0].n, 2);
  assert.equal(one(futureBookingsSql('resource', 'm1', '2026-12-16'))[0].n, 1);
  assert.equal(one(futureBookingsSql('project', 'p1', '2026-12-31'))[0].n, 0);
});

test('a project booking over vacation or sick days is found, other days are free', () => {
  assert.deepEqual(one(absenceConflictSql(['m1'], '2026-12-21', '2026-12-22')), [{ resource_id: 'm1', day: '2026-12-21' }]);
  assert.deepEqual(one(absenceConflictSql(['m1', 'm2'], '2026-12-22', '2026-12-24')), [{ resource_id: 'm2', day: '2026-12-23' }]);
  assert.deepEqual(one(absenceConflictSql(['m1'], '2026-12-16', '2026-12-18')), []);
  assert.equal(germanDay('2026-12-21'), '21.12.2026');
});

test('only the project Obermonteur or a planner may end a project', () => {
  assert.equal(mayEndProject('planer', null, 'r1'), true)
  assert.equal(mayEndProject('obermonteur', 'r1', 'r1'), true)
  assert.equal(mayEndProject('obermonteur', 'r2', 'r1'), false)
  assert.equal(mayEndProject('obermonteur', 'r1', null), false)
  assert.equal(mayEndProject('obermonteur', null, null), false)
  assert.equal(mayEndProject('monteur', 'r1', 'r1'), false)
})
