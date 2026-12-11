import test from 'node:test';
import assert from 'node:assert/strict';
import { applyFlow, payerName } from '../src/flow.js';
import { weekStatus, replacesPaidInvoice, joinGroups, mergedEntry } from '../dist/week-flow.mjs';
import { mergeCompanies } from '../dist/admin.mjs';

const key = 'aufmass-v4|2026-W49|3635 Aachen Exyte|firma';
const at = new Date('2026-12-09T10:00:00Z');

test('only a payer can mark a transfer, anyone can record a sheet', () => {
  assert.equal(applyFlow({}, { kind: 'transfers', key, paid: true }, '', at), null);
  assert.deepEqual(applyFlow({}, { kind: 'transfers', key, paid: true }, 'David Sommerhoff', at).transfers[key], { at: '2026-12-09', by: 'David Sommerhoff' });
  assert.ok(applyFlow({}, { kind: 'sheets', key }, '', at).sheets[key]);
  assert.equal(applyFlow({}, { kind: 'sheets', key: 'x' }, '', at), null);
});

test('undo removes the transfer and a sheet keeps its first time', () => {
  const paid = applyFlow({}, { kind: 'transfers', key, paid: true }, 'Sandra Harzbecker', at);
  assert.deepEqual(applyFlow(paid, { kind: 'transfers', key, paid: false }, 'Sandra Harzbecker', at).transfers, {});
  const first = applyFlow({}, { kind: 'sheets', key }, '', at);
  assert.equal(applyFlow(first, { kind: 'sheets', key }, '', new Date('2027-01-01')).sheets[key].at, at.toISOString());
});

test('who marked it paid: Mitarbeiter name, else the login', async () => {
  const db = (name) => ({ prepare: () => ({ bind: () => ({ first: async () => (name ? { name } : null) }) }) });
  assert.equal(await payerName({ MA_DB: db('Sandra Harzbecker') }, 'a@x.de'), 'Sandra Harzbecker');
  assert.equal(await payerName({}, 'a@x.de'), 'a@x.de');
});

test('status: paid beats invoiced beats sheet, steps are independent', () => {
  assert.equal(weekStatus({}), '');
  assert.equal(weekStatus({ sheet: {} }), 'sheet');
  assert.equal(weekStatus({ sheet: {}, review: { reviewed: true } }), 'invoiced');
  assert.equal(weekStatus({ transfer: {} }), 'paid');
  assert.equal(weekStatus({ review: { reviewed: true, paid: true } }), 'paid');
});

test('a different invoice cannot replace a paid one', () => {
  const old = { paid: true, sha256: 'a' };
  assert.equal(replacesPaidInvoice(old, 'b', undefined), true);
  assert.equal(replacesPaidInvoice(old, 'a', undefined), false);
  assert.equal(replacesPaidInvoice({ sha256: 'a' }, 'b', {}), true);
  assert.equal(replacesPaidInvoice({ sha256: 'a' }, 'b', undefined), false);
  assert.equal(replacesPaidInvoice(undefined, 'b', undefined), false);
});

import { PDFDocument } from '../dist/vendor/pdf-lib.min.mjs';
import { teamTable } from '../dist/sheet-teams.mjs';
import { timesheetPdf, rangeTimesheetPdf } from '../dist/timesheet-export.mjs';

const days = ['2026-12-01', '2026-12-02'];
const rows = [
  { day: '2026-12-01', team: 'T1', minutes: 1200, persons: 2, costCents: 5000 },
  { day: '2026-12-02', team: 'T1', minutes: 600, persons: 2, costCents: 2500 },
];

test('team table lists members with their share of the team hours', () => {
  const [t] = teamTable(rows, days, () => ['Anna Test', 'Bert Test']);
  assert.deepEqual(t.days, [1200, 600]);
  assert.equal(t.minutes, 1800);
  assert.deepEqual(t.members[0], { name: 'Anna Test', days: [600, 300], total: 900 });
});

test('PDF is landscape and carries team members', async () => {
  const sheet = { firm: 'NU', project: 'P', week: '2026-W49', period: '01.12.2026 - 07.12.2026', minutes: 1800, costCents: 7500, rows, days, membersOf: () => ['Anna Test'] };
  const doc = await PDFDocument.load(await timesheetPdf(sheet));
  const { width, height } = doc.getPage(0).getSize();
  assert.ok(width > height);
  assert.equal(doc.getPageCount(), 1);
});

test('merged firms share one card and keep their invoices and paid marks', () => {
  const g = (firm, cost) => ({ project: 'P', firm, rows: [{ id: firm }], minutes: 60, costCents: cost, revenueCents: null, printable: true });
  const [one, ...rest] = joinGroups([g('Aquavent', 100), g('Marcin', 200)], () => 'm', () => 'Marcin von Lukasz');
  assert.equal(rest.length, 0);
  assert.equal(joinGroups([g('Alter Name', 1)], () => 'm', () => 'Marcin von Lukasz')[0].firm, 'Marcin von Lukasz');
  assert.deepEqual([one.firm, one.costCents, one.rows.length], ['Marcin von Lukasz', 300, 2]);
  const s = mergeCompanies({ companies: [{ id: 'a', name: 'A' }, { id: 'm', name: 'M' }], invoiceReviews: { 'x|a': { key: 'x|a', companyId: 'a' } } }, 'a', 'm');
  assert.deepEqual([s.invoiceReviews['x|m'].companyId, s.invoiceReviews['x|m'].key], ['m', 'x|m']);
  assert.ok(mergedEntry({ 'x|a': { at: 'd' } }, 'x|m', s.companies));
});

test('a period PDF has one page per week and a total page', async () => {
  const sheet = (week) => ({ firm: 'NU', project: 'P', week, period: 'x', minutes: 1800, costCents: 7500, rows, days, membersOf: () => [] });
  const doc = await PDFDocument.load(await rangeTimesheetPdf([sheet('2026-W48'), sheet('2026-W49')], 15000));
  assert.equal(doc.getPageCount(), 3);
});
