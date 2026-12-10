import test from 'node:test';
import assert from 'node:assert/strict';
import { noAccess, planerPage } from '../src/view.js';

const LINK = '<a class="out" href="/cdn-cgi/access/logout">Abmelden</a>';

test('Kopfzeile enthält den Abmelden-Link (Cloudflare Access Logout)', () => {
  assert.ok(noAccess('a@b.de').includes(LINK));
  const html = planerPage({ name: 'Paula Planer', from: '2026-12-02', tiles: [], plan: [], requests: 0, noEmail: 0, nu: null, aufmass: null, urls: {} });
  assert.ok(html.includes(LINK));
  assert.match(html, /<header class="dh">.*Abmelden<\/a><\/header>/s);
});
