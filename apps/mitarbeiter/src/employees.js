export const COMPANY_DOMAIN = 'dasoluft.com';
export const isCompanyEmail = (email) => String(email || '').toLowerCase().endsWith('@' + COMPANY_DOMAIN);

// New employees need a company email; an existing one without may still be edited until the address is added.
export function cleanEmployee(v, { creating = false } = {}) {
  const name = String(v?.name ?? '').trim().replace(/\s+/g, ' ');
  const role = String(v?.role ?? '').trim() || 'Monteur';
  if (!name || name.length > 100) throw new Error('Bitte einen Namen mit höchstens 100 Zeichen angeben.');
  if (role.length > 60) throw new Error('Die Funktion darf höchstens 60 Zeichen haben.');
  const email = String(v?.email ?? '').trim().toLowerCase();
  if (email && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) throw new Error('Bitte eine gültige E-Mail-Adresse angeben.');
  if (email && !isCompanyEmail(email)) throw new Error(`Bitte eine Firmen-E-Mail-Adresse (@${COMPANY_DOMAIN}) angeben.`);
  if (creating && !email) throw new Error(`Neue Mitarbeiter brauchen eine Firmen-E-Mail-Adresse (@${COMPANY_DOMAIN}).`);
  return { id: v?.id ? String(v.id) : '', name, role, email: email || null };
}

// Employees planning already knows, with their ids, so every other tool keeps pointing at the same person.
// Deleted employees stay out (deletedIds), so the import never brings them back.
export function importRows(planRows, existingIds, deletedIds = []) {
  const have = new Set([...existingIds, ...deletedIds]);
  return planRows.filter((r) => !have.has(r.id)).map((r) => ({ id: r.id, name: r.name, role: r.role || 'Monteur', archived_at: r.archived_at ?? null }));
}

// Pasted list, one person per line: Name; Funktion; E-Mail. Known names and emails are skipped.
export function listRows(text, existing) {
  const names = new Set(existing.map((e) => e.name.toLowerCase())), mails = new Set(existing.map((e) => (e.email || '').toLowerCase()).filter(Boolean));
  const out = { rows: [], skipped: 0, errors: [] };
  String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).forEach((line, i) => {
    const [name = '', role = '', email = ''] = line.split(line.includes(';') ? ';' : line.includes('\t') ? '\t' : ',').map((c) => c.trim());
    if (i === 0 && /^name$/i.test(name)) return;
    let e;
    try { e = cleanEmployee({ name, role, email }, { creating: true }); } catch (err) { return out.errors.push(`Zeile ${i + 1}: ${err.message}`); }
    if (names.has(e.name.toLowerCase()) || (e.email && mails.has(e.email))) { out.skipped++; return; }
    names.add(e.name.toLowerCase()); if (e.email) mails.add(e.email);
    out.rows.push(e);
  });
  return out;
}

// Why an employee may not be deleted yet; an empty list means it is safe. counts: { punches, absences, vacations, assignments, ... }.
const REFS = [['punches', 'Stempelzeiten'], ['absences', 'Abwesenheiten'], ['vacations', 'Urlaubsanträge'], ['planAssignments', 'Einteilungen'], ['planPunches', 'Zeiterfassungen in der Einteilung'], ['planEntries', 'Tageseinträge in der Einteilung'], ['planVacations', 'Urlaubsanträge in der Einteilung'], ['planUsers', 'Logins in der Einteilung']];
export function deleteBlockers(employee, counts) {
  if (!employee) return ['Mitarbeiter nicht gefunden.'];
  if (!employee.archived_at) return ['Nur archivierte Mitarbeiter können endgültig gelöscht werden. Bitte zuerst archivieren.'];
  const used = REFS.filter(([k]) => counts[k] > 0).map(([k, label]) => `${counts[k]} ${label}`);
  return used.length ? [`Löschen nicht möglich: ${employee.name} ist noch verknüpft (${used.join(', ')}). Der Mitarbeiter bleibt archiviert.`] : [];
}
