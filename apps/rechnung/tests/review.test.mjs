import test from 'node:test';
import assert from 'node:assert/strict';
import {addWorkdays,overdueReviews,reviewRules,reviewTexts,fillTemplate} from '../src/calc/review.mjs';

test('working days skip weekends and Rheinland-Pfalz holidays', () => {
  assert.equal(addWorkdays('2026-12-11', 1), '2026-12-14');
  assert.equal(addWorkdays('2026-12-11', 10), '2026-12-28');
  assert.equal(addWorkdays('2026-12-23', 3), '2026-12-29');
  assert.equal(addWorkdays('2026-04-30', 1), '2026-05-04');
});

test('only a sent Aufmaß without reply, past its period and not yet reminded is overdue', () => {
  const base = {status: 'sent', reviewDue: '2026-12-01', replies: [], project: {name: 'A'}, id: '1', sentAt: '2026-11-17T08:00:00Z', to: ['a@b.de']};
  assert.equal(overdueReviews([base], '2026-12-02').length, 1);
  assert.equal(overdueReviews([base], '2026-12-01').length, 0);
  assert.equal(overdueReviews([{...base, replies: [{}]}], '2026-12-02').length, 0);
  assert.equal(overdueReviews([{...base, reviewReminder: {}}], '2026-12-02').length, 0);
  assert.equal(overdueReviews([{...base, reviewDue: undefined}], '2026-12-02').length, 0);
  assert.equal(overdueReviews([{...base, status: 'approved'}], '2026-12-02').length, 0);
});

test('rules and texts fall back to defaults, placeholders stay until filled', () => {
  assert.deepEqual(reviewRules({days: 0, extraDays: 'x'}), {days: 10, extraDays: 5, auto: false});
  assert.equal(reviewRules({days: 7, auto: true}).auto, true);
  assert.match(reviewTexts({send: ' '}).send, /\{frist\}/);
  assert.equal(fillTemplate('bis {frist} {x}', {frist: '01.01.'}), 'bis 01.01. {x}');
});
