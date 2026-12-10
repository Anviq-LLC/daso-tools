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
  MA_DB: d1(`CREATE TABLE app_access (email TEXT, app TEXT, role TEXT);
    INSERT INTO app_access VALUES ('sandra@x.de','nachunternehmer','voll'),('ober@x.de','nachunternehmer','bewertung'),('sandra@x.de','portal','');`),
};

test('only the voll grant gives full access', async () => {
  for (const email of ['sandra@x.de']) assert.equal(await officeAccess(env, email), true, email);
});

test('bewertung grants, other apps and strangers do not', async () => {
  for (const email of ['ober@x.de', 'fremd@x.de']) assert.equal(await officeAccess(env, email), false, email);
});
