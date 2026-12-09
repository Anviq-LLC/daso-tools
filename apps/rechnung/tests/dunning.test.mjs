import test from 'node:test';
import assert from 'node:assert/strict';
import { dunningStatus, dunningRules } from '../src/calc/dunning.mjs';

const status = (today, extra = {}) => dunningStatus({ date: '2026-11-01', open: 10000, today, ...extra });

test('stages follow the due date', () => {
  assert.equal(status('2026-11-10').stage, 'ok');
  assert.equal(status('2026-11-17').stage, 'overdue');
  assert.equal(status('2026-11-22').stage, 'reminder');
  assert.equal(status('2026-12-06').stage, 'first');
  assert.equal(status('2026-12-20').stage, 'second');
  assert.equal(status('2026-12-20').daysOverdue, 35);
});

test('a paid invoice is never due, and a sent stage is not offered twice', () => {
  assert.equal(status('2026-12-20', { open: 0 }).stage, 'ok');
  assert.equal(status('2026-12-06', { sent: [{ stage: 'reminder' }] }).next, 'first');
  assert.equal(status('2026-12-06', { sent: [{ stage: 'first' }] }).next, null);
  assert.equal(status('2026-11-17').next, null);
});

test('rules fall back to defaults for bad input', () => {
  assert.deepEqual(dunningRules({ dueDays: 30, firstAfter: -4, secondAfter: 'x' }), { dueDays: 30, reminderAfter: 7, firstAfter: 21, secondAfter: 35 });
});

import { buildOpenItems } from '../src/calc/open-items.mjs';
import { DUNNING_DEFAULTS } from '../src/calc/dunning.mjs';

test('open items group billed invoices and list Aufmasse not yet invoiced', () => {
  const lines = [{ value: 100000 }];
  const base = { fromWeek: '2026-W44', toWeek: '2026-W44', lines, project: { name: 'P' }, projectId: 'p1' };
  const { items, pending } = buildOpenItems([
    { ...base, id: 'a', status: 'billed', invoice: { reference: 'R1', date: '2026-11-01', at: '2026-11-01T00:00:00Z', entries: [] } },
    { ...base, id: 'b', status: 'billed', invoice: { reference: 'R2', date: '2026-11-01', at: '2026-11-01T00:00:00Z', entries: [{ type: 'payment', amount: 100000 }] } },
    { ...base, id: 'c', status: 'approved' },
  ], new Map([['p1', { customer: 'Kunde', invoiceTo: 'a@x.de' }]]), DUNNING_DEFAULTS, '2026-12-20');
  assert.deepEqual(items.map((i) => [i.id, i.customer, i.open, i.stage, i.next]), [['a', 'Kunde', 100000, 'second', 'second']]);
  assert.deepEqual(pending.map((i) => i.id), ['c']);
});
