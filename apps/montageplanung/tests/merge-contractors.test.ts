import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mergeContractorStatements } from '../lib/merge-contractors';

function setup() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE resources (id TEXT PRIMARY KEY, name TEXT, kind TEXT, archived_at TEXT);
    CREATE TABLE assignments (id TEXT PRIMARY KEY, resource_id TEXT, project_id TEXT, day TEXT, assignment_type TEXT DEFAULT 'project', count INTEGER DEFAULT 1);
    CREATE UNIQUE INDEX u ON assignments(resource_id, project_id, day);
    INSERT INTO resources VALUES ('a','Kompanets','contractor',NULL),('b','Kompanets GmbH','contractor',NULL);
    INSERT INTO assignments VALUES ('1','a','p1','2026-11-02','project',2),('2','b','p1','2026-11-02','project',3),('3','b','p2','2026-11-03','project',1),('4','b',NULL,'2026-11-04','vacation',1),('5','a',NULL,'2026-11-04','vacation',1);`);
  return db;
}
const run = (db: DatabaseSync) => { db.exec('BEGIN'); for (const s of mergeContractorStatements('b', 'a', 'now')) db.prepare(s.sql).run(...(s.args as string[])); db.exec('COMMIT'); };

test('plannings move to the target, same project and day add up, nothing is lost', () => {
  const db = setup();
  const total = (db.prepare("SELECT SUM(count) AS n FROM assignments WHERE assignment_type='project'").get() as { n: number }).n;
  run(db);
  const rows = db.prepare('SELECT resource_id, project_id, day, count FROM assignments ORDER BY day, project_id').all() as { resource_id: string; project_id: string | null; day: string; count: number }[];
  assert.ok(rows.every((r) => r.resource_id === 'a'), 'everything now belongs to the target');
  assert.equal(rows.find((r) => r.project_id === 'p1')!.count, 5, 'same project and day add up');
  assert.equal(rows.find((r) => r.project_id === 'p2')!.count, 1, 'other plannings move over');
  assert.equal((db.prepare("SELECT SUM(count) AS n FROM assignments WHERE assignment_type='project'").get() as { n: number }).n, total, 'total Monteur count is unchanged');
  assert.equal(rows.filter((r) => r.day === '2026-11-04').length, 1, 'the same absence is kept once');
  assert.equal((db.prepare("SELECT archived_at FROM resources WHERE id='b'").get() as { archived_at: string }).archived_at, 'now');
  assert.equal((db.prepare("SELECT archived_at FROM resources WHERE id='a'").get() as { archived_at: string | null }).archived_at, null);
});
