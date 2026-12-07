import { extract, parseRecords } from '../../dashboard/src/calc/extract.ts';
import { buildMonth } from '../../dashboard/src/calc/report.ts';
import { DEFAULT_TARGET } from '../../dashboard/src/calc/rules.ts';
import { subTeamsExport } from '../dist/aufmass.mjs';

const eur = (c) => (c === null ? null : Math.round(c) / 100);

// Same rows as the Dashboard's /api/sub-teams, computed from the Aufmass records with the same code.
export function subTeamRows(records, contractors, month) {
  const x = extract(parseRecords(records), month, { mode: 'saved', contractors });
  const r = buildMonth({
    month, emp: [], sub: x.sub, hours: [], absence: [], costTypes: [], entries: [], wages: [], resources: [], holidays: new Set(),
    cfg: { target: DEFAULT_TARGET, employerPct: 0, defaultHourly: 0, modelSaturdayBonus: false }, showPersonnel: false,
  });
  return r.subDays.map((d) => ({ subcontractor: d.firm, team: d.team, projectId: d.projectId, project: d.project, day: d.day, revenueEur: eur(d.revenue), costEur: eur(d.cost), persons: d.heads, hours: d.hours, perPersonEur: eur(d.perHead), estimated: d.estimated, aufmassValueEur: eur(d.value) }));
}

export function buildExport(records, contractors, fetchedAt) {
  const months = {};
  for (const m of new Set(extract(parseRecords(records), null, { mode: 'saved', contractors }).sub.map((s) => s.day.slice(0, 7)))) { const rows = subTeamRows(records, contractors, m); if (rows.length) months[m] = rows; }
  return subTeamsExport(months, fetchedAt);
}

// Reads the Aufmass database directly (read-only) and caches the result in the state table.
export async function loadExport(env, now = Date.now()) {
  const cached = await env.DB.prepare("SELECT data, updated_at FROM state WHERE id = 'source'").first();
  if (cached && now - Date.parse(cached.updated_at) < 300_000) return JSON.parse(cached.data);
  const from = env.NU_SOURCE_FROM || '2026-10-01';
  const [recs, res] = await Promise.all([
    env.AUFMASS.prepare("SELECT id, kind, data FROM records WHERE kind = 'project' OR (kind = 'report' AND COALESCE(json_extract(data, '$.endDate'), json_extract(data, '$.date')) >= ?)").bind(from).all(),
    env.PLAN.prepare("SELECT name FROM resources WHERE kind = 'contractor'").all(),
  ]);
  const out = buildExport(recs.results, res.results.map((r) => r.name), new Date(now).toISOString());
  await env.DB.prepare("INSERT INTO state (id, data, token, updated_at, updated_by) VALUES ('source', ?, ?, ?, 'system') ON CONFLICT(id) DO UPDATE SET data = excluded.data, token = excluded.token, updated_at = excluded.updated_at")
    .bind(JSON.stringify(out), crypto.randomUUID(), new Date(now).toISOString()).run();
  return out;
}
