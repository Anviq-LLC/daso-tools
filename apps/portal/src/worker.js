import { accessEmail } from './auth.js';
import { resolveRole, tilesFor, toolUrls } from './roles.js';
import { lookup, einteilung, ownLeave, openPunch, pendingRequests, isoDay, planOverview, employeesWithoutEmail, nuOverview, aufmassOverview } from './data.js';
import { startPage, planerPage, noAccess } from './view.js';

const html = (body, status = 200) => new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });

export async function render(env, email, now = new Date()) {
  const { planUser, employee } = await lookup(env, email);
  const role = resolveRole({ email, planUser, employee, gfEmails: env.PORTAL_GF_EMAILS });
  if (!role) return html(noAccess(email), 403);
  const name = employee?.name || planUser?.name || email;
  const tiles = tilesFor(role, env);
  const from = isoDay(now);
  if (role === 'planer') {
    const [plan, requests, noEmail, nu, aufmass] = await Promise.all([planOverview(env, from), pendingRequests(env).catch(() => null), employeesWithoutEmail(env), nuOverview(env), aufmassOverview(env, from)]);
    return html(planerPage({ name, from, tiles, plan, requests, noEmail, nu, aufmass }));
  }
  const employeeId = employee?.id || planUser?.resource_id || null;
  const gf = role === 'gf';
  const [rows, leave, punch, pending, noEmail] = await Promise.all([
    gf ? null : einteilung(env, planUser?.resource_id || employee?.id, from),
    !gf && employeeId ? ownLeave(env, employeeId, from) : null,
    role === 'buero' && employee ? openPunch(env, employee.id) : undefined,
    role === 'buero' || gf ? pendingRequests(env) : undefined,
    role === 'buero' || gf ? employeesWithoutEmail(env) : undefined,
  ]);
  return html(startPage({ name, role, from, rows, leave, punch, pending, noEmail, tiles, urls: toolUrls(env) }));
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Not found', { status: 404 });
    if (/^\/(daso-logo\.png|daso-tokens\.css|vendor\/[\w.-]+)$/.test(url.pathname)) return env.ASSETS.fetch(request);
    if (url.pathname === '/health') return new Response('ok');
    // DEV_EMAIL only exists in `wrangler dev`; it is never set in the deployed Worker.
    const email = env.DEV_EMAIL ? String(env.DEV_EMAIL).toLowerCase() : await accessEmail(request, env);
    if (!email) return html(noAccess(''), 401);
    return render(env, email);
  },
};
