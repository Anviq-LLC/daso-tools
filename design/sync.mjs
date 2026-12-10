import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Workers Builds only sees one app folder, so the shared tokens are copied into each app and committed.
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const targets = [
  'apps/nachunternehmer/dist/daso-tokens.css',
  'apps/mitarbeiter/dist/daso-tokens.css',
  'apps/portal/dist/daso-tokens.css',
  'apps/rechnung/src/ui/daso-tokens.css',
];
for (const t of targets) copyFileSync(join(root, 'design/daso-tokens.css'), join(root, t));

// Shared component styles, used by the plain HTML apps.
const ui = ['apps/portal/dist/daso-ui.css'];
for (const t of ui) copyFileSync(join(root, 'design/daso-ui.css'), join(root, t));

const icons = [
  'apps/aufmass/public/favicon.png',
  'apps/dashboard/public/favicon.png',
  'apps/datenqualitaet/dist/favicon.png',
  'apps/lohn/public/favicon.png',
  'apps/mitarbeiter/dist/favicon.png',
  'apps/montageplanung/public/favicon.png',
  'apps/nachunternehmer/dist/favicon.png',
  'apps/portal/dist/favicon.png',
  'apps/rechnung/public/favicon.png',
];
for (const t of icons) {
  mkdirSync(dirname(join(root, t)), { recursive: true });
  copyFileSync(join(root, 'design/favicon.png'), join(root, t));
}
console.log('synced', targets.length + icons.length, 'copies');
