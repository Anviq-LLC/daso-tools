// Same rule Mitarbeiter and Lohn use to decide who is office staff. Keep all in step.
export const isOfficeRole = (role) => /büro|buero|office|verwaltung|geschäftsführ|geschaeftsfuehr|buchhalt|assistenz/i.test(role || '');
const isGfRole = (role) => /geschäftsführ|geschaeftsfuehr|^gf\b/i.test(role || '');

export const ROLE_LABEL = { gf: 'Geschäftsführung', buero: 'Büro', obermonteur: 'Obermonteur', monteur: 'Monteur', planer: 'Planer' };

// Default tool links. Every worker lives at daso-<name>.dasoluft.workers.dev; override single ones with PORTAL_URLS.
export const TOOLS = {
  einteilung: { name: 'Einteilung', text: 'Einsatzplan, Stempeluhr, Spesen', host: 'daso-montageplanung' },
  aufmass: { name: 'Aufmaß', text: 'Aufmaße und Tagesberichte', host: 'daso-aufmasstool' },
  nachunternehmer: { name: 'Nachunternehmer', text: 'Nachunternehmer, Teams und Bewertungen', host: 'daso-nachunternehmer' },
  mitarbeiter: { name: 'Mitarbeiter', text: 'Meine Daten, Urlaub, Anwesenheit', host: 'daso-mitarbeiter' },
  lohn: { name: 'Lohn', text: 'Lohnvorbereitung', host: 'daso-lohntool' },
  rechnung: { name: 'Rechnungen', text: 'Aufmaßversand und Rechnungen', host: 'daso-rechnungstool' },
  dashboard: { name: 'Dashboard', text: 'Umsatz und Kosten', host: 'daso-admin-dashboard' },
  datenqualitaet: { name: 'Datenqualität', text: 'Lücken und Fehler in den Daten', host: 'daso-datenqualitaet' },
};

// Which tiles each role sees, in this order. Each tool still checks access itself, this only hides links.
export const ROLE_TOOLS = {
  monteur: ['einteilung'],
  obermonteur: ['einteilung', 'aufmass', 'nachunternehmer'],
  buero: ['mitarbeiter', 'einteilung', 'aufmass', 'nachunternehmer', 'lohn', 'rechnung'],
  gf: ['dashboard', 'einteilung', 'aufmass', 'nachunternehmer', 'mitarbeiter', 'lohn', 'rechnung'],
  // Planer has access to everything; Datenqualität is for Planer only.
  planer: ['einteilung', 'aufmass', 'nachunternehmer', 'mitarbeiter', 'lohn', 'rechnung', 'dashboard', 'datenqualitaet'],
};

export function toolUrls(env = {}) {
  const urls = Object.fromEntries(Object.entries(TOOLS).map(([k, t]) => [k, `https://${t.host}.dasoluft.workers.dev`]));
  try {
    const o = env.PORTAL_URLS ? JSON.parse(env.PORTAL_URLS) : {};
    for (const [k, v] of Object.entries(o)) if (urls[k] && /^https:\/\/[^\s]+$/.test(String(v))) urls[k] = String(v).replace(/\/+$/, '');
  } catch { /* a broken override falls back to the defaults */ }
  return urls;
}

export const tilesFor = (role, env) => {
  const urls = toolUrls(env);
  return (ROLE_TOOLS[role] || []).map((k) => ({ key: k, ...TOOLS[k], url: urls[k] }));
};

// planUser: row of the Einteilung users table, employee: row of the Mitarbeiter table (both may be null).
// Order: Planer > Geschäftsführung > Büro > Obermonteur > Monteur. null means no access.
export function resolveRole({ email = '', planUser, employee, gfEmails = '' }) {
  const gf = String(gfEmails).toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
  if (planUser?.access_role === 'planer') return 'planer';
  if (gf.includes(email) || isGfRole(employee?.role)) return 'gf';
  if (employee && isOfficeRole(employee.role)) return 'buero';
  if (planUser?.access_role === 'obermonteur' || (!planUser && /obermonteur/i.test(employee?.role || ''))) return 'obermonteur';
  if (planUser?.access_role === 'monteur' || (!planUser && employee)) return 'monteur';
  return null;
}
