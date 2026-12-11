import test from 'node:test';
import assert from 'node:assert/strict';
import { runChecks, summarize, nuFirmName } from '../src/checks.js';
import { findAction } from '../src/fix.js';

const base = () => ({
  errors: {},
  ma: { employees: [] },
  nu: { firms: [], workers: [] },
  plan: { resources: [], projects: [], users: [] },
  aufmass: { projects: [] },
  dash: { warnings: [] },
});
const cat = (f, c) => f.filter((x) => x.category === c);

test('sauberer Datenbestand ergibt keine Befunde', () => {
  const d = base();
  d.nu.firms = [{ id: 'f1', name: 'Rafal', aliases: [], archived: 0 }];
  d.plan.resources = [{ id: 'c1', name: 'Rafal', kind: 'contractor', archived_at: null }];
  d.plan.projects = [{ id: 'p1', name: 'Haus A', archived_at: null }];
  d.aufmass.projects = [{ id: 'a1', name: 'Haus A', planId: 'p1', archived_at: '' }];
  d.ma.employees = [{ id: 'e1', name: 'Max', email: 'max@x.de', archived_at: null }];
  assert.deepEqual(runChecks(d), []);
});

test('Einteilung-Nachunternehmer ohne aktive Firma, Alias zaehlt, archivierte Firma nicht', () => {
  const d = base();
  d.nu.firms = [{ id: 'f1', name: 'Oleksii Kompanets', aliases: ['Olexi  Kompanets'], archived: 0 }, { id: 'f2', name: 'Alt GmbH', aliases: [], archived: 1 }];
  d.plan.resources = [
    { id: 'c1', name: 'olexi kompanets', kind: 'contractor', archived_at: null },
    { id: 'c2', name: 'Alt GmbH', kind: 'contractor', archived_at: null },
    { id: 'c3', name: 'Ohne', kind: 'contractor', archived_at: '2026-01-01' },
  ];
  const f = cat(runChecks(d), 'Einteilung ohne NU-Firma');
  assert.equal(f.length, 1);
  assert.deepEqual(f[0].records.map((r) => r.name), ['Alt GmbH']);
  assert.equal(f[0].tool, 'nachunternehmer');
  assert.equal(nuFirmName([{ name: 'A', aliases: ['B'] }], ' b '), 'A');
});

test('aktive NU-Firma ohne Einteilungs-Nachunternehmer', () => {
  const d = base();
  d.nu.firms = [{ id: 'f1', name: 'Rafal', aliases: [], archived: 0 }, { id: 'f2', name: 'Uniq', aliases: ['Uniq GmbH'], archived: 0 }];
  d.plan.resources = [{ id: 'c1', name: 'Uniq GmbH', kind: 'contractor', archived_at: null }];
  const f = cat(runChecks(d), 'NU-Firma ohne Einteilung');
  assert.deepEqual(f[0].records.map((r) => r.name), ['Rafal']);
});

test('Mitarbeiter ohne E-Mail, doppelte Namen und E-Mails', () => {
  const d = base();
  d.ma.employees = [
    { id: '1', name: 'Max Muster', email: null, archived_at: null },
    { id: '2', name: 'max  muster', email: 'a@x.de', archived_at: null },
    { id: '3', name: 'Eva', email: 'A@x.de', archived_at: null },
    { id: '4', name: 'Archiv', email: null, archived_at: '2026-01-01' },
  ];
  const f = runChecks(d);
  assert.deepEqual(cat(f, 'Mitarbeiter ohne E-Mail')[0].records.map((r) => r.name), ['Max Muster']);
  assert.equal(cat(f, 'Doppelte Namen').length, 1);
  assert.equal(cat(f, 'Doppelte E-Mail').length, 1);
});

test('Einteilung: doppelte Namen je Art und gleiche E-Mail bei anderem Namen', () => {
  const d = base();
  d.plan.resources = [
    { id: '1', name: 'Max', kind: 'employee', archived_at: null }, { id: '2', name: 'Max', kind: 'employee', archived_at: null },
    { id: '3', name: 'Max', kind: 'contractor', archived_at: null },
  ];
  d.plan.projects = [{ id: 'p', name: 'X', archived_at: null }, { id: 'q', name: 'x', archived_at: null }];
  d.plan.users = [{ id: 'u', email: 'a@x.de', name: 'Anna' }];
  d.ma.employees = [{ id: '9', name: 'Berta', email: 'a@x.de', archived_at: null }];
  const f = runChecks(d);
  assert.equal(cat(f, 'Doppelte Namen').filter((x) => x.tool === 'einteilung').length, 2);
  assert.equal(cat(f, 'E-Mail mit abweichendem Namen').length, 1);
});

test('Nachunternehmer: Mitarbeiter in zwei Firmen, doppelte Firmennamen', () => {
  const d = base();
  d.nu.firms = [{ id: 'f1', name: 'A', aliases: [], archived: 0 }, { id: 'f2', name: 'B', aliases: [], archived: 0 }, { id: 'f3', name: 'a', aliases: [], archived: 0 }, { id: 'f4', name: 'C', aliases: [], archived: 1 }];
  d.nu.workers = [
    { id: 'w1', company_id: 'f1', name: 'Jan Kowalski', archived: 0 },
    { id: 'w2', company_id: 'f2', name: 'jan kowalski', archived: 0 },
    { id: 'w3', company_id: 'f4', name: 'Jan Kowalski', archived: 0 },
  ];
  const f = runChecks(d);
  assert.deepEqual(cat(f, 'Mitarbeiter in zwei Firmen')[0].records.map((r) => r.name), ['A', 'B']);
  assert.equal(cat(f, 'Doppelte Namen').length, 1);
});

test('Aufmass: ohne planId, doppelte planId, ins Leere, Einteilung ohne Aufmass', () => {
  const d = base();
  d.plan.projects = [{ id: 'p1', name: 'P1', archived_at: null }, { id: 'p2', name: 'P2', archived_at: null }, { id: 'p3', name: 'P3', archived_at: '2026-01-01' }];
  d.aufmass.projects = [
    { id: 'a1', name: 'Ohne', planId: '', archived_at: '' },
    { id: 'a2', name: 'Eins', planId: 'p1', archived_at: '' },
    { id: 'a3', name: 'Eins neu', planId: 'p1', archived_at: '' },
    { id: 'a4', name: 'Weg', planId: 'zzz', archived_at: '' },
    { id: 'a5', name: 'Alt', planId: '', archived_at: '2026-01-01' },
  ];
  const f = runChecks(d);
  assert.deepEqual(cat(f, 'Aufmaß-Projekt ohne Einteilung')[0].records.map((r) => r.name), ['Ohne']);
  assert.deepEqual(cat(f, 'Doppelte Verknüpfung')[0].records.map((r) => r.name), ['Eins', 'Eins neu']);
  assert.deepEqual(cat(f, 'Verknüpfung ins Leere')[0].records.map((r) => r.name), ['Weg']);
  assert.deepEqual(cat(f, 'Einteilung ohne Aufmaß')[0].records.map((r) => r.name), ['P2']);
});

test('Dashboard: nur Hinweise zu unbekannten Firmen, ohne Duplikate', () => {
  const d = base();
  d.dash.warnings = [
    { text: 'Nachunternehmer "X" steht nicht in der Montageplanung. Bitte ...' },
    { text: 'Nachunternehmer "X" steht nicht in der Montageplanung. Bitte ...' },
    { text: 'T1 ist im Aufmaßtool nicht mit der Montageplanung verknüpft.' },
    { text: 'Preise unvollständig.' },
  ];
  assert.equal(cat(runChecks(d), 'Unbekannte Firma im Dashboard')[0].records.length, 2);
});

test('Nicht lesbare Quelle wird gemeldet, abhaengige Pruefungen entfallen', () => {
  const d = base();
  d.nu = null;
  d.errors = { Nachunternehmer: 'no such table' };
  d.plan.resources = [{ id: 'c1', name: 'Rafal', kind: 'contractor', archived_at: null }];
  const f = runChecks(d);
  assert.equal(f.length, 1);
  assert.equal(f[0].severity, 'hoch');
});

test('Zusammenfassung zaehlt je Schweregrad und Tool, hoch zuerst', () => {
  const d = base();
  d.ma.employees = [{ id: '1', name: 'A', email: '', archived_at: null }, { id: '2', name: 'A', email: 'x@x.de', archived_at: null }];
  const f = runChecks(d);
  assert.equal(f[0].severity, 'hoch');
  const s = summarize(f);
  assert.equal(s.total, 2);
  assert.deepEqual(s.bySeverity, { hoch: 1, mittel: 1, niedrig: 0 });
  assert.equal(s.byTool.mitarbeiter, 2);
});

test('nur angebotene Korrekturen mit gueltiger Auswahl sind erlaubt', () => {
  const d = base();
  d.nu.firms = [{ id: 'f1', name: 'Rafal Montage', aliases: [], archived: 0 }];
  d.plan.resources = [{ id: 'c1', name: 'Rafal Montagen', kind: 'contractor', archived_at: null }];
  const f = runChecks(d);
  assert.equal(findAction(f, 'nuAlias', 'c1', 'f1').input.value, 'f1');
  assert.equal(findAction(f, 'nuAlias', 'c1', 'fremd'), null);
  assert.equal(findAction(f, 'maArchive', 'c1', ''), null);
});

test('archiviertes Aufmass mit gleicher Nummer wird als Blocker genannt', () => {
  const d = base();
  d.plan.projects = [{ id: 'p1', name: 'Haus A', project_number: '24-1', archived_at: null }];
  d.aufmass.projects = [{ id: 'a1', name: 'Anderer Name', number: '24-1', planId: '', archived_at: '2026-01-01' }];
  assert.match(cat(runChecks(d), 'Einteilung ohne Aufmaß')[0].records[0].detail, /archivierte Aufmaß "Anderer Name"/);
});

test('Projekt mit Aufmass kann nur das Ziel einer Zusammenfuehrung sein', () => {
  const d = base();
  d.plan.projects = [{ id: 'p1', name: 'X', archived_at: null }, { id: 'p2', name: 'X', archived_at: null }];
  d.aufmass.projects = [{ id: 'a1', name: 'X', planId: 'p2', archived_at: '' }];
  const f = runChecks(d);
  assert.equal(findAction(f, 'planMergeProject', 'p2', 'p1'), null);
  assert.equal(findAction(f, 'planMergeProject', 'p1', 'p2').input.value, 'p2');
});
