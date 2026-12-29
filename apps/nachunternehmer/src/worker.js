import { loadState, saveState, loadRow, saveRow } from './state.js';
import { directory } from './directory.js';
import { withRatings, ratingsView, setRating } from './ratings.js';
import { loadExport } from './source.js';
import { syncMaster } from './master.js';
import { addToRoster } from './roster.js';
import { applyFirmFix } from './alias.js';
import { applyFlow, payerName } from './flow.js';

const b64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const part = (s) => JSON.parse(new TextDecoder().decode(b64(s)));
let jwks;

async function accessEmail(request, env) {
  const token = request.headers.get('cf-access-jwt-assertion');
  if (!token) return '';
  const [h, p, sig] = token.split('.');
  if (!sig) return '';
  try {
    if (env.CF_ACCESS_JWKS) jwks = { keys: JSON.parse(env.CF_ACCESS_JWKS).keys, at: Date.now() };
    else if (!jwks || Date.now() - jwks.at > 3_600_000) {
      const res = await fetch(`https://${env.CF_ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs`);
      jwks = { keys: (await res.json()).keys, at: Date.now() };
    }
    const head = part(h), body = part(p), jwk = jwks.keys.find((k) => k.kid === head.kid);
    if (head.alg !== 'RS256' || !jwk) return '';
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    if (!(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64(sig), new TextEncoder().encode(h + '.' + p)))) return '';
    if (![].concat(body.aud).includes(env.CF_ACCESS_AUD) || body.iss !== 'https://' + env.CF_ACCESS_TEAM_DOMAIN || !(body.exp * 1000 > Date.now())) return '';
    return String(body.email || '').trim().toLowerCase();
  } catch { return ''; }
}

const json = (v, status = 200) => Response.json(v, { status, headers: { 'Cache-Control': 'no-store' } });
const same = (a, b) => a.length === b.length && [...a].every((c, i) => c === b[i]);

// Obermonteure get the ratings page only. Only code and styles are served to them, never the data snapshots.
const ASSET = /.(mjs|js|css|html|png|svg|ico|woff2?|gz|wasm)$/;
// Granted per person in the Mitarbeiter tool: voll (everything) or bewertung (ratings page only).
const grantedRole = async (env, email) => (await env.MA_DB?.prepare("SELECT role FROM app_access WHERE email = ? AND app = 'nachunternehmer'").bind(email).first().catch(() => null))?.role || '';

async function saveRating(request, env, email) {
  const text = await request.text();
  let body;
  try { body = text.length < 20_000 ? JSON.parse(text) : null; } catch { body = null; }
  if (!body) return json({ error: 'Ungültige Anfrage.' }, 400);
  for (let i = 0; i < 3; i++) {
    const { state } = await loadState(env.DB), { state: ratings, token } = await loadRow(env.DB, 'ratings');
    let next;
    try { next = setRating(ratings || {}, state || {}, String(body.id || ''), body.assessment, email, new Date().toISOString()); } catch (e) { return json({ error: e.message }, 400); }
    const r = await saveRow(env.DB, 'ratings', JSON.stringify(next), token, email);
    if (r.status === 200) return json({ ok: true });
    if (r.status !== 409) return json({ error: 'Nicht gespeichert.' }, r.status);
  }
  return json({ error: 'Gleichzeitig geändert. Bitte erneut speichern.' }, 409);
}

// Obermonteure may set or delete one week correction or Bonus/Abzug entry. Nothing else in the main state is touched.
async function saveWeekWork(request, env, email) {
  const text = await request.text();
  let body;
  try { body = text.length < 40_000 ? JSON.parse(text) : null; } catch { body = null; }
  if (!body || !['weekEdits', 'adjustments'].includes(body.kind) || typeof body.key !== 'string' || !/^aufmass-v4\|.{1,300}$/s.test(body.key)) return json({ error: 'Ungültige Anfrage.' }, 400);
  const value = body.value;
  if (value !== null && (typeof value !== 'object' || Array.isArray(value))) return json({ error: 'Ungültige Anfrage.' }, 400);
  for (let i = 0; i < 3; i++) {
    const { state, token } = await loadState(env.DB);
    if (!state) return json({ error: 'Keine Daten vorhanden.' }, 400);
    const bucket = { ...(state[body.kind] || {}) };
    if (value === null) delete bucket[body.key];
    else bucket[body.key] = body.kind === 'adjustments' ? { ...value, by: email, at: new Date().toISOString() } : value;
    const reviews = { ...(state.invoiceReviews || {}) };
    if (reviews[body.key]) reviews[body.key] = { ...reviews[body.key], needsRecheck: true };
    const r = await saveState(env.DB, JSON.stringify({ ...state, [body.kind]: bucket, invoiceReviews: reviews }), token, email);
    if (r.status === 200) return json({ ok: true });
    if (r.status !== 409) return json({ error: 'Nicht gespeichert.' }, r.status);
  }
  return json({ error: 'Gleichzeitig geändert. Bitte erneut speichern.' }, 409);
}

async function saveFlow(request, env, email) {
  const text = await request.text();
  let body;
  try { body = text.length < 2_000 ? JSON.parse(text) : null; } catch { body = null; }
  const payer = body?.kind === 'transfers' ? await payerName(env, email) : '';
  for (let i = 0; i < 3; i++) {
    const { state, token } = await loadRow(env.DB, 'flow');
    const next = applyFlow(state, body, payer);
    if (!next) return json({ error: 'Ungültige Anfrage.' }, 400);
    const r = await saveRow(env.DB, 'flow', JSON.stringify(next), token, email);
    if (r.status === 200) return json({ ok: true, flow: next });
    if (r.status !== 409) return json({ error: 'Nicht gespeichert.' }, r.status);
  }
  return json({ error: 'Gleichzeitig geändert. Bitte erneut versuchen.' }, 409);
}

async function saveRoster(request, env, email) {
  const text = await request.text();
  let body;
  try { body = text.length < 5_000 ? JSON.parse(text) : null; } catch { body = null; }
  if (!body) return json({ error: 'Ungültige Anfrage.' }, 400);
  for (let i = 0; i < 3; i++) {
    const { state, token } = await loadState(env.DB);
    if (!state) return json({ error: 'Keine Daten vorhanden.' }, 400);
    let next;
    try { next = addToRoster(state, body, crypto.randomUUID()); } catch (e) { return json({ error: e.message }, 400); }
    const data = JSON.stringify(next), r = await saveState(env.DB, data, token, email);
    if (r.status === 200) {
      await syncMaster(env.DB, data);
      const { state: ratings } = await loadRow(env.DB, 'ratings');
      return json({ ok: true, state: ratingsView(withRatings(next, ratings || {})) });
    }
    if (r.status !== 409) return json({ error: 'Nicht gespeichert.' }, r.status);
  }
  return json({ error: 'Gleichzeitig geändert. Bitte erneut speichern.' }, 409);
}

const foreignSite = (request) => {
  const site = request.headers.get('sec-fetch-site'), origin = request.headers.get('origin');
  return site ? site !== 'same-origin' && site !== 'none' : !!origin && origin !== new URL(request.url).origin;
};

// Single corrections from Datenqualität, without sending the whole state.
async function saveAlias(request, env, email) {
  const body = await request.json().catch(() => null);
  if (!body) return json({ error: 'Ungültige Anfrage.' }, 400);
  for (let i = 0; i < 3; i++) {
    const { state, token } = await loadState(env.DB);
    let next;
    try { next = applyFirmFix(state, body); } catch (e) { return json({ error: e.message }, 400); }
    const data = JSON.stringify(next), r = await saveState(env.DB, data, token, email);
    if (r.status === 200) { await syncMaster(env.DB, data); return json({ ok: true }); }
    if (r.status !== 409) return json({ error: 'Nicht gespeichert.' }, r.status);
  }
  return json({ error: 'Gleichzeitig geändert. Bitte erneut speichern.' }, 409);
}

export const officeAccess = async (env, email) => (await grantedRole(env, email)) === 'voll';

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    const login = await accessEmail(request, env);
    let email = '', role = '';
    if (login) {
      const granted = await grantedRole(env, login);
      if (granted === 'voll') { email = login; role = 'full'; }
      else if (granted === 'bewertung') { email = login; role = 'ratings'; }
    } else if (env.DEV_IDENTITY === '1') { email = 'dev@localhost'; role = env.DEV_ROLE === 'ratings' ? 'ratings' : 'full'; }
    if (!path.startsWith('/api/')) {
      if (!email) return new Response('Bitte anmelden.', { status: 401 });
      if (role === 'ratings' && path !== '/' && !ASSET.test(path)) return new Response('Kein Zugriff.', { status: 403 });
      return env.ASSETS.fetch(request);
    }

    const bearer = (request.headers.get('authorization') || '').replace(/^Bearer /, '');
    const reader = !!env.NU_READ_TOKEN && same(bearer, env.NU_READ_TOKEN);

    if (path === '/api/directory' && request.method === 'GET' && (role === 'full' || reader)) {
      return json(directory((await loadState(env.DB)).state || {}));
    }
    if (!email) return json({ error: 'Bitte anmelden.' }, 401);
    if (request.method !== 'GET' && foreignSite(request)) return json({ error: 'Anfrage von einer fremden Seite abgelehnt.' }, 403);

    if (path === '/api/ratings' && request.method === 'PUT') return saveRating(request, env, email);
    if (path === '/api/roster' && request.method === 'POST') return saveRoster(request, env, email);
    if (path === '/api/week-work' && request.method === 'POST') return saveWeekWork(request, env, email);
    if (path === '/api/flow' && request.method === 'POST' && role === 'full') return saveFlow(request, env, email);
    // Projects come live from the Einteilung; the static snapshot is only the fallback.
    if (path === '/api/plan-projects' && request.method === 'GET') {
      const rows = env.PLAN ? (await env.PLAN.prepare('SELECT id, name, project_number, address, archived_at FROM projects ORDER BY name').all().catch(() => ({ results: [] }))).results : [];
      return json({ source: 'montageplanung', fetchedAt: new Date().toISOString(), projects: rows });
    }

    // Subcontractor hours, revenue and cost read straight from the Aufmass database; the static file is only the fallback.
    if (path === '/api/aufmass-nu' && request.method === 'GET') {
      try { return json(await loadExport(env)); } catch (e) { return json({ error: 'Aufmaßdaten nicht lesbar.' }, 502); }
    }

    if (role !== 'full') {
      if (path === '/api/state' && request.method === 'GET') {
        const { state } = await loadState(env.DB), { state: ratings } = await loadRow(env.DB, 'ratings');
        return json({ mode: 'ratings', state: ratingsView(withRatings(state, ratings || {})), token: '' });
      }
      return json({ error: 'Kein Zugriff.' }, 403);
    }

    if (path === '/api/firm-alias' && request.method === 'POST') return saveAlias(request, env, email);

    if (path === '/api/state') {
      if (request.method === 'GET') {
        const { state, token } = await loadState(env.DB), { state: ratings } = await loadRow(env.DB, 'ratings');
        const { state: flow } = await loadRow(env.DB, 'flow');
        return json({ mode: 'full', state: withRatings(state, ratings || {}), token, flow: flow || { sheets: {}, transfers: {} }, canTransfer: !!await payerName(env, email), userName: await payerName(env, email) });
      }
      if (request.method === 'PUT') {
        const text = await request.text();
        const r = await saveState(env.DB, text, request.headers.get('if-match') || '', email);
        if (r.status === 200) await syncMaster(env.DB, text);
        return json(r, r.status);
      }
    }
    const m = path.match(/^\/api\/files\/([\w-]{1,80})$/);
    if (m) {
      const key = m[1];
      if (request.method === 'PUT') {
        await env.BUCKET.put(key, request.body, { httpMetadata: { contentType: request.headers.get('content-type') || 'application/octet-stream' } });
        return json({ ok: true });
      }
      if (request.method === 'GET') {
        const o = await env.BUCKET.get(key);
        if (!o) return json({ error: 'Nicht gefunden.' }, 404);
        const type = o.httpMetadata?.contentType || 'application/octet-stream';
        // Only PDFs and pictures open in the browser; anything else, HTML included, is downloaded.
        const shown = /^(application\/pdf|image\/(png|jpe?g|gif|webp))$/i.test(type);
        return new Response(o.body, { headers: { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...(shown ? {} : { 'Content-Disposition': 'attachment' }) } });
      }
      if (request.method === 'DELETE') { await env.BUCKET.delete(key); return json({ ok: true }); }
    }
    return json({ error: 'Nicht gefunden.' }, 404);
  },
};
