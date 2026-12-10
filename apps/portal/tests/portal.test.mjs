import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import worker, { render } from '../src/worker.js';
import { resolveRole, tilesFor, toolUrls } from '../src/roles.js';

// Minimal D1 look-alike on top of node:sqlite.
function d1(sql) {
  const db = new DatabaseSync(':memory:');
  db.exec(sql);
  const stmt = (q, args = []) => ({
    bind: (...a) => stmt(q, a),
    first: async () => db.prepare(q).get(...args) ?? null,
    all: async () => ({ results: db.prepare(q).all(...args) }),
  });
  return { prepare: (q) => stmt(q) };
}

const PLAN = () => d1(`
  CREATE TABLE users (id TEXT, email TEXT, name TEXT, access_role TEXT, resource_id TEXT);
  CREATE TABLE projects (id TEXT, name TEXT, address TEXT, customer_id TEXT);
  CREATE TABLE resources (id TEXT, name TEXT, archived_at TEXT);
  CREATE TABLE contacts (customer_id TEXT, name TEXT, role TEXT, phone TEXT, mobile TEXT);
  CREATE TABLE documents (project_id TEXT, name TEXT, created TEXT);
  CREATE TABLE punches (resource_id TEXT, started TEXT, ended TEXT);
  INSERT INTO resources VALUES ('r2','Max Monteur',NULL),('r3','Olaf Ober',NULL);
  INSERT INTO contacts VALUES ('c1','Frau Bauleitung','Bauleitung','','0171 1234');
  INSERT INTO documents VALUES ('p1','Lageplan.pdf','2026-11-01');
  INSERT INTO punches VALUES ('r2','2026-12-02T06:00:00Z',NULL);
  CREATE TABLE assignments (id TEXT, resource_id TEXT, project_id TEXT, day TEXT, assignment_type TEXT DEFAULT 'project');
  INSERT INTO users VALUES ('u1','plan@dasoluft.com','Paula Planer','planer',NULL),
    ('u2','monti@dasoluft.com','Max Monteur','monteur','r2'),
    ('u3','ober@dasoluft.com','Olaf Ober','obermonteur','r3');
  INSERT INTO projects VALUES ('p1','Schule Nord','Hauptstr. 1, Köln','c1');
  INSERT INTO assignments VALUES ('a1','r2','p1','2026-12-02','project'),('a2','r2','p1','2026-12-04','project'),
    ('a3','r2',NULL,'2026-12-03','vacation'),('a4','r2','p1','2026-12-20','project'),('a5','r3','p1','2026-12-02','project'),('a6','r2','p1','2026-11-27','project');
`);
const MA = () => d1(`
  CREATE TABLE employees (id TEXT, name TEXT, role TEXT, email TEXT, archived_at TEXT);
  CREATE TABLE punches (id TEXT, employee_id TEXT, started TEXT, ended TEXT);
  CREATE TABLE absences (employee_id TEXT, day TEXT, type TEXT, label TEXT);
  CREATE TABLE vacation_requests (id TEXT, employee_id TEXT, start_day TEXT, end_day TEXT, status TEXT);
  INSERT INTO employees VALUES ('r2','Max Monteur','Monteur','monti@dasoluft.com',NULL),
    ('e5','Berta Büro','Büro','berta@dasoluft.com',NULL),
    ('e6','Gerd Geschäftsführer','Geschäftsführer','gf@dasoluft.com',NULL),
    ('e7','Alt Archiv','Büro','alt@dasoluft.com','2026-01-01'),
    ('e8','Ohne Mail','Helfer',NULL,NULL),('e9','Leer Mail','Helfer','  ',NULL);
  CREATE TABLE app_access (email TEXT, app TEXT);
  INSERT INTO app_access VALUES ('monti@dasoluft.com','portal'),('monti@dasoluft.com','einteilung'),('ober@dasoluft.com','portal'),('ober@dasoluft.com','einteilung'),('ober@dasoluft.com','aufmass'),('ober@dasoluft.com','nachunternehmer'),('plan@dasoluft.com','portal'),('plan@dasoluft.com','einteilung'),('plan@dasoluft.com','aufmass'),('plan@dasoluft.com','nachunternehmer'),('plan@dasoluft.com','mitarbeiter'),('plan@dasoluft.com','lohn'),('plan@dasoluft.com','rechnung'),('plan@dasoluft.com','dashboard'),('plan@dasoluft.com','datenqualitaet'),('berta@dasoluft.com','portal'),('berta@dasoluft.com','mitarbeiter'),('berta@dasoluft.com','einteilung'),('berta@dasoluft.com','rechnung'),('gf@dasoluft.com','portal'),('gf@dasoluft.com','dashboard'),('gf@dasoluft.com','einteilung'),('gf@dasoluft.com','aufmass'),('gf@dasoluft.com','nachunternehmer'),('gf@dasoluft.com','mitarbeiter'),('gf@dasoluft.com','lohn'),('gf@dasoluft.com','rechnung');
  INSERT INTO punches VALUES ('x','e5','2026-12-02T06:30:00Z',NULL);
  INSERT INTO absences VALUES ('r2','2026-12-10','sick',''),('r2','2026-12-11','other','Seminar');
  INSERT INTO vacation_requests VALUES ('v1','r2','2026-12-22','2026-12-24','pending'),('v2','r2','2026-01-05','2026-01-06','approved'),('v3','e5','2026-12-28','2026-12-30','pending');
`);
const NU = () => d1(`
  CREATE TABLE nu_firms(id TEXT, name TEXT, archived INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE nu_teams(id TEXT, company_id TEXT, name TEXT);
  INSERT INTO nu_firms VALUES ('f1','A',0),('f2','B',0),('f3','Alt',1);
  INSERT INTO nu_teams VALUES ('t1','f1','x'),('t2','f1','y'),('t3','f2','z'),('t4','f3','alt');
`);
const AUF = () => d1(`
  CREATE TABLE records (id TEXT, kind TEXT, project_id TEXT, data TEXT, updated_at TEXT);
  INSERT INTO records VALUES ('r1','report','p','{"state":"draft","createdAt":"2026-12-02T05:00:00Z"}',''),
    ('r2','report','p','{"state":"ready","createdAt":"2026-12-02T06:00:00Z"}',''),
    ('r3','report','p','{"state":"draft","createdAt":"2026-11-30T06:00:00Z"}',''),
    ('r4','project','p','{"state":"draft"}','');
`);
const env = (extra = {}) => ({ PLAN: PLAN(), MA_DB: MA(), NU_DB: NU(), AUFMASS_DB: AUF(), ...extra });
const NOW = new Date('2026-12-02T08:00:00Z');
const page = async (e, email) => { const r = await render(e, email, NOW); return { status: r.status, html: await r.text() }; };

test('roles: Planer > GF > Büro > Obermonteur > Monteur, unknown gets nothing', () => {
  assert.equal(resolveRole({ email: 'a', planUser: { access_role: 'planer' }, employee: { role: 'Büro' } }), 'planer');
  assert.equal(resolveRole({ email: 'a', planUser: { access_role: 'monteur' }, employee: { role: 'Geschäftsführung' } }), 'gf');
  assert.equal(resolveRole({ email: 'a@x', planUser: null, employee: null, gfEmails: 'A@X' }), 'gf');
  assert.equal(resolveRole({ email: 'a', planUser: { access_role: 'obermonteur' }, employee: { role: 'Verwaltung' } }), 'buero');
  assert.equal(resolveRole({ email: 'a', planUser: { access_role: 'obermonteur' }, employee: null }), 'obermonteur');
  assert.equal(resolveRole({ email: 'a', planUser: { access_role: 'monteur' }, employee: null }), 'monteur');
  assert.equal(resolveRole({ email: 'a', planUser: null, employee: { role: 'Obermonteur' } }), 'obermonteur');
  assert.equal(resolveRole({ email: 'a', planUser: null, employee: { role: 'Helfer' } }), 'monteur');
  assert.equal(resolveRole({ email: 'a', planUser: null, employee: null }), null);
  assert.equal(resolveRole({ email: 'a', planUser: { access_role: 'sonstwas' }, employee: null }), null);
});

test('tiles per role, with workers.dev links and overrides', () => {
  const keys = (r) => tilesFor(r, {}).map((t) => t.key);
  assert.deepEqual(keys('monteur'), ['einteilung']);
  assert.deepEqual(keys('obermonteur'), ['einteilung', 'aufmass', 'nachunternehmer']);
  assert.ok(!keys('monteur').includes('lohn') && !keys('obermonteur').includes('lohn') && !keys('buero').includes('dashboard'));
  assert.ok(keys('gf').includes('dashboard') && keys('gf').includes('lohn'));
  assert.deepEqual(keys('planer'), ['einteilung', 'aufmass', 'nachunternehmer', 'mitarbeiter', 'lohn', 'rechnung', 'dashboard', 'datenqualitaet']);
  assert.ok(keys('buero').includes('rechnung') && keys('gf').includes('rechnung') && !keys('obermonteur').includes('rechnung'));
  for (const r of ['monteur', 'obermonteur', 'buero', 'gf']) assert.ok(!keys(r).includes('datenqualitaet'), r);
  assert.equal(toolUrls({}).datenqualitaet, 'https://daso-datenqualitaet.dasoluft.workers.dev');
  assert.equal(toolUrls({ PORTAL_URLS: '{"datenqualitaet":"https://dq.example.com"}' }).datenqualitaet, 'https://dq.example.com');
  assert.equal(toolUrls({}).dashboard, 'https://daso-admin-dashboard.dasoluft.workers.dev');
  assert.equal(toolUrls({}).aufmass, 'https://daso-aufmasstool.dasoluft.workers.dev');
  const o = toolUrls({ PORTAL_URLS: '{"lohn":"https://lohn.dasoluft.com/","aufmass":"javascript:x","nope":"https://x"}' });
  assert.equal(o.lohn, 'https://lohn.dasoluft.com');
  assert.equal(o.aufmass, 'https://daso-aufmasstool.dasoluft.workers.dev');
  assert.equal(toolUrls({ PORTAL_URLS: '{kaputt' }).lohn, 'https://daso-lohntool.dasoluft.workers.dev');
});

test('Monteur sees own Einteilung of the next 7 days and own leave, not others', async () => {
  const { status, html } = await page(env(), 'MONTI@dasoluft.com'.toLowerCase());
  assert.equal(status, 200);
  assert.match(html, /Hallo Max/);
  assert.match(html, /Schule Nord/);
  assert.match(html, /Urlaub<\/b>/, 'vacation assignment shown by type');
  assert.equal((html.split('Meine Einteilung')[1].match(/Hauptstr\. 1/g) || []).length, 2, 'two project days inside the window, the one on the 20th and the past one are out');
  assert.match(html, /Seminar/);
  assert.match(html, /Offen/);
  assert.doesNotMatch(html, /daso-aufmasstool|daso-lohntool|daso-admin-dashboard|Anwesenheit<|Zu erledigen/);
});

test('Obermonteur gets the Nachunternehmer tile', async () => {
  const { html } = await page(env(), 'ober@dasoluft.com');
  assert.match(html, /Obermonteur/);
  assert.match(html, /daso-nachunternehmer\.dasoluft\.workers\.dev/);
  assert.doesNotMatch(html, /daso-lohntool/);
});

test('Büro sees punch status, pending requests and Rechnungen, archived staff has no access', async () => {
  const { html } = await page(env(), 'berta@dasoluft.com');
  assert.match(html, /<iframe title="Stempeluhr" src="[^"]*mitarbeiter[^"]*embed=stempeluhr"/);
  assert.match(html, /Offene Urlaubsanträge<\/b><span class="pill ">2</);
  assert.match(html, /daso-rechnungstool/);
  assert.match(html, /ohne E-Mail-Adresse<\/b><span class="pill ">2</);
  assert.match(html, /class="cardlink" href="https:\/\/daso-mitarbeiter/);
  assert.equal((await page(env(), 'alt@dasoluft.com')).status, 403);
});

test('tiles are exactly the apps granted to the person', async () => {
  const LOHN_DB = d1("CREATE TABLE roles (email TEXT, role TEXT)");
  const { html } = await page(env({ LOHN_DB }), 'berta@dasoluft.com');
  assert.match(html, /daso-mitarbeiter/);
  assert.doesNotMatch(html, /daso-lohntool|daso-aufmasstool|daso-nachunternehmer/);
});

test('Geschäftsführung gets Dashboard and Lohn but no personal Einteilung block', async () => {
  const { html } = await page(env(), 'gf@dasoluft.com');
  assert.match(html, /Geschäftsführung/);
  assert.match(html, /daso-admin-dashboard/);
  assert.match(html, /daso-lohntool/);
  assert.doesNotMatch(html, /Meine Einteilung/);
  assert.match(html, /Offene Urlaubsanträge/);
  assert.match(html, /ohne E-Mail-Adresse<\/b>/);
});

test('Planer sees all tiles and read-only summary cards', async () => {
  const { html } = await page(env(), 'plan@dasoluft.com');
  assert.match(html, /Hallo Paula/);
  for (const h of ['daso-montageplanung', 'daso-aufmasstool', 'daso-nachunternehmer', 'daso-mitarbeiter', 'daso-lohntool', 'daso-admin-dashboard', 'daso-datenqualitaet']) assert.match(html, new RegExp(h + '\\.dasoluft\\.workers\\.dev'), h);
  assert.match(html, /Schule Nord<\/span><span class="pill">heute 2<\/span> <span class="pill">Woche 3</, 'Mo 30.11. - So 06.12.: a1, a2 of r2 plus a5 of r3; a3 is vacation');
  assert.match(html, /<em>2<\/em> offene Urlaubsanträge/);
  assert.match(html, /<em>2<\/em> ohne E-Mail-Adresse/);
  assert.match(html, /<em>2<\/em> aktive Firmen/);
  assert.match(html, /<em>3<\/em> Teams/);
  assert.match(html, /<em>2<\/em> Berichte im Entwurf/);
  assert.match(html, /<em>2<\/em> heute erstellt/);
  assert.doesNotMatch(html, /iframe|Meine Einteilung/);
});

test('Datenqualität tile and summary cards stay Planer only', async () => {
  for (const m of ['monti@dasoluft.com', 'ober@dasoluft.com', 'berta@dasoluft.com', 'gf@dasoluft.com']) {
    const { html } = await page(env(), m);
    assert.doesNotMatch(html, /datenqualitaet|Einsätze nach Projekt|aktive Firmen/, m);
  }
});

test('a failing query leaves only its Planer card empty', async () => {
  const broken = { prepare: () => ({ bind() { return this; }, first: async () => { throw new Error('x'); }, all: async () => { throw new Error('x'); } }) };
  const { status, html } = await page(env({ NU_DB: broken, AUFMASS_DB: broken }), 'plan@dasoluft.com');
  assert.equal(status, 200);
  assert.equal((html.match(/Keine Daten verfügbar/g) || []).length, 2);
  assert.match(html, /Schule Nord/);
  assert.match(html, /<em>2<\/em> ohne E-Mail-Adresse/);
  const none = await page({ PLAN: env().PLAN, MA_DB: env().MA_DB }, 'plan@dasoluft.com');
  assert.equal(none.status, 200);
  assert.equal((none.html.match(/Keine Daten verfügbar/g) || []).length, 2, 'unbound DBs leave their cards empty');
});

test('unknown email gets a friendly Kein Zugriff page', async () => {
  const { status, html } = await page(env(), 'fremd@example.com<script>');
  assert.equal(status, 403);
  assert.match(html, /Kein Zugriff/);
  assert.doesNotMatch(html, /<script>/);
});

test('a database failure does not break the page', async () => {
  const broken = { prepare: () => ({ bind() { return this; }, first: async () => { throw new Error('x'); }, all: async () => { throw new Error('x'); } }) };
  assert.equal((await page({ PLAN: broken, MA_DB: broken }, 'monti@dasoluft.com')).status, 403);
  const e = env(); e.PLAN = { prepare: (q) => (/FROM users/.test(q) ? PLAN().prepare(q) : broken.prepare(q)) };
  const { status, html } = await page(e, 'monti@dasoluft.com');
  assert.equal(status, 200);
  assert.match(html, /nicht eingeteilt/);
});

test('no verified login means 401, writes are refused, assets pass through', async () => {
  const e = { ...env(), ASSETS: { fetch: async () => new Response('png') } };
  assert.equal((await worker.fetch(new Request('https://p/'), e)).status, 401);
  assert.equal((await worker.fetch(new Request('https://p/', { headers: { 'cf-access-jwt-assertion': 'a.b.c' } }), { ...e, CF_ACCESS_TEAM_DOMAIN: 't', CF_ACCESS_AUD: 'a' })).status, 401);
  assert.equal((await worker.fetch(new Request('https://p/', { method: 'POST' }), e)).status, 404);
  assert.equal(await (await worker.fetch(new Request('https://p/daso-logo.png'), e)).text(), 'png');
  assert.equal((await worker.fetch(new Request('https://p/', { headers: {} }), { ...e, DEV_EMAIL: 'monti@dasoluft.com' })).status, 200);
});

test('Monteur sieht Baustelle, Team, Ansprechpartner und was noch offen ist', async () => {
  const { html } = await page(env(), 'monti@dasoluft.com');
  assert.match(html, /Heute auf der Baustelle/);
  assert.match(html, /Schule Nord/);
  assert.match(html, /maps\/search/);
  assert.match(html, /Team<\/dt><dd>Olaf Ober/);
  assert.match(html, /tel:01711234/);
  assert.match(html, /Lageplan\.pdf/);
  assert.match(html, /Kein Stempeln am/, 'Einsatztag ohne Stempeln wird gemeldet');
  assert.match(html, /<iframe title="Stempeluhr" src="[^"]+\/embed\/stempeluhr"/);
});
