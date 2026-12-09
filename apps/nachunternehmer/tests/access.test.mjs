import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { officeAccess } from '../src/worker.js';

function d1(sql) {
  const db = new DatabaseSync(':memory:');
  db.exec(sql);
  const stmt = (q, args = []) => ({ bind: (...a) => stmt(q, a), first: async () => db.prepare(q).get(...args) ?? null });
  return { prepare: (q) => stmt(q) };
}
const env = {
  PLAN: d1(`CREATE TABLE users (email TEXT, access_role TEXT);
    INSERT INTO users VALUES ('sandra@x.de','planer'),('konto@x.de','buchhaltung'),('ober@x.de','obermonteur');`),
  MA_DB: d1(`CREATE TABLE employees (email TEXT, role TEXT, archived_at TEXT);
    INSERT INTO employees VALUES ('chef@x.de','Geschäftsführung',NULL),('alt@x.de','Buchhaltung','2026-01-01'),('buero@x.de','Büro',NULL);`),
};

test('Planer, Buchhaltung and Geschäftsführung get full access', async () => {
  for (const email of ['sandra@x.de', 'konto@x.de', 'chef@x.de']) assert.equal(await officeAccess(env, email), true, email);
});

test('Obermonteure, Büro, archived staff and strangers do not', async () => {
  for (const email of ['ober@x.de', 'buero@x.de', 'alt@x.de', 'fremd@x.de']) assert.equal(await officeAccess(env, email), false, email);
});
