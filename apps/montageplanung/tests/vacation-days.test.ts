import test from 'node:test';
import assert from 'node:assert/strict';
import { vacationDays } from '../lib/workdays';

test('vacation over Christmas week counts 24 and 31 December as half days', () => {
  assert.equal(vacationDays('2026-12-21', '2026-12-25'), 3.5);
  assert.equal(vacationDays('2026-12-28', '2027-01-01'), 3.5);
  assert.equal(vacationDays('2026-12-07', '2026-12-11'), 5);
});

test('half days follow the configured list', () => {
  assert.equal(vacationDays('2026-12-21', '2026-12-25', []), 4);
  assert.equal(vacationDays('2026-12-21', '2026-12-25', ['12-23']), 3.5);
});

test('a public holiday costs no vacation and 24./31.12. cost half a day', () => {
  assert.equal(vacationDays('2026-12-24', '2026-12-31'), 4);
  assert.equal(vacationDays('2026-06-04', '2026-06-04'), 0);
});
