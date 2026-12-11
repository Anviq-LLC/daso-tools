// Card colour: blue = überwiesen, green = Rechnung eingelesen, yellow = Stundenzettel erstellt.
export const weekStatus = ({ sheet, review, transfer }) => transfer || review?.paid ? 'paid' : review?.reviewed ? 'invoiced' : sheet ? 'sheet' : '';

// Firm names that belong to the same company share one card, shown under the company's name.
export function joinGroups(groups, idOf, nameOf) {
  const out = new Map();
  for (const g of groups) {
    const id = idOf(g), key = JSON.stringify([g.project, id || g.firm]), prev = out.get(key);
    if (!prev) { out.set(key, id ? { ...g, firm: nameOf(id) || g.firm } : g); continue; }
    const rows = [...prev.rows, ...g.rows];
    const sum = (f) => (prev[f] === null || g[f] === null ? null : prev[f] + g[f]);
    out.set(key, { ...prev, rows, minutes: sum('minutes'), costCents: sum('costCents'), revenueCents: sum('revenueCents'), printable: prev.printable && g.printable });
  }
  return [...out.values()];
}

// Marks saved under a firm that was merged away still count for the company it went into.
export function mergedEntry(bucket, key, companies) {
  if (bucket?.[key]) return bucket[key];
  const cut = key.lastIndexOf('|') + 1, id = key.slice(cut);
  const old = companies.find((c) => c.mergedInto === id && bucket?.[key.slice(0, cut) + c.id]);
  return old ? bucket[key.slice(0, cut) + old.id] : undefined;
}

// A second, different invoice must not replace one that is already paid.
export const replacesPaidInvoice = (old, sha256, transfer) => !!(old && (old.paid || transfer) && old.sha256 && sha256 !== old.sha256);
