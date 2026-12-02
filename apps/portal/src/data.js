const QUIET = () => null;

export async function lookup(env, email) {
  const planUser = (await env.PLAN?.prepare('SELECT id, email, name, access_role, resource_id FROM users WHERE lower(email) = ?').bind(email).first().catch(QUIET)) ?? null;
  const employee = (await env.MA_DB?.prepare('SELECT id, name, role FROM employees WHERE lower(email) = ? AND archived_at IS NULL').bind(email).first().catch(QUIET)) ?? null;
  return { planUser, employee };
}

export const isoDay = (d) => d.toISOString().slice(0, 10);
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
