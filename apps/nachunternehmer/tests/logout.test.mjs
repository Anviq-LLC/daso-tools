import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('Die Kopfzeile (voll und Obermonteur, gleiche Oberfläche) enthält den Abmelden-Link', () => {
  const src = readFileSync(new URL('../dist/app.js', import.meta.url), 'utf8');
  const headers = src.match(/<header class="apptop">[\s\S]*?<\/header>/g) || [];
  assert.equal(headers.length, 1);
  for (const h of headers) assert.ok(h.includes('<a class="logout" href="/cdn-cgi/access/logout">Abmelden</a>'));
});
