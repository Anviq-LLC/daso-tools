import { accessEmail } from './auth.js';
import { runChecks, summarize, TOOLS } from './checks.js';

const json = (v, status = 200) => Response.json(v, { status, headers: { 'Cache-Control': 'no-store' } });

// Read only: every statement below is a SELECT. Nothing in this worker writes to any database.
const ALL = async (db, sql) => (await db.prepare(sql).all()).results;

export async function loadData(env) {
  const errors = {};
  const get = async (name, fn) => {
    try { return await fn(); } catch (e) { errors[name] = e?.message || 'Fehler'; return null; }
  };
  const [ma, nu, plan, aufmass, dash] = await Promise.all([
    get('Mitarbeiter', async () => ({ employees: await ALL(env.MA, 'SELECT id, name, email, archived_at FROM employees') })),
    get('Nachunternehmer', async () => {
      const [firms, workers] = await Promise.all([ALL(env.NU, 'SELECT id, name, aliases, archived FROM nu_firms'), ALL(env.NU, 'SELECT id, company_id, name, archived FROM nu_workers')]);
      return { firms: firms.map((f) => ({ ...f, aliases: parseList(f.aliases) })), workers };
    }),
    get('Einteilung', async () => {
      const [resources, projects, users] = await Promise.all([
        ALL(env.PLAN, 'SELECT id, name, kind, archived_at FROM resources'),
        ALL(env.PLAN, 'SELECT id, name, archived_at FROM projects'),
        ALL(env.PLAN, 'SELECT id, email, name FROM users'),
      ]);
      return { resources, projects, users };
    }),
    get('Aufmaß', async () => ({
      projects: (await ALL(env.AUFMASS, "SELECT id, data FROM records WHERE kind = 'project'")).map((r) => {
        const p = parseObject(r.data);
        return { id: r.id, name: p.name || '', planId: p.planId || '', archived_at: p.archivedAt || '' };
      }),
    })),
    get('Dashboard', async () => ({ warnings: await ALL(env.DASH, 'SELECT DISTINCT text FROM ingest_warning') })),
  ]);
  return { ma, nu, plan, aufmass, dash, errors };
}

const parseList = (s) => { try { const v = JSON.parse(s); return Array.isArray(v) ? v.map(String) : []; } catch { return []; } };
const parseObject = (s) => { try { const v = JSON.parse(s); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };

export function withLinks(findings, env) {
  return findings.map((f) => {
    const base = String(env[TOOLS[f.tool].env] || '').trim().replace(/\/+$/, '');
    return { ...f, link: { label: `${TOOLS[f.tool].label} öffnen`, tool: TOOLS[f.tool].label, url: /^https:\/\//.test(base) ? base : '' } };
  });
}

// Admin: a Planer in the Einteilung or an email in DQ_ALLOWED_EMAILS.
export async function isAdmin(env, email) {
  if (String(env.DQ_ALLOWED_EMAILS || '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean).includes(email)) return true;
  return !!(await env.PLAN?.prepare("SELECT 1 AS ok FROM users WHERE lower(email) = ? AND access_role = 'planer'").bind(email).first().catch(() => null));
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    const login = await accessEmail(request, env);
    const dev = !login && env.DEV_IDENTITY === '1';
    const email = login || (dev ? 'dev@localhost' : '');
    if (!email) return path.startsWith('/api/') ? json({ error: 'Bitte anmelden.' }, 401) : new Response('Bitte anmelden.', { status: 401 });
    if (!dev && !(await isAdmin(env, email))) return path.startsWith('/api/') ? json({ error: 'Kein Zugriff.' }, 403) : new Response('Kein Zugriff.', { status: 403 });

    if (path === '/api/findings') {
      if (request.method !== 'GET') return json({ error: 'Nur lesen.' }, 405);
      const data = await loadData(env);
      const findings = withLinks(runChecks(data), env);
      return json({ generatedAt: new Date().toISOString(), email, summary: summarize(findings), findings });
    }
    if (path.startsWith('/api/')) return json({ error: 'Nicht gefunden.' }, 404);
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Nur lesen.', { status: 405 });
    return env.ASSETS.fetch(request);
  },
};
