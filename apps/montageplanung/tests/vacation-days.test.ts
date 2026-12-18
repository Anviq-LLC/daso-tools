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

test('timesheet: vacation on weekends and holidays is no vacation, 24./31.12. give 4 h', async () => {
  const { dayInfo } = await import('../lib/hours');
  const days = ['2026-12-21', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27', '2026-12-31'];
  const slots = days.map(day => ({ resource_id: 'r', project_id: null, day, assignment_type: 'vacation' }));
  const info = (day: string, half?: string[]) => dayInfo(slots, [], 'r', day, half);
  assert.equal(info('2026-12-21').workHours, '8.00');
  assert.equal(info('2026-12-24').workHours, '4.00');
  assert.equal(info('2026-12-31').workHours, '4.00');
  assert.equal(info('2026-12-25').workHours, '8.00');
  assert.equal(info('2026-12-25').holiday, '1. Weihnachtstag');
  assert.equal(info('2026-12-25').type, '');
  assert.equal(info('2026-12-26').workHours, '');
  assert.equal(info('2026-12-27').type, '');
  assert.equal(info('2026-12-24', []).workHours, '8.00');
});

test('licence is required from 2027 for Monteure and Obermonteure only', async () => {
  const { licenseDue, mustHaveLicense } = await import('../lib/license');
  assert.equal(licenseDue(new Date('2026-12-31T12:00:00Z')), false);
  assert.equal(licenseDue(new Date('2026-12-31T23:30:00Z')), true);
  assert.equal(mustHaveLicense('monteur', 'r'), true);
  assert.equal(mustHaveLicense('obermonteur', 'r'), true);
  assert.equal(mustHaveLicense('planer', 'r'), false);
  assert.equal(mustHaveLicense('buchhaltung', 'r'), false);
  assert.equal(mustHaveLicense('monteur', null), false);
});
