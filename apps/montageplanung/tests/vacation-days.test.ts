import test from 'node:test';
import assert from 'node:assert/strict';
import { vacationDays } from '../lib/workdays';

test('vacation over Christmas week counts 24 and 31 December as half days', () => {
  assert.equal(vacationDays('2026-12-21', '2026-12-25'), 4.5);
  assert.equal(vacationDays('2026-12-28', '2027-01-01'), 4.5);
  assert.equal(vacationDays('2026-12-07', '2026-12-11'), 5);
});

test('half days follow the configured list', () => {
  assert.equal(vacationDays('2026-12-21', '2026-12-25', []), 5);
  assert.equal(vacationDays('2026-12-21', '2026-12-25', ['12-23']), 4.5);
});
