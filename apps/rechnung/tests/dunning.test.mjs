import test from 'node:test';
import assert from 'node:assert/strict';
import { dunningStatus, dunningRules } from '../src/calc/dunning.mjs';

const status = (today, extra = {}) => dunningStatus({ date: '2026-11-01', open: 10000, today, ...extra });

// 01.11. plus 14 days is a Sunday, so the due date moves to 16.11.
test('stages follow the due date', () => {
  assert.equal(status('2026-11-10').stage, 'ok');
  assert.equal(status('2026-11-17').stage, 'overdue');
  assert.equal(status('2026-11-23').stage, 'reminder');
  assert.equal(status('2026-12-07').stage, 'first');
  assert.equal(status('2026-12-21').stage, 'second');
  assert.equal(status('2026-12-21').daysOverdue, 35);
});

test('a paid invoice is never due, and a sent stage is not offered twice', () => {
  assert.equal(status('2026-12-20', { open: 0 }).stage, 'ok');
  assert.equal(status('2026-12-07', { sent: [{ stage: 'reminder' }] }).next, 'first');
  assert.equal(status('2026-12-07', { sent: [{ stage: 'first' }] }).next, null);
  assert.equal(status('2026-11-17').next, null);
});

test('rules fall back to defaults for bad input', () => {
  assert.deepEqual(dunningRules({ dueDays: 30, firstAfter: -4, secondAfter: 'x' }), { dueDays: 30, reminderAfter: 7, firstAfter: 21, secondAfter: 35, auto: { reminder: false, first: false, second: false } });
});

import { buildOpenItems } from '../src/calc/open-items.mjs';
import { DUNNING_DEFAULTS, DUNNING_TEXTS, dunningFresh, fillText, letterDeadline } from '../src/calc/dunning.mjs';

test('open items group billed invoices and list Aufmasse not yet invoiced', () => {
  const lines = [{ value: 100000 }];
  const base = { fromWeek: '2026-W44', toWeek: '2026-W44', lines, project: { name: 'P' }, projectId: 'p1' };
  const { items, pending } = buildOpenItems([
    { ...base, id: 'a', status: 'billed', invoice: { reference: 'R1', date: '2026-11-01', at: '2026-11-01T00:00:00Z', entries: [] } },
    { ...base, id: 'b', status: 'billed', invoice: { reference: 'R2', date: '2026-11-01', at: '2026-11-01T00:00:00Z', entries: [{ type: 'payment', amount: 100000 }] } },
    { ...base, id: 'c', status: 'approved' },
  ], new Map([['p1', { customer: 'Kunde', invoiceTo: 'a@x.de' }]]), DUNNING_DEFAULTS, '2026-12-21');
  assert.deepEqual(items.map((i) => [i.id, i.customer, i.open, i.stage, i.next]), [['a', 'Kunde', 100000, 'second', 'second']]);
  assert.deepEqual(pending.map((i) => i.id), ['c']);
});

test('a letter deadline never ends on a weekend or holiday', () => {
  assert.equal(letterDeadline('2026-12-18'), '2026-12-28');
  assert.match(fillText(DUNNING_TEXTS.first, { frist: '28.12.2026' }), /bis zum 28\.12\.2026/);
});

test('automatic sending only covers stages that began in the last 5 days', () => {
  const rules = dunningRules({ auto: { reminder: true, second: 'x' } });
  assert.deepEqual(rules.auto, { reminder: true, first: false, second: false });
  assert.equal(dunningFresh({ next: 'reminder', daysOverdue: 7 }, rules), true);
  assert.equal(dunningFresh({ next: 'reminder', daysOverdue: 12 }, rules), true);
  assert.equal(dunningFresh({ next: 'reminder', daysOverdue: 13 }, rules), false);
  assert.equal(dunningFresh({ next: 'second', daysOverdue: 90 }, rules), false);
  assert.equal(dunningFresh({ next: null, daysOverdue: 3 }, rules), false);
});
