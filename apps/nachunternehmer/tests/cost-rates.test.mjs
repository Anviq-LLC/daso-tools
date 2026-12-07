import test from 'node:test';
import assert from 'node:assert/strict';
import { costRates } from '../dist/cost-rates.mjs';

const firm = { id: 'c', rate: 35 };
const w = (role, rate, extra = {}) => ({ companyId: 'c', role, rate, ...extra });

test('Kostensatz kommt vom Monteur beziehungsweise Obermonteur der Firma', () => {
  assert.deepEqual(costRates(firm, [w('Monteur', 35), w('Monteur', 35), w('Obermonteur', 40)]), { fitterRateCents: 3500, foremanRateCents: 4000 });
});
test('Ohne Obermonteur-Satz gilt der Firmensatz, ohne diesen der Monteursatz', () => {
  assert.deepEqual(costRates(firm, [w('Monteur', 33)]), { fitterRateCents: 3300, foremanRateCents: 3500 });
  assert.deepEqual(costRates({ id: 'c' }, [w('Monteur', 35)]), { fitterRateCents: 3500, foremanRateCents: 3500 });
});
test('Abweichende Sätze: häufigster zählt, Archivierte und andere Firmen nicht', () => {
  assert.equal(costRates(firm, [w('Monteur', 30), w('Monteur', 30), w('Monteur', 36), w('Monteur', 99, { archived: true }), { ...w('Monteur', 1), companyId: 'x' }]).fitterRateCents, 3000);
});
test('Ohne jeden Satz bleibt es offen', () => {
  assert.deepEqual(costRates({ id: 'c' }, [w('Monteur', null)]), { fitterRateCents: null, foremanRateCents: null });
});
