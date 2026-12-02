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
const names = (rows) => rows.map((r) => r.name || '(ohne Namen)').sort((a, b) => a.localeCompare(b, 'de'));

function duplicates(rows, keyOf = (r) => key(r.name)) {
  const groups = new Map();
  for (const r of rows) {
    const k = keyOf(r);
    if (!k) continue;
    groups.set(k, [...(groups.get(k) || []), r]);
  }
  return [...groups.values()].filter((g) => g.length > 1);
}

export function runChecks(d) {
  const out = [];
  let n = 0;
  const add = (severity, tool, category, text, records, fix) => out.push({ id: `f${++n}`, severity, tool, category, text, records, fix });

  for (const [src, msg] of Object.entries(d.errors || {})) {
    add('hoch', 'dashboard', 'Quelle', `Datenquelle "${src}" konnte nicht gelesen werden. Die davon abhängigen Prüfungen fehlen in dieser Liste.`, [String(msg)], 'Bindung und Datenbank im Worker prüfen.');
  }
  const { ma, plan, nu, aufmass, dash } = d;

  // Einteilung contractors against the active NU firms.
  if (plan && nu) {
    const firms = nu.firms.filter(active).map((f) => ({ name: f.name, aliases: f.aliases }));
    const contractors = plan.resources.filter((r) => r.kind === 'contractor' && active(r));
    const orphan = contractors.filter((c) => !nuFirmName(firms, c.name));
    if (orphan.length) add('hoch', 'nachunternehmer', 'Einteilung ohne NU-Firma', `${orphan.length === 1 ? 'Ein Nachunternehmer in der Einteilung hat' : orphan.length + ' Nachunternehmer in der Einteilung haben'} keine aktive Firma im Nachunternehmer-Tool (Name oder Alias stimmt nicht überein).`, names(orphan), 'Firma im Nachunternehmer-Tool anlegen oder als Alias eintragen, oder Eintrag in der Einteilung umbenennen bzw. zusammenführen.');
    const known = new Set(contractors.map((c) => key(nuFirmName(firms, c.name) ?? '')));
    const idle = firms.filter((f) => !known.has(key(f.name)));
    if (idle.length) add('niedrig', 'einteilung', 'NU-Firma ohne Einteilung', `${idle.length === 1 ? 'Eine aktive NU-Firma hat' : idle.length + ' aktive NU-Firmen haben'} keinen Nachunternehmer in der Einteilung.`, names(idle), 'In der Einteilung als Nachunternehmer anlegen oder die Firma im Nachunternehmer-Tool archivieren.');
  }

  // Employees: missing email, duplicates, email clashes.
  if (ma) {
    const emps = ma.employees.filter(active);
    const noMail = emps.filter((e) => !String(e.email || '').trim());
    if (noMail.length) add('mittel', 'mitarbeiter', 'Mitarbeiter ohne E-Mail', `${noMail.length === 1 ? 'Ein aktiver Mitarbeiter hat' : noMail.length + ' aktive Mitarbeiter haben'} keine E-Mail-Adresse und ${noMail.length === 1 ? 'kann' : 'können'} sich nicht selbst anmelden.`, names(noMail), 'E-Mail im Mitarbeiter-Tool ergänzen.');
    for (const g of duplicates(emps)) add('hoch', 'mitarbeiter', 'Doppelte Namen', `Mitarbeiter-Tool: Der Name "${g[0].name}" kommt ${g.length}-mal vor.`, names(g), 'Doppelten Eintrag archivieren oder umbenennen.');
    for (const g of duplicates(emps.filter((e) => String(e.email || '').trim()), (e) => key(e.email))) add('hoch', 'mitarbeiter', 'Doppelte E-Mail', `Mitarbeiter-Tool: Die E-Mail ${g[0].email} gehört zu ${g.length} Mitarbeitern.`, names(g), 'E-Mail beim falschen Eintrag entfernen.');
    if (plan) {
      const byMail = new Map(plan.users.filter((u) => u.email).map((u) => [key(u.email), u]));
      const clash = emps.filter((e) => e.email && byMail.has(key(e.email)) && byMail.get(key(e.email)).name && key(byMail.get(key(e.email)).name) !== key(e.name));
      if (clash.length) add('mittel', 'einteilung', 'E-Mail mit abweichendem Namen', 'Dieselbe E-Mail steht in Mitarbeiter und Einteilung bei verschiedenen Namen.', clash.map((e) => `${e.name} / ${byMail.get(key(e.email)).name} (${e.email})`).sort(), 'Name in einem der beiden Tools angleichen.');
    }
  }
  if (plan) {
    const emps = plan.resources.filter((r) => r.kind === 'employee' && active(r));
    for (const g of duplicates(emps)) add('hoch', 'einteilung', 'Doppelte Namen', `Einteilung: Der Mitarbeiter "${g[0].name}" kommt ${g.length}-mal vor.`, names(g), 'Doppelten Eintrag archivieren oder umbenennen.');
    for (const g of duplicates(plan.resources.filter((r) => r.kind === 'contractor' && active(r)))) add('hoch', 'einteilung', 'Doppelte Namen', `Einteilung: Der Nachunternehmer "${g[0].name}" kommt ${g.length}-mal vor.`, names(g), 'Nachunternehmer in der Einteilung zusammenführen.');
    for (const g of duplicates(plan.projects.filter(active))) add('mittel', 'einteilung', 'Doppelte Namen', `Einteilung: Das Projekt "${g[0].name}" kommt ${g.length}-mal vor.`, names(g), 'Projekt umbenennen oder archivieren.');
    for (const g of duplicates(plan.users.filter((u) => u.email), (u) => key(u.email))) add('hoch', 'einteilung', 'Doppelte E-Mail', `Einteilung: Die E-Mail ${g[0].email} kommt ${g.length}-mal vor.`, names(g), 'Doppelten Benutzer entfernen.');
  }

  // NU master data.
  if (nu) {
    for (const g of duplicates(nu.firms.filter(active))) add('hoch', 'nachunternehmer', 'Doppelte Namen', `Nachunternehmer-Tool: Die Firma "${g[0].name}" kommt ${g.length}-mal vor.`, names(g), 'Firmen zusammenführen oder eine archivieren.');
    const liveFirms = new Map(nu.firms.filter(active).map((f) => [f.id, f.name]));
    const workers = nu.workers.filter((w) => active(w) && liveFirms.has(w.company_id));
    for (const g of duplicates(workers)) {
      const firms = new Set(g.map((w) => w.company_id));
      if (firms.size > 1) add('mittel', 'nachunternehmer', 'Mitarbeiter in zwei Firmen', `Der NU-Mitarbeiter "${g[0].name}" steht in ${firms.size} Firmen.`, [...firms].map((f) => liveFirms.get(f)).sort(), 'In einer der Firmen archivieren oder Person zuordnen.');
      else add('mittel', 'nachunternehmer', 'Doppelte Namen', `Nachunternehmer-Tool: Der Mitarbeiter "${g[0].name}" kommt in "${liveFirms.get(g[0].company_id)}" ${g.length}-mal vor.`, names(g), 'Doppelten Eintrag archivieren.');
    }
  }

  // Aufmaß projects against the Einteilung projects.
  if (aufmass) {
    const live = aufmass.projects.filter(active);
    const noPlan = live.filter((p) => !p.planId);
    if (noPlan.length) add('hoch', 'aufmass', 'Aufmaß-Projekt ohne Einteilung', `${noPlan.length === 1 ? 'Ein Aufmaß-Projekt ist' : noPlan.length + ' Aufmaß-Projekte sind'} nicht mit einem Projekt der Einteilung verknüpft.`, names(noPlan), 'Im Aufmaß-Tool dem Einteilungsprojekt zuordnen.');
    for (const g of duplicates(live.filter((p) => p.planId), (p) => p.planId)) add('hoch', 'aufmass', 'Doppelte Verknüpfung', `${g.length} Aufmaß-Projekte zeigen auf dasselbe Einteilungsprojekt.`, names(g), 'Eines der Aufmaß-Projekte archivieren oder neu verknüpfen.');
    for (const g of duplicates(live)) add('mittel', 'aufmass', 'Doppelte Namen', `Aufmaß: Das Projekt "${g[0].name}" kommt ${g.length}-mal vor.`, names(g), 'Projekt umbenennen oder archivieren.');
    if (plan) {
      const planIds = new Set(plan.projects.map((p) => p.id));
      const dangling = live.filter((p) => p.planId && !planIds.has(p.planId));
      if (dangling.length) add('hoch', 'aufmass', 'Verknüpfung ins Leere', `${dangling.length === 1 ? 'Ein Aufmaß-Projekt verweist' : dangling.length + ' Aufmaß-Projekte verweisen'} auf ein Einteilungsprojekt, das es nicht gibt.`, names(dangling), 'Im Aufmaß-Tool neu verknüpfen.');
      const linked = new Set(aufmass.projects.map((p) => p.planId).filter(Boolean));
      const missing = plan.projects.filter((p) => active(p) && !linked.has(p.id));
      if (missing.length) add('mittel', 'aufmass', 'Einteilung ohne Aufmaß', `${missing.length === 1 ? 'Ein Projekt der Einteilung hat' : missing.length + ' Projekte der Einteilung haben'} noch kein Aufmaß-Projekt.`, names(missing), 'Im Aufmaß-Tool das Projekt anlegen oder das Einteilungsprojekt archivieren.');
    }
  }

  // Dashboard warnings about firms the ingest could not place.
  if (dash) {
    const texts = [...new Set(dash.warnings.map((w) => String(w.text)))].filter((t) => /steht nicht in der Montageplanung|nicht mit der Montageplanung verkn/.test(t));
    if (texts.length) add('mittel', 'dashboard', 'Unbekannte Firma im Dashboard', `${texts.length === 1 ? 'Ein Hinweis' : texts.length + ' Hinweise'} des Dashboards zu unbekannten oder nicht verknüpften Firmen.`, texts.sort(), 'Name im Aufmaß angleichen oder im Dashboard unter Einstellungen zuordnen.');
  }

  return out.sort((a, b) => SEVERITY[a.severity] - SEVERITY[b.severity] || a.category.localeCompare(b.category, 'de'));
}

export function summarize(findings) {
  const bySeverity = { hoch: 0, mittel: 0, niedrig: 0 };
  const byTool = {};
  for (const f of findings) { bySeverity[f.severity]++; byTool[f.tool] = (byTool[f.tool] || 0) + 1; }
  return { total: findings.length, bySeverity, byTool };
}
