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

// One role per person sets all app grants at once. A person whose grants match none of these counts as individual.
export const ROLES = {
  monteur: { label: 'Monteur', grants: { portal: '', mitarbeiter: 'mitarbeiter', einteilung: 'monteur' } },
  obermonteur: { label: 'Obermonteur', grants: { portal: '', mitarbeiter: 'mitarbeiter', einteilung: 'obermonteur', aufmass: '', nachunternehmer: 'bewertung' } },
  buero: { label: 'Büro', grants: { portal: '', mitarbeiter: 'mitarbeiter', rechnung: '' } },
  buchhaltung: { label: 'Buchhaltung', grants: { portal: '', mitarbeiter: 'mitarbeiter', einteilung: 'buchhaltung', aufmass: '', nachunternehmer: 'voll', rechnung: '', lohn: 'buchhaltung', dashboard: 'buchhaltung' } },
  planer: { label: 'Planer', grants: { portal: '', mitarbeiter: 'admin', einteilung: 'planer', aufmass: '', nachunternehmer: 'voll', rechnung: '', datenqualitaet: '' } },
  gf: { label: 'Geschäftsführung', grants: { portal: '', mitarbeiter: 'admin', einteilung: 'planer', aufmass: '', nachunternehmer: 'voll', rechnung: '', datenqualitaet: '', lohn: 'gf', dashboard: 'gf' } },
  entwickler: { label: 'Entwickler', grants: { portal: '', mitarbeiter: 'admin', einteilung: 'planer', aufmass: '', nachunternehmer: 'voll', rechnung: '', datenqualitaet: '', lohn: 'gf', dashboard: 'gf' } },
};

const same = (a, b) => { const ka = Object.keys(a), kb = Object.keys(b); return ka.length === kb.length && ka.every((k) => k in b && a[k] === b[k]); };
// The role whose grants equal the person's exactly: '' for no access, 'individuell' when none matches.
// preferred: a role to try first, so that two roles with identical grants can be told apart.
export const matchRole = (grants, preferred) => (!Object.keys(grants || {}).length ? '' : [preferred, ...Object.keys(ROLES)].find((k) => ROLES[k] && same(ROLES[k].grants, grants)) || 'individuell');
