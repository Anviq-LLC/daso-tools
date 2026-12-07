import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mergeProjectStatements, projectMergeCountsSql, projectMergePreview } from '../lib/merge-projects';
import { unmatchedContractors } from '../lib/nu-firms';

function setup() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE resources (id TEXT PRIMARY KEY, name TEXT, kind TEXT, archived_at TEXT);
    CREATE TABLE projects (id TEXT PRIMARY KEY, name TEXT, address TEXT NOT NULL DEFAULT '', customer_id TEXT, foreman_id TEXT, project_email TEXT, measurement_email TEXT, invoice_email TEXT, order_number TEXT, project_number TEXT, hourly_rate TEXT, notes TEXT, archived_at TEXT);
    CREATE TABLE assignments (id TEXT PRIMARY KEY, resource_id TEXT, project_id TEXT, day TEXT, assignment_type TEXT DEFAULT 'project', employee_day TEXT, count INTEGER DEFAULT 1);
    CREATE UNIQUE INDEX u ON assignments(resource_id, project_id, day);
    CREATE UNIQUE INDEX e ON assignments(resource_id, employee_day);
    CREATE TABLE documents (id TEXT PRIMARY KEY, project_id TEXT);
    CREATE TABLE punches (id TEXT PRIMARY KEY, resource_id TEXT, project_id TEXT);
    INSERT INTO resources VALUES ('c1','Firma','contractor',NULL),('c2','Andere','contractor',NULL),('m1','Max','employee',NULL);
    INSERT INTO projects VALUES ('a','Haus 1','', NULL, NULL, NULL, NULL, NULL, '4711', NULL, NULL, 'Ziel',NULL),('b','Haus 1 (doppelt)','Hauptstr. 1','k1','m1','x@y.de',NULL,NULL,'9999',NULL,NULL,'Quelle',NULL);
    INSERT INTO assignments VALUES ('1','c1','a','2026-11-02','project',NULL,2),('2','c1','b','2026-11-02','project',NULL,3),('3','c1','b','2026-11-03','project',NULL,1),('4','c2','b','2026-11-02','project',NULL,4),('5','m1','b','2026-11-04','project','2026-11-04',1);
    INSERT INTO documents VALUES ('d1','b'),('d2','a'); INSERT INTO punches VALUES ('p1','m1','b'),('p2','m1',NULL);`);
  return db;
}
const run = (db: DatabaseSync) => { db.exec('BEGIN'); for (const s of mergeProjectStatements('b', 'a', 'now')) db.prepare(s.sql).run(...(s.args as string[])); db.exec('COMMIT'); };

test('plannings move to the target, contractor counts of the same day add up, nothing is lost', () => {
  const db = setup();
  const total = (db.prepare('SELECT SUM(count) AS n FROM assignments').get() as { n: number }).n;
  run(db);
  const rows = db.prepare('SELECT resource_id, project_id, day, count FROM assignments').all() as { resource_id: string; project_id: string; day: string; count: number }[];
  assert.ok(rows.every((r) => r.project_id === 'a'), 'everything now belongs to the target');
  assert.equal(rows.find((r) => r.resource_id === 'c1' && r.day === '2026-11-02')!.count, 5);
  assert.equal(rows.length, 4);
  assert.equal((db.prepare('SELECT SUM(count) AS n FROM assignments').get() as { n: number }).n, total);
});

test('documents and punches follow, the source is archived and the target fills empty master data', () => {
  const db = setup();
  run(db);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM documents WHERE project_id='a'").get() as { n: number }).n, 2);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM punches WHERE project_id='a'").get() as { n: number }).n, 1);
  assert.equal((db.prepare("SELECT archived_at AS v FROM projects WHERE id='b'").get() as { v: string }).v, 'now');
  const t = db.prepare("SELECT * FROM projects WHERE id='a'").get() as Record<string, string | null>;
  assert.equal(t.address, 'Hauptstr. 1');
  assert.equal(t.foreman_id, 'm1');
  assert.equal(t.project_email, 'x@y.de');
  assert.equal(t.order_number, '4711', 'own value is kept');
  assert.equal(t.archived_at, null);
  assert.equal(t.notes, 'Ziel\nAus „Haus 1 (doppelt)“: Quelle');
});

test('an employee row on both projects the same day is dropped instead of failing', () => {
  const db = setup();
  db.exec("DELETE FROM assignments WHERE id='5'; INSERT INTO assignments VALUES ('6','m1','a','2026-11-05','project',NULL,1),('7','m1','b','2026-11-05','project',NULL,1)");
  run(db);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM assignments WHERE resource_id='m1'").get() as { n: number }).n, 1);
});

test('preview counts match what the merge does', () => {
  const db = setup();
  const c = projectMergeCountsSql('b', 'a');
  const counts = db.prepare(c.sql).get(...(c.args as string[])) as Record<string, number>;
  assert.deepEqual({ ...counts }, { moved: 3, summed: 1, dropped: 0, documents: 1, punches: 1 });
  const from = db.prepare("SELECT * FROM projects WHERE id='b'").get() as Record<string, unknown>, into = db.prepare("SELECT * FROM projects WHERE id='a'").get() as Record<string, unknown>;
  assert.deepEqual(projectMergePreview(counts, from, into).fields, ['Adresse', 'Kunde', 'Obermonteur', 'Projekt-E-Mail']);
});

test('contractors matching no active firm are flagged', () => {
  const firms = [{ name: 'Rafal', aliases: ['Rafal GmbH'] }];
  assert.deepEqual(unmatchedContractors([{ id: '1', name: 'rafal gmbh' }, { id: '2', name: 'Unbekannt' }], firms), ['2']);
});
