// Pure data checks. Input is plain rows from the five databases, output is a list of findings.
// A section whose source could not be read is skipped, never guessed.

// Same normalisation and matching as apps/montageplanung/lib/nu-firms.ts.
export const key = (v) => String(v ?? '').trim().normalize('NFKC').toLowerCase().replace(/\s+/g, ' ');
export function nuFirmName(firms, name) {
  const k = key(name);
  return firms.find((f) => [f.name, ...(f.aliases || [])].some((n) => key(n) === k))?.name ?? null;
}

const SEVERITY = { hoch: 0, mittel: 1, niedrig: 2 };
export const TOOLS = {
  einteilung: { label: 'Einteilung', env: 'LINK_EINTEILUNG' },
  mitarbeiter: { label: 'Mitarbeiter', env: 'LINK_MITARBEITER' },
  nachunternehmer: { label: 'Nachunternehmer', env: 'LINK_NACHUNTERNEHMER' },
  aufmass: { label: 'Aufmaß', env: 'LINK_AUFMASS' },
  dashboard: { label: 'Dashboard', env: 'LINK_DASHBOARD' },
};

const active = (r) => !r.archived_at && !r.archived;
const label = (r) => r.name || '(ohne Namen)';
const byName = (a, b) => a.name.localeCompare(b.name, 'de');
const facts = (...v) => v.filter(Boolean).join(' · ');
const records = (rows, of = () => ({})) => rows.map((r) => ({ name: label(r), ...of(r) })).sort(byName);

function duplicates(rows, keyOf = (r) => key(r.name)) {
  const groups = new Map();
  for (const r of rows) {
    const k = keyOf(r);
    if (!k) continue;
    groups.set(k, [...(groups.get(k) || []), r]);
  }
  return [...groups.values()].filter((g) => g.length > 1);
}

// Share of two-letter pairs two names have in common, to suggest the likely match.
function similarity(a, b) {
  const pairs = (s) => new Set(Array.from({ length: Math.max(key(s).length - 1, 0) }, (_, i) => key(s).slice(i, i + 2)));
  const x = pairs(a), y = pairs(b);
  return x.size + y.size ? (2 * [...x].filter((p) => y.has(p)).length) / (x.size + y.size) : 0;
}
const closest = (name, list) => {
  const best = list.map((c) => ({ c, s: similarity(name, c.name) })).sort((a, b) => b.s - a.s)[0];
  return best && best.s >= 0.45 ? best.c : null;
};
const select = (placeholder, list, of, value = '') => ({ type: 'select', placeholder, value, options: list.map((r) => ({ value: r.id, label: of(r) })).sort((a, b) => a.label.localeCompare(b.label, 'de')) });

const projectFacts = (p) => facts(p.project_number || p.number, p.address);
const projectLabel = (p) => facts(label(p), p.project_number || p.number);

const archiveEmployee = (e) => ({ op: 'maArchive', id: e.id, label: 'Archivieren', confirm: `${label(e)} (${facts(e.role, e.email || 'ohne E-Mail')}) archivieren? Der Zugang dieser Person zu allen Apps wird dabei entfernt.` });
const emailInput = (e, text) => ({ op: 'maEmail', id: e.id, label: text, input: { type: 'email', value: e.email || '', placeholder: 'vorname.nachname@dasoluft.com' } });
const archiveAufmass = (p) => ({ op: 'aufArchive', id: p.id, label: 'Aufmaß archivieren', confirm: `Aufmaß-Projekt "${label(p)}" archivieren?` });
const unlinkAufmass = (p) => ({ op: 'aufUnlink', id: p.id, label: 'Verknüpfung lösen', confirm: `Verknüpfung von "${label(p)}" mit der Einteilung lösen?` });
const merge = (op, row, group, of, into) => ({ op, id: row.id, label: 'Zusammenführen', input: select('In welchen Eintrag?', group.filter((o) => o.id !== row.id), of, into), confirm: `"${label(row)}" in den gewählten Eintrag zusammenführen? Alle Planungen werden verschoben, dieser Eintrag wird archiviert.` });

export function runChecks(d) {
  const out = [];
  let n = 0;
  const add = (severity, tool, category, text, impact, fix, rows) => out.push({ id: `f${++n}`, severity, tool, category, text, impact, fix, records: rows });

  for (const [src, msg] of Object.entries(d.errors || {})) {
    add('hoch', 'dashboard', 'Quelle', `Die Datenbank "${src}" konnte nicht gelesen werden.`, 'Alle Prüfungen, die diese Daten brauchen, fehlen in der Liste.', 'Später neu prüfen. Bleibt der Fehler, bitte dem Administrator melden.', [{ name: String(msg) }]);
  }
  const { ma, plan, nu, aufmass, dash } = d;
  const maIds = new Set((ma?.employees || []).map((e) => e.id));

  // Einteilung contractors against the active NU firms.
  if (plan && nu) {
    const firms = nu.firms.filter(active);
    const contractors = plan.resources.filter((r) => r.kind === 'contractor' && active(r));
    const orphan = contractors.filter((c) => !nuFirmName(firms, c.name));
    if (orphan.length) add('hoch', 'nachunternehmer', 'Einteilung ohne NU-Firma',
      `${orphan.length === 1 ? 'Ein Nachunternehmer steht' : orphan.length + ' Nachunternehmer stehen'} in der Einteilung, aber unter diesem Namen gibt es keine Firma im Nachunternehmer-Tool.`,
      'Stunden und Kosten dieser Einsätze können keiner Firma zugeordnet werden.',
      'Wenn es die Firma unter anderem Namen gibt: unten auswählen und zuordnen. Wenn nicht: im Nachunternehmer-Tool neu anlegen.',
      records(orphan, (c) => {
        const guess = closest(c.name, firms);
        return {
          detail: guess ? `Meinst du "${guess.name}"?` : 'Keine ähnlich geschriebene Firma gefunden.',
          actions: firms.length ? [{ op: 'nuAlias', id: c.id, label: 'Zuordnen', input: select('Firma wählen', firms, label, guess?.id) }] : [],
        };
      }));
    const known = new Set(contractors.map((c) => key(nuFirmName(firms, c.name) ?? '')));
    const idle = firms.filter((f) => !known.has(key(f.name)));
    if (idle.length) add('niedrig', 'einteilung', 'NU-Firma ohne Einteilung',
      `${idle.length === 1 ? 'Eine aktive Firma aus dem Nachunternehmer-Tool fehlt' : idle.length + ' aktive Firmen aus dem Nachunternehmer-Tool fehlen'} in der Einteilung.`,
      'Diese Firmen können nicht auf Baustellen eingeplant werden.',
      'In der Einteilung anlegen. Arbeitet ihr nicht mehr mit der Firma, im Nachunternehmer-Tool archivieren.',
      records(idle, (f) => ({ actions: [{ op: 'planAddContractor', id: f.id, label: 'In Einteilung anlegen' }] })));
  }

  // Employees: missing email, duplicates, email clashes.
  if (ma) {
    const emps = ma.employees.filter(active);
    const noMail = emps.filter((e) => !String(e.email || '').trim());
    if (noMail.length) add('mittel', 'mitarbeiter', 'Mitarbeiter ohne E-Mail',
      `Bei ${noMail.length === 1 ? 'einem aktiven Mitarbeiter fehlt' : noMail.length + ' aktiven Mitarbeitern fehlt'} die E-Mail-Adresse.`,
      'Ohne E-Mail ist keine Anmeldung in den Apps möglich.',
      'Firmen-Adresse (@dasoluft.com) eintragen und speichern.',
      records(noMail, (e) => ({ detail: e.role, actions: [emailInput(e, 'Speichern')] })));
    for (const g of duplicates(emps)) add('hoch', 'mitarbeiter', 'Doppelte Namen',
      `"${g[0].name}" ist ${g.length}-mal als Mitarbeiter angelegt.`,
      'Stunden und Planungen können sich auf beide Einträge verteilen.',
      'Den überzähligen Eintrag archivieren. Sind es zwei verschiedene Personen, im Mitarbeiter-Tool unterscheidbar benennen.',
      records(g, (e) => ({ detail: facts(e.role, e.email || 'ohne E-Mail'), actions: [archiveEmployee(e)] })));
    for (const g of duplicates(emps.filter((e) => String(e.email || '').trim()), (e) => key(e.email))) add('hoch', 'mitarbeiter', 'Doppelte E-Mail',
      `Die E-Mail ${g[0].email} ist bei ${g.length} Mitarbeitern eingetragen.`,
      'Bei der Anmeldung ist nicht klar, welche Person gemeint ist.',
      'Bei der falschen Person die richtige Adresse eintragen.',
      records(g, (e) => ({ detail: e.role, actions: [emailInput(e, 'E-Mail ändern')] })));
    if (plan) {
      const byMail = new Map(plan.users.filter((u) => u.email).map((u) => [key(u.email), u]));
      const clash = emps.filter((e) => e.email && byMail.has(key(e.email)) && byMail.get(key(e.email)).name && key(byMail.get(key(e.email)).name) !== key(e.name));
      if (clash.length) add('mittel', 'einteilung', 'E-Mail mit abweichendem Namen',
        'Dieselbe E-Mail-Adresse gehört in zwei Tools zu unterschiedlichen Namen.',
        'Entweder ist ein Name falsch geschrieben oder die Adresse gehört zur falschen Person.',
        'Richtigen Namen für das Mitarbeiter-Tool eintragen. Stimmt der dortige Name schon, den Login in der Einteilung korrigieren.',
        records(clash, (e) => {
          const other = byMail.get(key(e.email)).name;
          return { detail: `Mitarbeiter-Tool: "${e.name}" · Einteilung: "${other}" · ${e.email}`, actions: [{ op: 'maRename', id: e.id, label: 'Namen im Mitarbeiter-Tool ändern', input: { type: 'text', value: other } }] };
        }));
    }
  }
  if (plan) {
    const emps = plan.resources.filter((r) => r.kind === 'employee' && active(r));
    for (const g of duplicates(emps)) add('hoch', 'einteilung', 'Doppelte Namen',
      `"${g[0].name}" steht ${g.length}-mal als Mitarbeiter in der Einteilung.`,
      'Die Planung dieser Person verteilt sich auf mehrere Zeilen.',
      'Den überzähligen Eintrag archivieren.',
      records(g, (e) => {
        if (maIds.has(e.id)) return { detail: facts(e.role, 'auch im Mitarbeiter-Tool'), actions: [archiveEmployee(ma.employees.find((m) => m.id === e.id))] };
        // With the Mitarbeiter tool in charge, the Einteilung refuses to archive employees.
        if (!ma || ma.master) return { detail: facts(e.role, 'nur in der Einteilung, dort nicht archivierbar (bitte dem Administrator melden)') };
        return { detail: facts(e.role, 'nur in der Einteilung'), actions: [{ op: 'planArchiveResource', id: e.id, label: 'Archivieren', confirm: `"${label(e)}" in der Einteilung archivieren?` }] };
      }));
    for (const g of duplicates(plan.resources.filter((r) => r.kind === 'contractor' && active(r)))) add('hoch', 'einteilung', 'Doppelte Namen',
      `Der Nachunternehmer "${g[0].name}" steht ${g.length}-mal in der Einteilung.`,
      'Die Einsätze der Firma verteilen sich auf mehrere Zeilen.',
      'Die Einträge zu einem zusammenführen.',
      records(g, (c) => ({ detail: `Eintrag ${g.indexOf(c) + 1}`, actions: [merge('planMergeContractor', c, g, (o) => `Eintrag ${g.indexOf(o) + 1}: ${label(o)}`)] })));
    for (const g of duplicates(plan.projects.filter(active))) add('mittel', 'einteilung', 'Doppelte Namen',
      `Das Projekt "${g[0].name}" ist ${g.length}-mal in der Einteilung angelegt.`,
      'Planungen und Stunden verteilen sich auf mehrere Projekte.',
      'Ist es dieselbe Baustelle: den Eintrag ohne Aufmaß in den anderen zusammenführen. Sonst in der Einteilung umbenennen.',
      records(g, (p) => {
        const hasAufmass = (o) => aufmass?.projects.some((a) => a.planId === o.id);
        const describe = (o) => facts(`Eintrag ${g.indexOf(o) + 1}`, projectFacts(o), hasAufmass(o) ? 'mit Aufmaß verknüpft' : '');
        // Merging does not move the Aufmaß link, so a linked entry can only be the one that stays.
        return { detail: describe(p), actions: aufmass && !hasAufmass(p) ? [merge('planMergeProject', p, g, describe, g.find(hasAufmass)?.id)] : [] };
      }));
    for (const g of duplicates(plan.users.filter((u) => u.email), (u) => key(u.email))) add('hoch', 'einteilung', 'Doppelte E-Mail',
      `Die E-Mail ${g[0].email} hat ${g.length} Logins in der Einteilung.`,
      'Bei der Anmeldung ist nicht klar, welcher Login gilt.',
      'Den überzähligen Login in der Einteilung löschen.',
      records(g));
  }

  // NU master data.
  if (nu) {
    for (const g of duplicates(nu.firms.filter(active))) add('hoch', 'nachunternehmer', 'Doppelte Namen',
      `Die Firma "${g[0].name}" ist ${g.length}-mal im Nachunternehmer-Tool angelegt.`,
      'Verträge, Stunden und Rechnungen verteilen sich auf mehrere Firmen.',
      'Im Nachunternehmer-Tool "Firmen zusammenführen" verwenden.',
      records(g));
    const liveFirms = new Map(nu.firms.filter(active).map((f) => [f.id, f.name]));
    const workers = nu.workers.filter((w) => active(w) && liveFirms.has(w.company_id));
    for (const g of duplicates(workers)) {
      const firms = new Set(g.map((w) => w.company_id));
      if (firms.size > 1) add('mittel', 'nachunternehmer', 'Mitarbeiter in zwei Firmen',
        `"${g[0].name}" ist bei ${firms.size} Firmen gleichzeitig als Mitarbeiter eingetragen.`,
        'Stunden dieser Person können bei der falschen Firma abgerechnet werden.',
        'Im Nachunternehmer-Tool bei der falschen Firma archivieren.',
        records([...firms].map((f) => ({ name: liveFirms.get(f) }))));
      else add('mittel', 'nachunternehmer', 'Doppelte Namen',
        `"${g[0].name}" ist bei der Firma "${liveFirms.get(g[0].company_id)}" ${g.length}-mal eingetragen.`,
        'Stunden verteilen sich auf mehrere Einträge derselben Person.',
        'Im Nachunternehmer-Tool den doppelten Eintrag archivieren.',
        records(g));
    }
  }

  // Aufmaß projects against the Einteilung projects.
  if (aufmass) {
    const live = aufmass.projects.filter(active);
    const linked = new Set(aufmass.projects.map((p) => p.planId).filter(Boolean));
    const free = (plan?.projects || []).filter((p) => active(p) && !linked.has(p.id));
    const noPlan = live.filter((p) => !p.planId);
    if (noPlan.length) add('hoch', 'aufmass', 'Aufmaß-Projekt ohne Einteilung',
      `${noPlan.length === 1 ? 'Ein Aufmaß-Projekt ist' : noPlan.length + ' Aufmaß-Projekte sind'} mit keinem Projekt der Einteilung verbunden.`,
      'Geplante Stunden und abgerechnete Leistungen lassen sich nicht vergleichen.',
      'Passendes Einteilungs-Projekt wählen und verknüpfen. Ist die Baustelle erledigt, archivieren.',
      records(noPlan, (p) => {
        const guess = free.find((f) => f.project_number && f.project_number === p.number) || closest(p.name, free);
        return {
          detail: facts(p.number, guess ? `Passt vermutlich zu "${guess.name}"` : ''),
          actions: [...(free.length ? [{ op: 'aufLink', id: p.id, label: 'Verknüpfen', input: select('Einteilungs-Projekt wählen', free, projectLabel, guess?.id) }] : []), archiveAufmass(p)],
        };
      }));
    for (const g of duplicates(live.filter((p) => p.planId), (p) => p.planId)) {
      const target = plan?.projects.find((p) => p.id === g[0].planId);
      add('hoch', 'aufmass', 'Doppelte Verknüpfung',
        `${g.length} Aufmaß-Projekte sind mit demselben Einteilungs-Projekt${target ? ` "${target.name}"` : ''} verbunden.`,
        'Leistungen dieser Baustelle sind auf mehrere Aufmaße verteilt.',
        'Beim falschen Aufmaß-Projekt die Verknüpfung lösen. Zusammenführen geht im Aufmaß-Tool.',
        records(g, (p) => ({ detail: p.number, actions: [unlinkAufmass(p)] })));
    }
    for (const g of duplicates(live)) add('mittel', 'aufmass', 'Doppelte Namen',
      `Es gibt ${g.length} Aufmaß-Projekte mit dem Namen "${g[0].name}".`,
      'Aufmaße können im falschen Projekt landen.',
      'Das überzählige archivieren. Enthalten beide Daten, im Aufmaß-Tool zusammenführen.',
      records(g, (p) => ({ detail: facts(p.number, p.planId ? 'mit Einteilung verknüpft' : 'nicht verknüpft'), actions: [archiveAufmass(p)] })));
    if (plan) {
      const planIds = new Set(plan.projects.map((p) => p.id));
      const dangling = live.filter((p) => p.planId && !planIds.has(p.planId));
      if (dangling.length) add('hoch', 'aufmass', 'Verknüpfung ins Leere',
        `${dangling.length === 1 ? 'Ein Aufmaß-Projekt ist' : dangling.length + ' Aufmaß-Projekte sind'} mit einem Einteilungs-Projekt verbunden, das gelöscht wurde.`,
        'Das Aufmaß bekommt keine Stammdaten mehr aus der Einteilung.',
        'Verknüpfung lösen. Danach erscheint das Projekt unter "ohne Einteilung" und kann neu verknüpft werden.',
        records(dangling, (p) => ({ detail: p.number, actions: [unlinkAufmass(p)] })));
      const removed = new Set(aufmass.removed || []);
      if (free.length) add('mittel', 'aufmass', 'Einteilung ohne Aufmaß',
        `Zu ${free.length === 1 ? 'einem Projekt der Einteilung gibt' : free.length + ' Projekten der Einteilung gibt'} es kein Aufmaß-Projekt.`,
        'Für diese Baustellen können keine Leistungen erfasst werden.',
        'Mit einem vorhandenen Aufmaß verknüpfen oder wieder zulassen. Ist die Baustelle erledigt, in der Einteilung archivieren.',
        records(free, (p) => {
          // Same rule by which the Aufmaß tool decides not to create a project.
          const twin = aufmass.projects.find((a) => !a.planId && ((p.project_number && a.number === p.project_number) || key(a.name) === key(p.name)));
          const deleted = removed.has(p.id);
          const why = deleted ? 'Das Aufmaß-Projekt wurde gelöscht'
            : !twin ? 'Wird beim nächsten Öffnen des Aufmaß-Tools angelegt'
              : twin.archived_at ? `Das archivierte Aufmaß "${twin.name}" blockiert das Anlegen (im Aufmaß-Tool wiederherstellen und verknüpfen)`
                : `Im Aufmaß gibt es "${twin.name}" ohne Verknüpfung (oben verknüpfen)`;
          return {
            detail: facts(p.project_number, why),
            actions: [
              ...(deleted ? [{ op: 'aufAllow', id: p.id, label: 'Wieder zulassen' }] : []),
              { op: 'planArchiveProject', id: p.id, label: 'In Einteilung archivieren', confirm: `Projekt "${label(p)}" in der Einteilung archivieren?` },
            ],
          };
        }));
    }
  }

  // Dashboard warnings about firms the ingest could not place.
  if (dash) {
    const texts = [...new Set(dash.warnings.map((w) => String(w.text)))].filter((t) => /steht nicht in der Montageplanung|nicht mit der Montageplanung verkn/.test(t));
    if (texts.length) add('mittel', 'dashboard', 'Unbekannte Firma im Dashboard',
      'Das Dashboard konnte Daten keiner Firma oder keinem Projekt zuordnen.',
      'Die betroffenen Beträge fehlen in den Auswertungen oder stehen an der falschen Stelle.',
      'Name im Aufmaß angleichen oder im Dashboard unter Einstellungen zuordnen.',
      records(texts.map((name) => ({ name }))));
  }

  return out.sort((a, b) => SEVERITY[a.severity] - SEVERITY[b.severity] || a.category.localeCompare(b.category, 'de'));
}

export function summarize(findings) {
  const bySeverity = { hoch: 0, mittel: 0, niedrig: 0 };
  const byTool = {};
  for (const f of findings) { bySeverity[f.severity]++; byTool[f.tool] = (byTool[f.tool] || 0) + 1; }
  return { total: findings.length, bySeverity, byTool };
}
