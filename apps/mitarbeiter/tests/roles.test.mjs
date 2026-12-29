import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Miniflare } from 'miniflare';
import { as, accessBindings } from './access.mjs';
import { cleanAccessRole, findLogin, roleGuard, suggestAccess } from '../src/roles.js';
import { resolveRole } from '../../portal/src/roles.js';

test('only the four known access roles are accepted', () => {
  for (const r of ['planer', 'obermonteur', 'monteur', 'buchhaltung']) assert.equal(cleanAccessRole(r), r);
  assert.equal(cleanAccessRole(' Planer '), 'planer');
  for (const bad of ['', 'admin', 'Büro', undefined, null, 'planer;drop']) assert.throws(() => cleanAccessRole(bad), /Ungültige Zugriffsrolle/);
  assert.equal(suggestAccess('Obermonteur'), 'obermonteur');
  assert.equal(suggestAccess('Büro'), 'monteur');
});

test('a login is found by employee id first, then by an unlinked row with the same email', () => {
  const users = [{ id: 'u1', email: 'a@x.test', resource_id: 'ea' }, { id: 'u2', email: 'b@x.test', resource_id: null }, { id: 'u3', email: 'c@x.test', resource_id: 'other' }];
  assert.equal(findLogin(users, { id: 'ea', email: 'zzz@x.test' }).user.id, 'u1');
  assert.equal(findLogin(users, { id: 'eb', email: 'B@x.test' }).user.id, 'u2');
  assert.deepEqual(findLogin(users, { id: 'ec', email: 'c@x.test' }), { user: null, conflict: true });
  assert.deepEqual(findLogin(users, { id: 'ed', email: 'd@x.test' }), { user: null, conflict: false });
});

test('guard: no email, archived and self-demotion are refused', () => {
  const ok = { actorEmail: 'p@x.test', target: { email: 'm@x.test' }, current: 'monteur', next: 'obermonteur' };
  assert.equal(roleGuard(ok), null);
  assert.equal(roleGuard({ ...ok, target: { email: null } })[0], 400);
  assert.equal(roleGuard({ ...ok, target: { email: 'm@x.test', archived_at: 'x' } })[0], 409);
  assert.equal(roleGuard({ ...ok, actorEmail: 'M@x.test', current: 'planer', next: 'monteur' })[0], 400);
  assert.equal(roleGuard({ ...ok, actorEmail: 'm@x.test', current: 'planer', next: 'planer' }), null);
});

const root = fileURLToPath(new URL('..', import.meta.url));
const modules = await Promise.all(['worker', 'auth', 'employees', 'office', 'roles', 'app-access', 'cf-access', 'secret'].map(async (n) => ({ type: 'ESModule', path: `src/${n}.js`, contents: await readFile(`${root}src/${n}.js`, 'utf8') })));
const mf = new Miniflare({
  modules,
  compatibilityDate: '2026-05-15',
  bindings: { ...accessBindings, MA_ALLOWED_EMAILS: 'boss@example.test' },
  d1Databases: ['DB', 'PLAN'],
});
const db = await mf.getD1Database('DB');
const plan = await mf.getD1Database('PLAN');
for (const f of (await readdir(root + 'migrations')).sort()) {
  for (const s of (await readFile(root + 'migrations/' + f, 'utf8')).split(';')) if (s.trim()) await db.prepare(s.trim()).run();
}
// The columns of the Einteilung users table that matter here.
// Like the real schema: users.resource_id is a foreign key to resources, and office staff have no resource row.
await plan.prepare('CREATE TABLE resources (id TEXT PRIMARY KEY)').run();
await plan.prepare('CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT NOT NULL, name TEXT NOT NULL DEFAULT "", access_role TEXT NOT NULL DEFAULT "monteur", resource_id TEXT REFERENCES resources(id))').run();
for (const id of ['p1', 'p2', 'm1', 'm2']) await plan.prepare('INSERT INTO resources (id) VALUES (?)').bind(id).run();
await plan.prepare('CREATE UNIQUE INDEX user_email ON users (email)').run();
await plan.prepare('CREATE UNIQUE INDEX user_resource ON users (resource_id)').run();

const emp = async (id, name, role, email, archived) => { await db.prepare('INSERT INTO employees (id, name, role, email, archived_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').bind(id, name, role, email, archived || null, 'x').run(); if (email) await db.prepare("INSERT OR IGNORE INTO app_access (email, app, role, granted_at) VALUES (?, 'mitarbeiter', 'mitarbeiter', 'x')").bind(email).run(); };
const login = (id, email, role, rid) => plan.prepare('INSERT INTO users (id, email, name, access_role, resource_id) VALUES (?, ?, ?, ?, ?)').bind(id, email, email, role, rid).run();
await emp('p1', 'Paula Planer', 'Büro', 'paula@example.test');
await emp('p2', 'Peter Planer', 'Büro', 'peter@example.test');
await emp('m1', 'Max Monteur', 'Monteur', 'max@example.test');
await emp('m2', 'Mia Neu', 'Obermonteur', 'mia@example.test');
await emp('m3', 'Ohne Mail', 'Monteur', null);
await emp('m4', 'Alt Archiv', 'Monteur', 'alt@example.test', '2026-01-01');
await emp('o1', 'Berta Büro', 'Büro', 'berta@example.test');
await db.prepare("UPDATE app_access SET role = 'admin' WHERE email IN ('paula@example.test', 'peter@example.test')").run();
await login('u-p1', 'paula@example.test', 'planer', 'p1');
await login('u-p2', 'peter@example.test', 'planer', 'p2');
await login('u-m1', 'max@example.test', 'monteur', 'm1');

const call = async (who, path, body) => {
  const res = await mf.dispatchFetch('http://t' + path, { method: body === undefined ? 'GET' : 'POST', headers: { ...(who ? await as(who) : {}), 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const roleOf = async (email) => (await plan.prepare('SELECT access_role AS r FROM users WHERE email = ?').bind(email).first())?.r ?? null;
const audit = async () => (await db.prepare('SELECT * FROM audit_log ORDER BY at, rowid').all()).results;

test('non-admins get 403 on every role endpoint and never see roles', async () => {
  for (const who of ['max@example.test', 'mia@example.test', 'stranger@example.test']) {
    assert.ok([403].includes((await call(who, '/api/employees/access', { id: 'm1', accessRole: 'planer' })).status), who);
    assert.equal((await call(who, '/api/employees')).status, 403, who);
    assert.equal((await call(who, '/api/employees/audit')).status, 403, who);
  }
  assert.equal(await roleOf('max@example.test'), 'monteur');
  assert.equal((await audit()).length, 0);
});

test('admins see the access role per employee', async () => {
  const view = (await call('boss@example.test', '/api/employees')).body;
  const by = Object.fromEntries(view.employees.map((e) => [e.id, e.access]));
  assert.equal(view.accessAvailable, true);
  assert.deepEqual([by.p1, by.m1, by.m2], ['planer', 'monteur', null]);
});

test('role change: validated, written to the Einteilung and audited', async () => {
  assert.equal((await call('paula@example.test', '/api/employees/access', { id: 'm1', accessRole: 'chef' })).status, 400);
  assert.equal((await call('paula@example.test', '/api/employees/access', { id: 'nope', accessRole: 'monteur' })).status, 404);
  const r = await call('paula@example.test', '/api/employees/access', { id: 'm1', accessRole: 'obermonteur' });
  assert.equal(r.status, 200);
  assert.equal(await roleOf('max@example.test'), 'obermonteur');
  const [entry] = await audit();
  assert.deepEqual([entry.actor, entry.action, entry.employee_id, entry.old_value, entry.new_value], ['paula@example.test', 'access_role', 'm1', 'monteur', 'obermonteur']);
  assert.equal((await call('boss@example.test', '/api/employees/audit')).body.entries.length, 1);
  // setting the same role again changes and logs nothing
  assert.equal((await call('paula@example.test', '/api/employees/access', { id: 'm1', accessRole: 'obermonteur' })).status, 200);
  assert.equal((await audit()).length, 1);
});

test('office staff without a planning resource still get a login, just not linked', async () => {
  assert.equal((await call('boss@example.test', '/api/employees/access', { id: 'o1', accessRole: 'monteur' })).status, 200);
  const row = await plan.prepare('SELECT * FROM users WHERE email = ?').bind('berta@example.test').first();
  assert.deepEqual([row.access_role, row.resource_id], ['monteur', null]);
  assert.equal((await call('boss@example.test', '/api/employees/access', { id: 'o1', accessRole: 'obermonteur' })).status, 200);
  assert.equal(await roleOf('berta@example.test'), 'obermonteur');
});

test('an employee with an email but no login gets a users row linked to the employee id', async () => {
  assert.equal(await roleOf('mia@example.test'), null);
  assert.equal((await call('boss@example.test', '/api/employees/access', { id: 'm2', accessRole: 'obermonteur' })).status, 200);
  const row = await plan.prepare('SELECT * FROM users WHERE email = ?').bind('mia@example.test').first();
  assert.deepEqual([row.access_role, row.resource_id, row.name], ['obermonteur', 'm2', 'Mia Neu']);
  assert.equal((await audit()).at(-1).action, 'access_created');
});

test('no email, archived people and foreign logins are refused', async () => {
  assert.equal((await call('boss@example.test', '/api/employees/access', { id: 'm3', accessRole: 'monteur' })).status, 400);
  assert.equal((await call('boss@example.test', '/api/employees/access', { id: 'm4', accessRole: 'monteur' })).status, 409);
  // m3 gets an email that a login of somebody else already uses (case-insensitive match).
  await db.prepare("UPDATE employees SET email = 'Dup@example.test' WHERE id = 'm3'").run();
  await plan.prepare("INSERT INTO resources (id) VALUES ('someone-else')").run();
  await login('u-dup', 'dup@example.test', 'monteur', 'someone-else');
  assert.equal((await call('boss@example.test', '/api/employees/access', { id: 'm3', accessRole: 'obermonteur' })).status, 409);
});

test('an admin cannot demote themselves, but may change their own non-Planer data', async () => {
  const r = await call('paula@example.test', '/api/employees/access', { id: 'p1', accessRole: 'monteur' });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /eigene Planer-Rolle/);
  assert.equal(await roleOf('paula@example.test'), 'planer');
});

test('the last Planer can never be removed, not even by a listed admin', async () => {
  const before = (await audit()).length;
  assert.equal((await call('boss@example.test', '/api/employees/access', { id: 'p2', accessRole: 'monteur' })).status, 200, 'two planers: one may go');
  assert.equal(await roleOf('peter@example.test'), 'monteur');
  const last = await call('boss@example.test', '/api/employees/access', { id: 'p1', accessRole: 'obermonteur' });
  assert.equal(last.status, 409);
  assert.match(last.body.error, /letzte Planer/);
  assert.equal(await roleOf('paula@example.test'), 'planer');
  assert.equal((await audit()).length, before + 1, 'a refused change is not logged as done');
  await plan.prepare("UPDATE users SET access_role = 'planer' WHERE email = 'peter@example.test'").run();
});

test('the role change is what the other tools read: Nachunternehmer isObermonteur and Portal role', async () => {
  const isObermonteur = async (email) => !!(await plan.prepare("SELECT 1 AS ok FROM users WHERE lower(email) = ? AND access_role = 'obermonteur'").bind(email).first());
  const portal = async (email, employee) => resolveRole({ email, planUser: await plan.prepare('SELECT id, email, name, access_role, resource_id FROM users WHERE lower(email) = ?').bind(email).first(), employee });
  const max = { role: 'Monteur' };
  assert.equal(await isObermonteur('max@example.test'), true, 'set to Obermonteur earlier in this file');
  assert.equal(await portal('max@example.test', max), 'obermonteur');
  assert.equal((await call('boss@example.test', '/api/employees/access', { id: 'm1', accessRole: 'monteur' })).status, 200);
  assert.equal(await isObermonteur('max@example.test'), false);
  assert.equal(await portal('max@example.test', max), 'monteur');
  assert.equal((await call('boss@example.test', '/api/employees/access', { id: 'm1', accessRole: 'planer' })).status, 200);
  assert.equal(await portal('max@example.test', max), 'planer');
  await call('boss@example.test', '/api/employees/access', { id: 'm1', accessRole: 'monteur' });
});

test('a role sets every app grant at once and keeps the Einteilung role in step', async () => {
  const grantsOf = async () => (await db.prepare("SELECT app, role FROM app_access WHERE email = 'max@example.test' ORDER BY app").all()).results.map((r) => r.app + ':' + r.role).join(',');
  assert.equal((await call('boss@example.test', '/api/access/role', { id: 'm1', role: 'obermonteur' })).status, 200);
  assert.equal(await grantsOf(), 'aufmass:,einteilung:obermonteur,mitarbeiter:mitarbeiter,nachunternehmer:bewertung,portal:');
  assert.equal(await roleOf('max@example.test'), 'obermonteur');
  assert.equal((await call('boss@example.test', '/api/access/role', { id: 'm1', role: 'nope' })).status, 400);
  assert.equal((await call('boss@example.test', '/api/access/role', { id: 'm1', role: '' })).status, 200);
  assert.equal(await grantsOf(), '');
  assert.equal((await call('boss@example.test', '/api/access/role', { id: 'm4', role: 'monteur' })).status, 409, 'archived people cannot be granted access');
  await call('boss@example.test', '/api/access/role', { id: 'm1', role: 'monteur' });
});

test.after(() => mf.dispose());

test('a changed email address keeps the access rights and the Einteilung login', async () => {
  const grants = async (email) => (await db.prepare('SELECT app, role FROM app_access WHERE email = ? ORDER BY app').bind(email).all()).results;
  const before = await grants('max@example.test');
  assert.ok(before.length);
  const res = await call('paula@example.test', '/api/employees', { id: 'm1', name: 'Max Monteur', role: 'Monteur', email: 'max.neu@dasoluft.com' });
  assert.equal(res.status, 200);
  assert.deepEqual(await grants('max.neu@dasoluft.com'), before);
  assert.deepEqual(await grants('max@example.test'), []);
  assert.equal(await roleOf('max.neu@dasoluft.com'), 'monteur');
});
