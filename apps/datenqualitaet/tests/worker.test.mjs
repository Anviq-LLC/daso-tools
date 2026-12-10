import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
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
    AUFMASS: fakeDb({ records: [{ id: 'a1', data: JSON.stringify({ name: 'Ohne Plan' }) }] }, log),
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
  assert.ok(body.findings.some((f) => f.category === 'Quelle' && f.records[0] === 'D1 down'));
});
