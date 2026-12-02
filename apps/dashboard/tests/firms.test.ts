import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { memoryD1 } from './d1.ts';
import worker from '../src/worker/index.ts';
import { monthReport } from '../src/worker/data.ts';
import { resolveFirm } from '../src/calc/extract.ts';
import type { Env, Identity } from '../src/worker/auth.ts';

const OLD = 'Marcin - Lukasz', NEW = 'Marcin - Lukasz Deutsche Firma';
const gf: Identity = { email: 'gf@test', role: 'gf', sensitive: true };

function setup(withNu = true) {
  const DB = memoryD1(['0001_init', '0005_dim_project', '0007_fact_sub_basis', '0009_project_order'].map((n) => readFileSync(new URL(`../migrations/${n}.sql`, import.meta.url), 'utf8')).join(';\n'));
  // the planning tool already carries the new name, the saved snapshots still the old one
  const PLAN = memoryD1(`CREATE TABLE resources (id TEXT, name TEXT, role TEXT, kind TEXT, archived_at TEXT); INSERT INTO resources VALUES ('c1', '${NEW}', '', 'contractor', NULL);`);
  const NU_DB = memoryD1(`CREATE TABLE nu_firms (id TEXT PRIMARY KEY, name TEXT NOT NULL, aliases TEXT NOT NULL DEFAULT '[]', archived INTEGER NOT NULL DEFAULT 0);
    INSERT INTO nu_firms VALUES ('f1', '${NEW}', '["${OLD}"]', 0), ('f2', 'Alt GmbH', '[]', 1);`);
  const env = { DB, PLAN, AUFMASS: memoryD1(), ...(withNu ? { NU_DB } : {}), DASO_DEV_IDENTITY: '1' } as unknown as Env;
  const fact = (month: string, day: string, firm: string, report: string, cents: number) =>
    DB.raw.prepare('INSERT INTO fact_sub VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(month, day, 'p1', 'Halle', firm, 'T1', report, cents, 10_000, 2, 480, 1, 0, 'performance');
  return { env, DB, fact };
}

test('resolveFirm uses Nachunternehmer names and aliases, keeping the planning spelling', () => {
  const nu = [{ name: NEW, aliases: [OLD] }];
  assert.equal(resolveFirm(OLD, [], {}, nu), NEW);
  assert.equal(resolveFirm('  marcin  -  LUKASZ ', [NEW], {}, nu), NEW);
  assert.equal(resolveFirm('Unbekannt', [NEW], {}, nu), null);
});

test('a firm rename needs no alias and no refresh: old snapshots resolve at read time, in every month', async () => {
  const { env, fact } = setup();
  fact('2026-02', '2026-02-10', OLD, 'r1', 100_000);
  fact('2026-03', '2026-03-10', OLD, 'r2', 50_000);
  fact('2026-03', '2026-03-11', NEW, 'r3', 25_000);
  const r = await monthReport(env, gf, '2026-03');
  assert.deepEqual(r.subs.map((s) => [s.firm, s.revenue]), [[NEW, 75_000]]);
  assert.deepEqual(r.notes, []);
  assert.deepEqual((await monthReport(env, gf, '2026-02')).subs.map((s) => [s.firm, s.revenue]), [[NEW, 100_000]]);
});

test('without the rename resolving, the unknown firm is listed once for all months, also from other months', async () => {
  const { env, fact } = setup(false);
  fact('2026-02', '2026-02-10', OLD, 'r1', 100_000);
  fact('2026-03', '2026-03-10', OLD, 'r2', 50_000);
  fact('2026-03', '2026-03-11', NEW, 'r3', 25_000);
  env.DB.prepare('INSERT INTO ingest_warning VALUES (?,?)').bind('2026-01', 'Max Muster ist im Aufmaßtool nicht mit der Montageplanung verknüpft.').run();
  const r = await monthReport(env, gf, '2026-03');
  assert.deepEqual(r.notes.map((n) => [n.kind, n.months]), [['firm', ['2026-02', '2026-03']], ['unlinked', ['2026-01']]]);
  assert.match(r.notes[0].text, /Marcin - Lukasz"/);
  assert.deepEqual(r.ingestWarnings, []);
});

test('aliases can be added and deleted, and both apply at once', async () => {
  const { env, fact } = setup(false);
  fact('2026-03', '2026-03-10', OLD, 'r1', 50_000);
  const call = async (path: string, method = 'GET', json?: unknown) => {
    const res = await worker.fetch(new Request('https://x' + path, { method, headers: json ? { 'content-type': 'application/json' } : {}, body: json ? JSON.stringify(json) : undefined }), env as never);
    return { status: res.status, body: (await res.json()) as any };
  };
  assert.equal((await monthReport(env, gf, '2026-03')).notes.length, 1);
  assert.equal((await call('/api/aliases', 'POST', { alias: OLD, canonical: NEW })).status, 200);
  assert.equal((await monthReport(env, gf, '2026-03')).notes.length, 0);
  assert.equal((await call('/api/aliases', 'POST', { alias: 'X', canonical: 'Gibt es nicht' })).status, 400);
  assert.equal((await call(`/api/aliases?alias=${encodeURIComponent(OLD.toUpperCase())}`, 'DELETE')).status, 200);
  assert.deepEqual((await call('/api/aliases')).body, []);
  assert.equal((await monthReport(env, gf, '2026-03')).notes.length, 1);
});
