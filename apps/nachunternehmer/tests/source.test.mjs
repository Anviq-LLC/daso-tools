import test from 'node:test';
import assert from 'node:assert/strict';
import { buildExport, loadExport } from '../src/source.js';
import { normalizeSource } from '../dist/aufmass.mjs';

const project = { id: 'p1', planId: 'plan-p1', number: '100', name: 'Halle', factor: 0.9, employees: [] };
const line = (q, price = 10_000) => ({ id: 'l' + q, positionId: 'x', number: '1', description: 'x', unit: 'm', price, employeePrice: price * 0.9, quantity: q, remark: '' });
const rec = (kind, o) => ({ id: o.id, kind, data: JSON.stringify(o) });
const work = { code: 'T1', company: 'Uniq', hourlyRate: 4_000, workers: [{ name: 'a', hours: 8, dailyHours: { '2026-11-09': 8 } }, { name: 'b', hours: 8, dailyHours: { '2026-11-09': 8 } }] };
const report = (state) => rec('report', { id: 'r1', projectId: 'p1', team: 'T1', area: '', note: '', createdAt: '', updatedAt: '', date: '2026-11-09', endDate: '2026-11-09', state, lines: [line(3)], teamWork: work, employeeMembers: [] });

test('team day rows match the sub-teams shape and feed the NU source format', () => {
  const out = buildExport([rec('project', project), report('ready')], ['Uniq'], '2026-12-01T10:00:00Z');
  assert.deepEqual(out.months, ['2026-11']);
  const [row] = out.rows;
  assert.equal(row.firm, 'Uniq');
  assert.equal(row.team, 'T1');
  assert.equal(row.projectId, 'plan-p1');
  assert.equal(row.minutes, 960);
  assert.equal(row.persons, 2);
  assert.equal(row.revenueCents, 30_000);
  assert.equal(row.aufmassValueCents, 27_000, 'Aufmaßwert drives NU-Umsatz and Gewinn');
  assert.equal(row.costCents, 64_000);
  assert.equal(normalizeSource(out.rows, { detailed: true }).length, 1);
});

test('drafts are not binding and stay out of the export rows', () => {
  const out = buildExport([rec('project', project), report('draft')], ['Uniq'], 'now');
  assert.equal(out.rows.length, 0);
});

test('result is cached for five minutes in the state table', async () => {
  const store = new Map(), queries = [];
  const env = {
    DB: { prepare: (sql) => ({ bind: (...a) => ({ first: async () => store.get('source') || null, run: async () => { store.set('source', { data: a[0], updated_at: a[2] }); } }), first: async () => store.get('source') || null }) },
    AUFMASS: { prepare: (sql) => ({ bind: () => ({ all: async () => { queries.push(sql); return { results: [rec('project', project), report('ready')] }; } }) }) },
    PLAN: { prepare: () => ({ all: async () => ({ results: [{ name: 'Uniq' }] }) }) },
  };
  const t0 = Date.parse('2026-12-01T10:00:00Z');
  const a = await loadExport(env, t0);
  const b = await loadExport(env, t0 + 60_000);
  assert.deepEqual(a, b);
  assert.equal(queries.length, 1);
  await loadExport(env, t0 + 400_000);
  assert.equal(queries.length, 2);
  assert.match(queries[0], /SELECT/);
  assert.doesNotMatch(queries[0], /INSERT|UPDATE|DELETE/i);
});

test('linked Mehraufwand adds revenue but no second set of worked hours', () => {
  const child = rec('report', { ...JSON.parse(report('ready').data), id: 'r2', parentReportId: 'r1', kind: 'extra' });
  const [row] = buildExport([rec('project', project), report('ready'), child], ['Uniq'], '2026-12-01T10:00:00Z').rows;
  assert.equal(row.minutes, 960);
  assert.equal(row.revenueCents, 60_000);
  assert.equal(row.persons, 2);
  assert.equal(row.costCents, 64_000, 'cost is left as recorded');
  const [alone] = buildExport([rec('project', project), rec('report', { ...JSON.parse(child.data), parentReportId: 'gone' })], ['Uniq'], 'now').rows;
  assert.equal(alone.minutes, 960, 'without its Aufmaß the hours still count');
});
