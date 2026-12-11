import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { runChecks } from '../src/checks.js';
import { applyFix, findAction } from '../src/fix.js';
import { as, accessBindings } from './access.mjs';

// Fake D1: records every statement and answers from a table map.
function fakeDb(tables = {}, log = []) {
  return {
    prepare(sql) {
      log.push(sql);
      const rows = () => { const t = Object.keys(tables).find((k) => new RegExp(`FROM ${k}\\b`).test(sql)); return t ? tables[t] : []; };
      let args = [];
      const pick = () => (sql.includes('app_access') ? (tables.app_access || []).filter((r) => r.email === args[0]) : rows());
      return { bind(...a) { args = a; return this; }, all: async () => ({ results: pick() }), first: async () => pick()[0] ?? null };
    },
  };
}
const make = (over = {}) => {
  const log = [];
  const env = {
    ...accessBindings,
    LINK_AUFMASS: 'https://aufmass.example.com/',
    MA: fakeDb({ employees: [], app_access: [{ email: 'admin@x.de' }] }, log),
    NU: fakeDb({ nu_firms: [], nu_workers: [] }, log),
    PLAN: fakeDb({ resources: [], projects: [], users: [] }, log),
    AUFMASS: fakeDb({ records: [{ id: 'a1', kind: 'project', data: JSON.stringify({ name: 'Ohne Plan' }) }] }, log),
    DASH: fakeDb({ ingest_warning: [] }, log),
    ASSETS: { fetch: async () => new Response('asset') },
    ...over,
  };
  return { env, log };
};

test('ohne Login 401, fremde E-Mail 403', async () => {
  const { env } = make();
  assert.equal((await worker.fetch(new Request('https://x/api/findings'), env)).status, 401);
  const res = await worker.fetch(new Request('https://x/api/findings', { headers: await as('fremd@x.de') }), env);
  assert.equal(res.status, 403);
});

test('Person mit Zugang sieht Befunde mit Link, nur SELECT wird ausgefuehrt', async () => {
  const { env, log } = make();
  const res = await worker.fetch(new Request('https://x/api/findings', { headers: await as('admin@x.de') }), env);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.findings[0].category, 'Aufmaß-Projekt ohne Einteilung');
  assert.equal(body.findings[0].link.url, 'https://aufmass.example.com');
  assert.equal(body.findings[0].records[0].link.url, 'https://aufmass.example.com/?projekt=a1');
  assert.equal(body.summary.total, 1);
  assert.ok(log.length >= 8 && log.every((q) => /^\s*SELECT\b/i.test(q)), log.join('\n'));
});

test('Planer ohne Eintrag in den Zugängen hat keinen Zugang', async () => {
  const { env } = make({ PLAN: fakeDb({ users: [{ ok: 1 }], resources: [], projects: [] }) });
  const res = await worker.fetch(new Request('https://x/api/findings', { headers: await as('planer@x.de') }), env);
  assert.equal(res.status, 403);
});

test('schreibende Methoden werden abgelehnt', async () => {
  const { env } = make();
  const res = await worker.fetch(new Request('https://x/api/findings', { method: 'POST', headers: await as('admin@x.de') }), env);
  assert.equal(res.status, 405);
});

test('defekte Datenbank erzeugt Befund statt Absturz', async () => {
  const bad = { prepare() { throw new Error('D1 down'); } };
  const { env } = make({ NU: bad });
  const body = await (await worker.fetch(new Request('https://x/api/findings', { headers: await as('admin@x.de') }), env)).json();
  assert.ok(body.findings.some((f) => f.category === 'Quelle' && f.records[0].name === 'D1 down'));
});

const post = async (env, body, extra = {}) => worker.fetch(new Request('https://x/api/fix', { method: 'POST', headers: { ...(await as('admin@x.de')), ...extra }, body: JSON.stringify(body) }), env);

test('Korrektur geht mit der Anmeldung der Person an das zustaendige Tool', async () => {
  const calls = [];
  const { env, log } = make({ AUFMASS_APP: { fetch: async (r) => { calls.push({ url: r.url, headers: r.headers, body: await r.json() }); return Response.json({ ok: true }); } } });
  const res = await post(env, { op: 'aufArchive', id: 'a1' }, { origin: 'https://x' });
  assert.equal(res.status, 200);
  assert.equal(calls[0].url, 'https://aufmass.example.com/api/data');
  assert.deepEqual(calls[0].body, { action: 'archiveProject', projectId: 'a1', archived: true });
  assert.equal(calls[0].headers.get('cf-access-authenticated-user-email'), 'admin@x.de');
  assert.ok(calls[0].headers.get('cf-access-jwt-assertion'));
  assert.equal(calls[0].headers.get('origin'), null);
  assert.ok(log.every((q) => /^\s*SELECT\b/i.test(q)));
});

test('Ablehnung des Tools wird weitergegeben, fremde Seiten und fremde ids abgewiesen', async () => {
  let called = 0;
  const { env } = make({ AUFMASS_APP: { fetch: async () => { called++; return Response.json({ error: 'Nur Planer.' }, { status: 400 }); } } });
  const denied = await post(env, { op: 'aufArchive', id: 'a1' });
  assert.equal((await denied.json()).error, 'Nur Planer.');
  assert.equal((await post(env, { op: 'aufArchive', id: 'a1' }, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await post(env, { op: 'aufArchive', id: 'zzz' })).status, 409);
  assert.equal(called, 1);
});

test('Verknuepfen: leeres Aufmass wird ersetzt, eines mit Daten bleibt unangetastet', async () => {
  const data = {
    errors: {},
    plan: { resources: [], users: [], projects: [{ id: 'p1', name: 'Haus A' }, { id: 'p2', name: 'Haus B' }, { id: 'p3', name: 'Haus C' }] },
    aufmass: { removed: [], projects: [
      { id: 'alt', name: 'Haus A alt', number: '7', planId: '', archived_at: '' },
      { id: 'leer', name: 'Haus A', number: '8', planId: 'p1', archived_at: '' },
      { id: 'weg', name: 'Haus B', number: '9', planId: '', archived_at: '2026-01-01' },
      { id: 'voll', name: 'Haus C', number: '10', planId: 'p3', archived_at: '', content: { report: 2 } },
    ] },
  };
  const bodies = [];
  const env = { AUFMASS_APP: { fetch: async (r) => { bodies.push(await r.json()); return Response.json({ ok: true }); } } };
  const run = async (op, id, value) => {
    assert.ok(findAction(runChecks(data), op, id, value), op);
    bodies.length = 0;
    await applyFix(env, new Request('https://x'), 'a@x.de', data, { op, id, value });
    return bodies.map((b) => `${b.action} ${b.projectId}`);
  };
  assert.deepEqual(await run('aufLink', 'alt', 'p1'), ['unlinkProject leer', 'archiveProject leer', 'linkProject alt']);
  assert.deepEqual(await run('aufLink', 'alt', 'p2'), ['linkProject alt']);
  assert.deepEqual(await run('aufAttach', 'p2', 'weg'), ['archiveProject weg', 'linkProject weg']);
  assert.equal(findAction(runChecks(data), 'aufLink', 'alt', 'p3'), null);
});
