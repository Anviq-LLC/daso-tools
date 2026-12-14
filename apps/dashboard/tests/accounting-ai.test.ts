import test from 'node:test';
import assert from 'node:assert/strict';
import { reportFromAi } from '../src/calc/accounting-ai.ts';

const row = (label: string, month: number) => ({ label, month, ytd: null, prior: null });
const bwa = (operating: number) => ({ period: '2026-11', rows: [
  row('1000 Umsatzerlöse', 100), row('Betrieblicher Rohertrag', 80), row('Gesamtkosten', 30.5), row('Betriebsergebnis', operating),
] });

test('an AI reading is taken only when the BWA adds up', () => {
  const report = reportFromAi('bwa', bwa(49.5));
  assert.equal(report.kind === 'bwa' && report.revenue, 10000);
  assert.throws(() => reportFromAi('bwa', bwa(59.5)), /geht nicht auf/);
  assert.throws(() => reportFromAi('bwa', { period: '2026-11', rows: [row('Umsatzerlöse', 1)] }), /nicht prüfen/);
});
