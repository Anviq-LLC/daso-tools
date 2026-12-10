import { env } from 'cloudflare:workers';
import { db, currentUser } from '@/db/raw';
import { missingRevenue } from '@/lib/revenue-reminder';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

// Days the signed-in person stamped on a project without a finished Aufmaß after 24 hours.
export async function GET(request: Request) {
  const user = await currentUser(request);
  if (!user?.resourceId) return json({ reminders: [] });
  const aufmass = env.AUFMASS;
  if (!aufmass) return json({ reminders: [] });
  try {
    const from = new Date(Date.now() - 15 * 864e5).toISOString();
    const punches = (await db().prepare('SELECT p.project_id, p.started, p.ended, pr.name AS project FROM punches p LEFT JOIN projects pr ON pr.id = p.project_id WHERE p.resource_id = ? AND p.project_id IS NOT NULL AND p.ended IS NOT NULL AND p.started >= ?').bind(user.resourceId, from).all<any>()).results;
    if (!punches.length) return json({ reminders: [] });
    const rows = (await aufmass.prepare("SELECT kind, data FROM records WHERE kind = 'project' OR (kind = 'report' AND COALESCE(json_extract(data, '$.endDate'), json_extract(data, '$.date')) >= ? AND json_extract(data, '$.state') = 'ready')").bind(from.slice(0, 10)).all<{ kind: string; data: string }>()).results;
    const planOf = new Map<string, string>();
    const reports: { projectId: string; date: string; endDate?: string }[] = [];
    for (const r of rows) {
      const d = JSON.parse(r.data);
      if (r.kind === 'project' && d.planId) planOf.set(d.id, d.planId);
      if (r.kind === 'report') reports.push(d);
    }
    const names = new Map(punches.map((p) => [p.project_id, p.project]));
    const hoursRow = await env.LOHN_DB?.prepare("SELECT value FROM settings WHERE key = 'revenueReminderHours'").first<{ value: string }>().catch(() => null);
    const hours = Number(hoursRow?.value) > 0 ? Number(hoursRow?.value) : 48;
    return json({ reminders: missingRevenue(punches, reports, planOf, Date.now(), 14, hours).map((m) => ({ ...m, project: names.get(m.project_id) || '' })) });
  } catch {
    return json({ reminders: [] });
  }
}
