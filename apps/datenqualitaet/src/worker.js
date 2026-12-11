import { accessEmail } from './auth.js';
import { runChecks, summarize, TOOLS } from './checks.js';
import { applyFix, findAction } from './fix.js';

const json = (v, status = 200) => Response.json(v, { status, headers: { 'Cache-Control': 'no-store' } });

// Read only: every statement below is a SELECT. Fixes go through the other tools (fix.js).
const ALL = async (db, sql) => (await db.prepare(sql).all()).results;

export async function loadData(env) {
  const errors = {};
  const get = async (name, fn) => {
    try { return await fn(); } catch (e) { errors[name] = e?.message || 'Fehler'; return null; }
  };
  const [ma, nu, plan, aufmass, dash] = await Promise.all([
    get('Mitarbeiter', async () => ({
      employees: await ALL(env.MA, 'SELECT id, name, role, email, archived_at FROM employees'),
      master: (await ALL(env.MA, "SELECT value FROM settings WHERE key = 'master'"))[0]?.value === '1',
    })),
    get('Nachunternehmer', async () => {
      const [firms, workers] = await Promise.all([ALL(env.NU, 'SELECT id, name, aliases, archived FROM nu_firms'), ALL(env.NU, 'SELECT id, company_id, name, archived FROM nu_workers')]);
      return { firms: firms.map((f) => ({ ...f, aliases: parseList(f.aliases) })), workers };
    }),
    get('Einteilung', async () => {
      const [resources, projects, users] = await Promise.all([
        ALL(env.PLAN, 'SELECT id, name, kind, role, archived_at FROM resources'),
        ALL(env.PLAN, 'SELECT id, name, project_number, address, archived_at FROM projects'),
        ALL(env.PLAN, 'SELECT id, email, name, access_role, resource_id FROM users'),
      ]);
      return { resources, projects, users };
    }),
    get('Aufmaß', async () => {
      const rows = await ALL(env.AUFMASS, "SELECT id, kind, data FROM records WHERE kind IN ('project', 'plandeleted')");
      const content = {};
      for (const c of await ALL(env.AUFMASS, "SELECT project_id, kind AS type, COUNT(*) AS n FROM records WHERE kind != 'project' GROUP BY project_id, kind")) (content[c.project_id] ||= {})[c.type] = c.n;
      return {
        projects: rows.filter((r) => r.kind !== 'plandeleted').map((r) => {
          const p = parseObject(r.data);
          return { id: r.id, name: p.name || '', number: p.number || '', planId: p.planId || '', archived_at: p.archivedAt || '', content: content[r.id] };
        }),
        removed: rows.filter((r) => r.kind === 'plandeleted').map((r) => r.id.slice('plandel:'.length)),
      };
    }),
    get('Dashboard', async () => ({ warnings: await ALL(env.DASH, 'SELECT DISTINCT text FROM ingest_warning') })),
  ]);
  return { ma, nu, plan, aufmass, dash, errors };
}

const parseList = (s) => { try { const v = JSON.parse(s); return Array.isArray(v) ? v.map(String) : []; } catch { return []; } };
const parseObject = (s) => { try { const v = JSON.parse(s); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };

export function withLinks(findings, env) {
  const baseOf = (tool) => {
    const base = String(env[TOOLS[tool].env] || '').trim().replace(/\/+$/, '');
    return /^https:\/\//.test(base) ? base : '';
  };
  const withUrl = ({ at, ...r }) => (at && baseOf(at.tool) ? { ...r, link: { label: `In ${TOOLS[at.tool].label} öffnen`, url: `${baseOf(at.tool)}/?${new URLSearchParams(at.query)}` } } : r);
  return findings.map((f) => ({ ...f, records: f.records.map(withUrl), link: { label: `${TOOLS[f.tool].label} öffnen`, tool: TOOLS[f.tool].label, url: baseOf(f.tool) } }));
}

// Access is granted per person in the Mitarbeiter tool (Zugänge).
export async function isAdmin(env, email) {
  return !!(await env.MA.prepare("SELECT 1 AS ok FROM app_access WHERE email = ? AND app = 'datenqualitaet'").bind(email).first().catch(() => null));
}

// Browsers always send Sec-Fetch-Site or Origin on cross-site writes.
function crossSite(request) {
  const site = request.headers.get('sec-fetch-site'), origin = request.headers.get('origin');
  if (site) return site !== 'same-origin' && site !== 'none';
  return !!origin && origin !== new URL(request.url).origin;
}

async function fix(request, env, email) {
  if (crossSite(request)) return json({ error: 'Anfrage von einer fremden Seite abgelehnt.' }, 403);
  const body = await request.json().catch(() => null);
  const wanted = { op: String(body?.op || ''), id: String(body?.id || ''), value: String(body?.value || '').trim().slice(0, 200) };
  const data = await loadData(env);
  if (!findAction(runChecks(data), wanted.op, wanted.id, wanted.value)) return json({ error: 'Das ist nicht mehr offen oder die Eingabe fehlt. Bitte neu prüfen.' }, 409);
  const result = await applyFix(env, request, email, data, wanted);
  return result.status === 200 ? json({ ok: true }) : json({ error: result.error }, result.status);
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
    if (path === '/api/fix' && request.method === 'POST') return fix(request, env, email);
    if (path.startsWith('/api/')) return json({ error: 'Nicht gefunden.' }, 404);
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Nur lesen.', { status: 405 });
    return env.ASSETS.fetch(request);
  },
};
