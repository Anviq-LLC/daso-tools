import { directory } from './directory.js';

// Mirrors the master data of the state blob into tables so other tools read rows, not the whole blob.
// Runs in one batch after every accepted save; the migration fills the tables once for the existing row.
export function masterStatements(db, state) {
  const d = directory(state || {});
  const ins = (sql, rows, cols) => rows.map((r) => db.prepare(sql).bind(...cols(r)));
  return [
    ...['nu_firms', 'nu_teams', 'nu_workers', 'nu_agreements'].map((t) => db.prepare(`DELETE FROM ${t}`)),
    ...ins('INSERT OR IGNORE INTO nu_firms (id, name, aliases, archived) VALUES (?, ?, ?, ?)', d.companies, (c) => [c.id, c.name ?? '', JSON.stringify(c.aliases), +c.archived]),
    ...ins('INSERT OR IGNORE INTO nu_teams (id, company_id, name) VALUES (?, ?, ?)', d.teams, (t) => [t.id, t.companyId, t.name ?? '']),
    ...ins('INSERT OR IGNORE INTO nu_workers (id, company_id, team_id, name, role, archived) VALUES (?, ?, ?, ?, ?, ?)', d.workers, (w) => [w.id, w.companyId, w.teamId, w.name, w.role, +w.archived]),
    ...ins('INSERT OR IGNORE INTO nu_agreements (id, company_id, project_id, project, all_projects, fitter_rate_cents, foreman_rate_cents) VALUES (?, ?, ?, ?, ?, ?, ?)', d.agreements, (a) => [a.id ?? `${a.companyId}/${a.projectId ?? a.project ?? 'alle'}`, a.companyId, a.projectId, a.project ?? null, +a.allProjects, a.fitterRateCents, a.foremanRateCents]),
    db.prepare("INSERT INTO nu_settings (key, value) VALUES ('nuMaster', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(d.nuMaster ? '1' : '0'),
  ];
}

export async function syncMaster(db, text) {
  try { await db.batch(masterStatements(db, JSON.parse(text))); } catch (e) { console.error('master sync failed', e); }
}
