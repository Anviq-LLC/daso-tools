type Punch = { project_id: string | null; started: string; ended: string | null };
type Report = { projectId: string; date: string; endDate?: string };

// Days on which the person worked a project more than `hours` ago and no finished Aufmaß covers that project and day.
export function missingRevenue(punches: Punch[], reports: Report[], planOf: Map<string, string>, now = Date.now(), days = 14, hours = 24) {
  const from = new Date(now - days * 864e5).toISOString().slice(0, 10);
  const found = new Map<string, { day: string; project_id: string }>();
  for (const p of punches) {
    if (!p.project_id || !p.ended || now - Date.parse(p.ended) < hours * 36e5) continue;
    const day = new Date(p.started).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
    if (day < from) continue;
    const covered = reports.some((r) => planOf.get(r.projectId) === p.project_id && r.date <= day && day <= (r.endDate || r.date));
    if (!covered) found.set(day + '|' + p.project_id, { day, project_id: p.project_id });
  }
  return [...found.values()].sort((a, b) => a.day.localeCompare(b.day));
}
