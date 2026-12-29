const QUIET = () => null;

export async function lookup(env, email) {
  const planUser = (await env.PLAN?.prepare('SELECT id, email, name, access_role, resource_id FROM users WHERE lower(email) = ?').bind(email).first().catch(QUIET)) ?? null;
  const employee = (await env.MA_DB?.prepare('SELECT id, name, role FROM employees WHERE lower(email) = ? AND archived_at IS NULL').bind(email).first().catch(QUIET)) ?? null;
  return { planUser, employee };
}

export const isoDay = (d) => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
export const addDays = (day, n) => isoDay(new Date(Date.parse(day) + n * 86400000));

// Own Einteilung for the coming days (today included).
export async function einteilung(env, resourceId, from, days = 7) {
  if (!resourceId || !env.PLAN) return [];
  const to = addDays(from, days - 1);
  const res = await env.PLAN.prepare(
    'SELECT a.day, a.assignment_type AS type, p.name AS project, p.address AS address FROM assignments a LEFT JOIN projects p ON p.id = a.project_id WHERE a.resource_id = ? AND a.day >= ? AND a.day <= ? ORDER BY a.day, p.name',
  ).bind(resourceId, from, to).all().catch(() => null);
  return res?.results || [];
}

// Own vacation requests that are still open or not over yet, plus upcoming absences.
export async function ownLeave(env, employeeId, from) {
  if (!employeeId || !env.MA_DB) return { requests: [], absences: [] };
  const requests = (await env.MA_DB.prepare("SELECT start_day, end_day, status FROM vacation_requests WHERE employee_id = ? AND (status = 'pending' OR end_day >= ?) ORDER BY start_day LIMIT 5").bind(employeeId, from).all().catch(() => null))?.results || [];
  const absences = (await env.MA_DB.prepare('SELECT day, type, label FROM absences WHERE employee_id = ? AND day >= ? ORDER BY day LIMIT 5').bind(employeeId, from).all().catch(() => null))?.results || [];
  return { requests, absences };
}

export async function openPunch(env, employeeId) {
  if (!employeeId || !env.MA_DB) return null;
  return (await env.MA_DB.prepare('SELECT started FROM punches WHERE employee_id = ? AND ended IS NULL').bind(employeeId).first().catch(QUIET)) ?? null;
}

// Büro and Geschäftsführung see how many vacation requests wait for a decision.
export async function pendingRequests(env) {
  const r = await env.MA_DB?.prepare("SELECT COUNT(*) AS n FROM vacation_requests WHERE status = 'pending'").first().catch(QUIET);
  return r?.n ?? 0;
}

// ---- Planer summary cards. Read only SELECTs; each helper returns null when its query fails, so only that card stays empty.
const monday = (day) => { const wd = (new Date(day + 'T00:00:00Z').getUTCDay() + 6) % 7; return addDays(day, -wd); };

// Project assignments today and this week (Mo-So), per project.
export async function planOverview(env, today) {
  if (!env.PLAN) return null;
  const from = monday(today);
  const res = await env.PLAN.prepare(
    "SELECT COALESCE(p.name, 'Ohne Projekt') AS project, SUM(CASE WHEN a.day = ? THEN 1 ELSE 0 END) AS today, COUNT(*) AS week FROM assignments a LEFT JOIN projects p ON p.id = a.project_id WHERE COALESCE(a.assignment_type, 'project') = 'project' AND a.day >= ? AND a.day <= ? GROUP BY a.project_id, p.name ORDER BY today DESC, week DESC, project LIMIT 12",
  ).bind(today, from, addDays(from, 6)).all().catch(() => null);
  return res ? res.results : null;
}

export async function employeesWithoutEmail(env) {
  if (!env.MA_DB) return null;
  const r = await env.MA_DB.prepare("SELECT COUNT(*) AS n FROM employees WHERE archived_at IS NULL AND (email IS NULL OR trim(email) = '')").first().catch(QUIET);
  return r ? r.n : null;
}

// Active subcontractor firms and teams of active firms (read only binding NU_DB).
export async function nuOverview(env) {
  if (!env.NU_DB) return null;
  const f = await env.NU_DB.prepare('SELECT COUNT(*) AS n FROM nu_firms WHERE archived = 0').first().catch(QUIET);
  const t = await env.NU_DB.prepare('SELECT COUNT(*) AS n FROM nu_teams WHERE company_id IN (SELECT id FROM nu_firms WHERE archived = 0)').first().catch(QUIET);
  return f && t ? { firms: f.n, teams: t.n } : null;
}

// Aufmaß reports in draft and created today (read only binding AUFMASS_DB, table records, kind report, JSON data).
export async function aufmassOverview(env, today) {
  if (!env.AUFMASS_DB) return null;
  const r = await env.AUFMASS_DB.prepare(
    "SELECT SUM(CASE WHEN json_extract(data, '$.state') = 'draft' THEN 1 ELSE 0 END) AS drafts, SUM(CASE WHEN substr(json_extract(data, '$.createdAt'), 1, 10) = ? THEN 1 ELSE 0 END) AS created FROM records WHERE kind = 'report'",
  ).bind(today).first().catch(QUIET);
  return r ? { drafts: r.drafts ?? 0, created: r.created ?? 0 } : null;
}

// ---- Field staff: today's site(s), open clock-in and days without a clock-in (Einteilung tables, read only).
const NON_ABSENCE = "COALESCE(a.assignment_type, 'project') = 'project'";

export async function jobsToday(env, resourceId, day) {
  if (!resourceId || !env.PLAN) return null;
  const jobs = (await env.PLAN.prepare(`SELECT DISTINCT p.id, p.name, p.address, p.customer_id FROM assignments a JOIN projects p ON p.id = a.project_id WHERE a.resource_id = ? AND a.day = ? AND ${NON_ABSENCE} ORDER BY p.name`).bind(resourceId, day).all().catch(() => null))?.results;
  if (!jobs) return null;
  return Promise.all(jobs.map(async (j) => ({
    ...j,
    team: ((await env.PLAN.prepare(`SELECT DISTINCT r.name FROM assignments a JOIN resources r ON r.id = a.resource_id WHERE a.project_id = ? AND a.day = ? AND a.resource_id <> ? AND ${NON_ABSENCE} AND r.archived_at IS NULL ORDER BY r.name`).bind(j.id, day, resourceId).all().catch(() => null))?.results || []).map((r) => r.name),
    contacts: j.customer_id ? (await env.PLAN.prepare("SELECT name, role, phone, mobile FROM contacts WHERE customer_id = ? AND (phone <> '' OR mobile <> '') ORDER BY name LIMIT 2").bind(j.customer_id).all().catch(() => null))?.results || [] : [],
    docs: (await env.PLAN.prepare('SELECT name FROM documents WHERE project_id = ? ORDER BY created DESC LIMIT 4').bind(j.id).all().catch(() => null))?.results || [],
  })));
}

// undefined when the table is unavailable, so the block stays out instead of claiming "Aus".
export async function fieldPunch(env, resourceId) {
  if (!resourceId || !env.PLAN) return undefined;
  const r = await env.PLAN.prepare('SELECT started FROM punches WHERE resource_id = ? AND ended IS NULL ORDER BY started DESC LIMIT 1').bind(resourceId).all().catch(() => null);
  return r ? r.results[0] ?? null : undefined;
}

// Past workdays (last 7) with a site assignment but no clock-in.
export async function daysWithoutPunch(env, resourceId, today) {
  if (!resourceId || !env.PLAN) return [];
  const res = await env.PLAN.prepare(
    `SELECT DISTINCT a.day FROM assignments a WHERE a.resource_id = ? AND a.day >= ? AND a.day < ? AND ${NON_ABSENCE} AND NOT EXISTS (SELECT 1 FROM punches u WHERE u.resource_id = a.resource_id AND substr(u.started, 1, 10) = a.day) ORDER BY a.day`,
  ).bind(resourceId, addDays(today, -7), today).all().catch(() => null);
  return res?.results.map((r) => r.day) || [];
}
