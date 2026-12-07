// Cost rates come only from the people in the Nachunternehmer tool, never from project contracts.
// Monteur / Obermonteur: the rate stored with the workers of that function in the firm (most common one if they differ);
// without one, the firm's standard rate. An Obermonteur without any rate of their own gets the Monteur rate.
const cents = (euro) => (typeof euro === 'number' && Number.isFinite(euro) && euro > 0 ? Math.round(euro * 100) : null);
const isForeman = (role) => /ober|foreman/i.test(role || '');
function common(values) {
  const count = new Map();
  for (const v of values) count.set(v, (count.get(v) || 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] ?? null;
}
export function costRates(company, workers) {
  const mine = (workers || []).filter((w) => w.companyId === company?.id && !w.archived && !w.inactive);
  const of = (foreman) => common(mine.filter((w) => isForeman(w.role) === foreman).map((w) => cents(w.rate)).filter((v) => v !== null));
  const fitter = of(false) ?? cents(company?.rate);
  return { fitterRateCents: fitter, foremanRateCents: of(true) ?? cents(company?.rate) ?? fitter };
}
