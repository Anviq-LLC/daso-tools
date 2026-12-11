// Pure admin rules for firms, teams and workers: rename aliases, merge, team delete, worker delete.
const norm = (s) => String(s ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('de-DE');
const KEYED = ['invoiceReviews', 'approvals', 'adjustments', 'weekEdits', 'expectedCorrections'];

// Adds names to an alias list without duplicates (ignoring case/spacing) and without repeating the firm's own name.
export function addAliases(aliases, names, ownName = '') {
  const out = [], seen = new Set([norm(ownName)]);
  for (const n of [...(aliases || []), ...names]) {
    const t = String(n ?? '').trim().replace(/\s+/g, ' ');
    if (t && !seen.has(norm(t))) { seen.add(norm(t)); out.push(t); }
  }
  return out;
}

// Renaming a firm keeps the old name as an alias, so booked hours still find the firm.
export function aliasesOnRename(oldName, newName, aliases) {
  return addAliases(aliases, norm(oldName) && norm(oldName) !== norm(newName) ? [oldName] : [], newName);
}

const tail = (k, id) => k.endsWith('|' + id);
// Moves keys ending in |from to |to. On a collision the target's entry stays and the source's is reported as dropped.
const rekey = (obj, from, to) => {
  const out = {}, dropped = [];
  for (const [k, v] of Object.entries(obj || {})) if (!tail(k, from)) out[k] = v;
  for (const [k, v] of Object.entries(obj || {})) if (tail(k, from)) { const nk = k.slice(0, -from.length) + to; if (nk in out) dropped.push(nk); else out[nk] = v; }
  return { out, dropped };
};

export function mergePreview(s, srcId, tgtId) {
  const src = (s.companies || []).find((c) => c.id === srcId), tgt = (s.companies || []).find((c) => c.id === tgtId);
  if (!src || !tgt) throw Error('Firma nicht gefunden.');
  if (srcId === tgtId) throw Error('Quelle und Ziel müssen verschieden sein.');
  if (tgt.archived) throw Error('Die Zielfirma ist archiviert.');
  const ws = (s.workers || []).filter((w) => w.companyId === srcId), wids = new Set(ws.map((w) => w.id));
  const srcTeams = (s.teams || []).filter((t) => t.companyId === srcId), tgtTeams = (s.teams || []).filter((t) => t.companyId === tgtId);
  return {
    source: src.name, target: tgt.name,
    teams: srcTeams.length, mergedTeams: srcTeams.filter((t) => tgtTeams.some((x) => norm(x.name) === norm(t.name))).length, workers: ws.length,
    agreements: (s.projectAgreements || []).filter((a) => a.companyId === srcId).length,
    docs: (s.docs || []).filter((d) => d.companyId === srcId || wids.has(d.workerId)).length,
    rows: (s.rows || []).filter((r) => r.companyId === srcId).length,
    aliases: addAliases([], [src.name, ...(src.aliases || [])], tgt.name).filter((a) => !(tgt.aliases || []).some((x) => norm(x) === norm(a))),
    keyConflicts: KEYED.reduce((n, k) => n + rekey(s[k], srcId, tgtId).dropped.length, 0),
  };
}

export function mergeCompanies(s, srcId, tgtId, at = new Date().toISOString()) {
  mergePreview(s, srcId, tgtId);
  const src = s.companies.find((c) => c.id === srcId);
  const tgtTeams = (s.teams || []).filter((t) => t.companyId === tgtId), teamMap = {}, teams = [];
  for (const t of s.teams || []) {
    if (t.companyId !== srcId) { teams.push(t); continue; }
    const same = tgtTeams.find((x) => norm(x.name) === norm(t.name));
    if (same) teamMap[t.id] = same.id; else teams.push({ ...t, companyId: tgtId });
  }
  const move = (x) => (x.companyId === srcId ? { ...x, companyId: tgtId } : x);
  const next = {
    ...s,
    teams,
    workers: (s.workers || []).map((w) => (w.companyId === srcId ? { ...w, companyId: tgtId, teamId: teamMap[w.teamId] ?? w.teamId } : w)),
    projectAgreements: (s.projectAgreements || []).map(move),
    docs: (s.docs || []).map(move),
    rows: (s.rows || []).map(move),
    retentionReleases: (s.retentionReleases || []).map(move),
    companies: s.companies.map((c) => c.id === tgtId ? { ...c, aliases: addAliases(c.aliases, [src.name, ...(src.aliases || [])], c.name) }
      : c.id === srcId ? { ...c, aliases: [], archived: true, archivedAt: at, mergedInto: tgtId } : c),
  };
  for (const k of KEYED) if (s[k]) next[k] = rekey(s[k], srcId, tgtId).out;
  const moved = (k) => (k && tail(k, srcId) ? k.slice(0, -srcId.length) + tgtId : k);
  if (next.invoiceReviews) next.invoiceReviews = Object.fromEntries(Object.entries(next.invoiceReviews).map(([k, r]) => [k, r.companyId !== srcId ? r
    : { ...r, companyId: tgtId, companyName: s.companies.find((c) => c.id === tgtId).name, key: k, ...(r.linkedTo ? { linkedTo: moved(r.linkedTo) } : {}) }]));
  return next;
}

export function deleteTeam(s, teamId) {
  const t = (s.teams || []).find((x) => x.id === teamId);
  if (!t) throw Error('Team nicht gefunden.');
  const n = (s.workers || []).filter((w) => w.teamId === teamId).length;
  if (n) throw Error(`Das Team „${t.name}“ hat noch ${n} Mitarbeiter. Bitte zuerst alle Mitarbeiter in ein anderes Team verschieben oder archivieren und löschen.`);
  return { ...s, teams: s.teams.filter((x) => x.id !== teamId) };
}

// Why a worker cannot be deleted; empty when nothing blocks it.
export function workerBlockers(s, id) {
  const has = (v) => JSON.stringify(v ?? null).includes(JSON.stringify(id));
  const out = [];
  if ((s.rows || []).some((r) => r.workerId === id)) out.push('Es gibt gebuchte Stunden für diese Person.');
  if (KEYED.some((k) => Object.values(s[k] || {}).some(has))) out.push('Die Person kommt in Wochenabrechnungen oder Korrekturen vor.');
  if ((s.projectAgreements || []).some(has)) out.push('Die Person ist in einer Projektvereinbarung hinterlegt.');
  return out;
}

export function setWorkerArchived(s, id, archived, at = new Date().toISOString()) {
  if (!(s.workers || []).some((w) => w.id === id)) throw Error('Mitarbeiter nicht gefunden.');
  return { ...s, workers: s.workers.map((w) => { if (w.id !== id) return w; const { archived: _a, archivedAt: _t, ...rest } = w; return archived ? { ...rest, archived: true, archivedAt: at } : rest; }) };
}

export function deleteWorker(s, id) {
  const w = (s.workers || []).find((x) => x.id === id);
  if (!w) throw Error('Mitarbeiter nicht gefunden.');
  if (!w.archived) throw Error('Mitarbeiter müssen zuerst archiviert werden, bevor sie gelöscht werden können.');
  const b = workerBlockers(s, id);
  if (b.length) throw Error('Löschen nicht möglich: ' + b.join(' '));
  return { ...s, workers: s.workers.filter((x) => x.id !== id), docs: (s.docs || []).filter((d) => d.workerId !== id) };
}
