import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('Kopfzeile enthält den Abmelden-Link (Cloudflare Access Logout)', () => {
  const html = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
  const header = html.match(/<header[\s\S]*?<\/header>/)[0];
  assert.ok(header.includes('<a class="logout" href="/cdn-cgi/access/logout">Abmelden</a>'));
});
