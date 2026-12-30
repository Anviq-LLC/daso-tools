import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { reportBillings } from '../src/calc/billing.ts';
import { employeeCalendarRows } from '../src/calc/employee-calendar.ts';

const line = { number: '001', unit: 'm', price: 100, quantity: 1, value: 10_000, description: '' };
const invoice = (paid: boolean) => ({ reference: 'R1', at: '2026-11-10', amount: 10_000, entries: paid ? [{ type: 'payment', amount: 10_000 }] : [] });
const batch = (id: string, state: string, data = {}) => ({ id, state, data: JSON.stringify({ lines: [line], ...data }) });

test('each Aufmaß gets the state of its packet, merged ones that of the leading invoice', () => {
  const states = reportBillings([
    batch('draft', 'draft'),
    batch('open', 'billed', { invoice: invoice(false) }),
    batch('lead', 'billed', { invoice: invoice(true), includes: [] }),
    batch('member', 'billed', { mergedInto: 'lead', originalLines: [line] }),
    batch('clean', 'billed', { invoice: invoice(true) }),
  ], ['draft', 'open', 'lead', 'member', 'clean'].map((id) => ({ report_id: 'r-' + id, batch_id: id })), [{ report_id: 'marked', state: 'sent' }, { report_id: 'marked-billed', state: 'billed' }]);
  assert.deepEqual(Object.fromEntries(states), {
    'r-draft': 'written', 'r-open': 'invoiced', 'r-lead': 'corrected', 'r-member': 'corrected', 'r-clean': 'paid', marked: 'sent', 'marked-billed': 'invoiced',
  });
});

test('a day shows its least advanced Aufmaß and where its hours came from', () => {
  const revenue = (reportId: string, day: string) => ({ day, reportId, resourceId: 'e', name: 'E', code: '', projectId: 'p', label: 'P', customer: 100, employee: 90, binding: true, estimated: false });
  const punch = { day: '2026-11-02', resourceId: 'e', projectId: 'p', minutes: 480, travel: false, open: false };
  const [row] = employeeCalendarRows({
    resources: [{ id: 'e', name: 'E', code: '' }], from: '2026-11-01', to: '2026-11-30', assignments: [],
    revenue: [revenue('a', '2026-11-02'), revenue('b', '2026-11-02'), revenue('new', '2026-11-03')],
    hours: [punch, { ...punch, day: '2026-11-03' }],
    manual: [{ resource_id: 'e', day: '2026-11-03', data: { workHours: 6 } }],
    billing: new Map([['a', 'paid'], ['b', 'sent']]),
  });
  assert.deepEqual(row.days.map((d) => [d.billing, d.hoursSource]), [['sent', 'stamp'], ['written', 'manual']]);
});
