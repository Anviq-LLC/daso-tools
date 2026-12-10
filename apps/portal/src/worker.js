import { accessEmail } from './auth.js';
import { resolveRole, TOOLS, toolUrls } from './roles.js';
import { lookup, einteilung, ownLeave, openPunch, pendingRequests, isoDay, planOverview, jobsToday, fieldPunch, daysWithoutPunch, employeesWithoutEmail, nuOverview, aufmassOverview } from './data.js';
import { startPage, planerPage, noAccess, fmtDay } from './view.js';

const html = (body, status = 200) => new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });

// Tiles come from the per-person grants kept in the Mitarbeiter tool (Zugänge).
async function grantedTiles(env, email) {
  const rows = env.MA_DB ? (await env.MA_DB.prepare('SELECT app FROM app_access WHERE email = ?').bind(email).all().catch(() => ({ results: [] }))).results : [];
  const apps = new Set(rows.map((r) => r.app));
  const urls = toolUrls(env);
  return { portal: apps.has('portal'), tiles: Object.keys(TOOLS).filter((k) => apps.has(k)).map((k) => ({ key: k, ...TOOLS[k], url: urls[k] })) };
}

export async function render(env, email, now = new Date()) {
  const { planUser, employee } = await lookup(env, email);
  const granted = await grantedTiles(env, email);
  if (!granted.portal) return html(noAccess(email), 403);
  const role = resolveRole({ email, planUser, employee, gfEmails: env.PORTAL_GF_EMAILS }) || 'monteur';
  const name = employee?.name || planUser?.name || email;
  const tiles = granted.tiles;
  // The role label chosen in the Mitarbeiter tool (for example Entwickler) wins over the derived one.
  const roleLabel = (await env.MA_DB?.prepare('SELECT label FROM person_roles WHERE email = ?').bind(email).first().catch(() => null))?.label || '';
  const from = isoDay(now);
  if (role === 'planer') {
    const [plan, requests, noEmail, nu, aufmass] = await Promise.all([planOverview(env, from), pendingRequests(env).catch(() => null), employeesWithoutEmail(env), nuOverview(env), aufmassOverview(env, from)]);
    return html(planerPage({ name, roleLabel, from, tiles, plan, requests, noEmail, nu, aufmass }));
  }
  const employeeId = employee?.id || planUser?.resource_id || null;
  const gf = role === 'gf';
  const resource = planUser?.resource_id || null;
  const [job, fPunch, missed] = gf || !resource ? [undefined, undefined, []] : await Promise.all([jobsToday(env, resource, from), fieldPunch(env, resource), daysWithoutPunch(env, resource, from)]);
  const urls = toolUrls(env);
  const todo = [];
  if (fPunch && fPunch.started.slice(0, 10) < from) todo.push({ text: 'Stempeluhr läuft noch von ' + fmtDay(fPunch.started.slice(0, 10)), hint: 'Bitte ausstempeln, sonst stimmt die Zeit nicht.', url: urls.einteilung, action: 'Öffnen' });
  if (missed.length) todo.push({ text: missed.length === 1 ? 'Kein Stempeln am ' + fmtDay(missed[0]) : 'Kein Stempeln an ' + missed.length + ' Einsatztagen', hint: missed.map(fmtDay).join(', '), url: urls.einteilung, action: 'Nachtragen' });
  const [rows, leave, punch, pending, noEmail] = await Promise.all([
    gf ? null : einteilung(env, planUser?.resource_id || employee?.id, from),
    !gf && employeeId ? ownLeave(env, employeeId, from) : null,
    role === 'buero' && employee ? openPunch(env, employee.id) : undefined,
    role === 'buero' || gf ? pendingRequests(env) : undefined,
    role === 'buero' || gf ? employeesWithoutEmail(env) : undefined,
  ]);
  return html(startPage({ name, role, roleLabel, from, rows, leave, punch, pending, noEmail, tiles, urls, job, fieldPunch: fPunch, todo }));
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Not found', { status: 404 });
    if (/^\/(daso-logo\.png|favicon\.png|daso-tokens\.css|daso-ui\.css|vendor\/[\w.-]+)$/.test(url.pathname)) return env.ASSETS.fetch(request);
    if (url.pathname === '/health') return new Response('ok');
    // DEV_EMAIL only exists in `wrangler dev`; it is never set in the deployed Worker.
    const email = env.DEV_EMAIL ? String(env.DEV_EMAIL).toLowerCase() : await accessEmail(request, env);
    if (!email) return html(noAccess(''), 401);
    return render(env, email);
  },
};
