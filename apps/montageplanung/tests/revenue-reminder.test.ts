import test from 'node:test';
import assert from 'node:assert/strict';
import { missingRevenue } from '../lib/revenue-reminder';

const now = Date.parse('2026-12-09T12:00:00Z');
const planOf = new Map([['a1', 'p1']]);

test('reminds for worked days older than 24 hours without a finished Aufmaß', () => {
  const punches = [
    { project_id: 'p1', started: '2026-12-07T06:00:00Z', ended: '2026-12-07T15:00:00Z' },
    { project_id: 'p1', started: '2026-12-08T06:00:00Z', ended: '2026-12-08T15:00:00Z' },
    { project_id: 'p1', started: '2026-12-09T06:00:00Z', ended: '2026-12-09T09:00:00Z' },
    { project_id: null, started: '2026-12-07T05:00:00Z', ended: '2026-12-07T06:00:00Z' },
  ];
  const reports = [{ projectId: 'a1', date: '2026-12-08', endDate: '2026-12-08' }];
  assert.deepEqual(missingRevenue(punches, reports, planOf, now), [{ day: '2026-12-07', project_id: 'p1' }]);
});

test('ignores days older than two weeks', () => {
  const punches = [{ project_id: 'p1', started: '2026-11-01T06:00:00Z', ended: '2026-11-01T15:00:00Z' }];
  assert.deepEqual(missingRevenue(punches, [], planOf, now), []);
});

test('the waiting time is configurable', () => {
  const punches = [{ project_id: 'p1', started: '2026-12-07T06:00:00Z', ended: '2026-12-07T15:00:00Z' }];
  assert.equal(missingRevenue(punches, [], planOf, now, 14, 24).length, 1);
  assert.equal(missingRevenue(punches, [], planOf, now, 14, 48).length, 0);
});
