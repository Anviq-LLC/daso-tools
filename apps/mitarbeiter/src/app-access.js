// Per-app access, one row per person and app. Apps that have roles of their own list them here.
export const APPS = {
  portal: { label: 'Portal', roles: [] },
  einteilung: { label: 'Einteilung', roles: ['planer', 'obermonteur', 'monteur', 'buchhaltung'] },
  aufmass: { label: 'Aufmaß', roles: [] },
  nachunternehmer: { label: 'Nachunternehmer', roles: ['voll', 'bewertung'] },
  mitarbeiter: { label: 'Mitarbeiter', roles: ['mitarbeiter', 'admin'] },
  lohn: { label: 'Lohn', roles: ['buchhaltung', 'gf'] },
  rechnung: { label: 'Rechnungen', roles: [] },
  dashboard: { label: 'Dashboard', roles: ['gf', 'buchhaltung', 'viewer'] },
  datenqualitaet: { label: 'Datenqualität', roles: [] },
};

export function cleanGrant(app, role) {
  const def = APPS[app];
  if (!def) throw new Error('Unbekannte App.');
  const r = String(role ?? '').trim().toLowerCase();
  if (def.roles.length ? !def.roles.includes(r) : r) throw new Error('Ungültige Rolle für ' + def.label + '.');
  return r;
}

export const groupGrants = (rows) => rows.reduce((o, r) => ((o[r.email] ??= {})[r.app] = r.role, o), {});
