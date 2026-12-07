import {cpSync} from 'node:fs';

// Fonts, logo and PDF.js files that the Aufmaß export loads at runtime.
for (const name of ['fonts', 'pdf-preview', 'daso-logo.png']) cpSync('../aufmass/public/' + name, 'dist/' + name, {recursive: true});
cpSync('public/favicon.png', 'dist/favicon.png');
