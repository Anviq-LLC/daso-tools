import { createRequire as testCreateRequire } from 'node:module'; const require = testCreateRequire(import.meta.url);

// lib/team-members.ts
function teamMembers(team) {
  return team.members ?? (team.employees || []).filter(Boolean).map((name) => ({ name, role: "fitter", hourlyRate: team.hourlyRate ?? null }));
}
var workerRate = (work, worker) => worker.hourlyRate !== void 0 ? worker.hourlyRate : work.hourlyRate ?? null;

// lib/employees.ts
function employeeTeamCode(members) {
  return [...members].sort((a, b) => a.code.localeCompare(b.code, "de", { numeric: true }) || a.employeeId.localeCompare(b.employeeId)).map((m) => m.code).join(" / ");
}
var TRIAL_EMPLOYEE_ID = "__daso_trial__";
function findEmployee(employees, id) {
  return employees.find((e) => e.id === id || e.legacyIds?.includes(id));
}
function trialEmployee(members = []) {
  const stored = members.find((m) => m.employeeId === TRIAL_EMPLOYEE_ID), used = new Set(members.filter((m) => m.employeeId !== TRIAL_EMPLOYEE_ID).map((m) => m.code));
  if (stored && !used.has(stored.code)) return { ...stored, name: "Probearbeiter", trial: true };
  let code = "PB";
  for (const letter of "ROBEARBEITER") {
    if (!used.has(code)) break;
    code += letter;
  }
  let n = 2;
  const base = code;
  while (used.has(code)) code = base + n++;
  return { employeeId: TRIAL_EMPLOYEE_ID, name: "Probearbeiter", code, trial: true };
}

// lib/report-crews.ts
function reportCrews(report) {
  return report.crews?.length ? report.crews : [{ id: "primary", team: report.team, employeeMembers: report.employeeMembers || [], teamWork: report.teamWork || null, share: 1e4 }];
}
var hasContractors = (report) => reportCrews(report).some((c) => !!c.teamWork);
function crewPatch(crews) {
  return { crews, team: crews.map((c) => c.team).filter(Boolean).join(" + "), teamWork: null, employeeMembers: [] };
}
function equalCrewShares(crews) {
  return crews.map((crew, i) => ({ ...crew, share: Math.floor(1e4 / crews.length) + (i < 1e4 % crews.length ? 1 : 0) }));
}
function crewWorkers(crew) {
  return crew.teamWork ? crew.teamWork.workers.map((w, i) => ({ id: `sub:${crew.teamWork.code}:${i}`, name: w.name })) : crew.employeeMembers.map((m) => ({ id: m.employeeId, name: m.name }));
}
function need(ok, message) {
  if (!ok) throw Error(message);
}
var text = (v, max = 200) => String(v ?? "").trim().slice(0, max);
function canonicalCrews(input, project, old, maxHours, hourly) {
  const multi = input.crews !== void 0;
  if (multi) need(Array.isArray(input.crews) && input.crews.length > 0 && input.crews.length <= 20, "Bitte 1\u201320 Besetzungen ausw\xE4hlen.");
  const incoming = multi ? input.crews : reportCrews({ ...input, crews: void 0 }), previous = old ? reportCrews(old) : [], ids = /* @__PURE__ */ new Set(), people = /* @__PURE__ */ new Set();
  const crews = incoming.map((raw) => {
    const id = text(raw.id, 100);
    need(id && !ids.has(id), "Besetzung ist doppelt oder ung\xFCltig.");
    ids.add(id);
    const prior = previous.find((c) => c.id === id || !multi && c.team === text(raw.team, 300));
    let members = [], work = null, team = text(raw.team, 300);
    need(!raw.employeeMembers?.length || !raw.teamWork, "Bitte je Besetzung Mitarbeiter oder ein Nachunternehmer-Team ausw\xE4hlen.");
    if (raw.employeeMembers?.length) {
      need(Array.isArray(raw.employeeMembers) && raw.employeeMembers.length <= 20, "Bitte h\xF6chstens 20 Mitarbeiter je Besetzung ausw\xE4hlen.");
      members = raw.employeeMembers.map((m) => {
        const employeeId = text(m.employeeId, 100), before = prior?.employeeMembers.find((p) => p.employeeId === employeeId), employee = findEmployee(project.employees || [], employeeId), identity = employee?.id || employeeId;
        need(identity && !people.has(identity), "Ein Mitarbeiter kann im selben Bericht nur einer Besetzung zugeordnet werden.");
        people.add(identity);
        if (employeeId === TRIAL_EMPLOYEE_ID) return trialEmployee(prior?.employeeMembers || []);
        need(before || employee, "Bitte den Mitarbeiter zuerst in der Daso-Liste hinterlegen.");
        return { employeeId: before?.employeeId || employee.id, name: before?.name ?? `${employee.firstName} ${employee.lastName}`, code: before?.code ?? employee.code, trial: before?.trial === true };
      });
      members = members.map((m) => m.employeeId === TRIAL_EMPLOYEE_ID ? trialEmployee(members) : m);
      need(members.some((m) => !m.trial), "Bei Probearbeit muss ein regul\xE4rer Mitarbeiter dabei sein.");
      members.sort((a, b) => a.code.localeCompare(b.code, "de", { numeric: true }));
      team = employeeTeamCode(members);
    }
    if (raw.teamWork) {
      const code = text(raw.teamWork.code, 80), before = (prior?.teamWork?.code === code ? prior.teamWork : void 0) ?? previous.find((c) => c.teamWork?.code === code)?.teamWork, configured = project.teams?.find((t) => t.code === code);
      need(code === team, "Nachunternehmer-Team stimmt nicht mit der Auswahl \xFCberein.");
      need(before || configured, "Bitte das Team zuerst im Projekt hinterlegen.");
      const snapshot = before ? before.workers.map((w) => ({ name: w.name, role: w.role ?? "fitter", hourlyRate: workerRate(before, w) })) : [], source = [...snapshot, ...configured ? teamMembers(configured).filter((m) => m.name && !snapshot.some((s) => s.name === m.name)) : []];
      need(source.length && Array.isArray(raw.teamWork.workers) && raw.teamWork.workers.length > 0, "Bitte mindestens einen Mitarbeiter des Teams ausw\xE4hlen.");
      const byName = raw.teamWork.workers.every((w) => source.some((s) => s.name === w.name)), legacy = before ? snapshot : source;
      need(byName || raw.teamWork.workers.length === legacy.length, "Bitte die Mitarbeiter des Teams im Projekt pr\xFCfen.");
      const picked = byName ? raw.teamWork.workers.map((w) => ({ hit: source.find((s) => s.name === w.name), raw: w })) : raw.teamWork.workers.map((w, i) => ({ hit: legacy[i], raw: w }));
      need(new Set(picked.map((p) => p.hit.name)).size === picked.length, "Ein Mitarbeiter ist im Team doppelt ausgew\xE4hlt.");
      need(picked.every((p) => typeof p.hit.hourlyRate === "number" && Number.isSafeInteger(p.hit.hourlyRate) && p.hit.hourlyRate >= 0), "Bitte den Kostensatz f\xFCr jeden Mitarbeiter des Nachunternehmer-Teams im Projekt hinterlegen.");
      work = { code, company: before?.company ?? configured.company, workers: picked.map(({ hit, raw: rw }) => {
        const hours = rw.hours;
        need(hourly || typeof hours === "number" && Number.isFinite(hours) && hours >= 0 && hours <= maxHours, `Bitte g\xFCltige Stunden f\xFCr ${hit.name} eintragen.`);
        const dailyHours = hourly ? void 0 : canonicalDailyHours(rw.dailyHours, input, hours, hit.name);
        return { name: hit.name, role: hit.role, hourlyRate: hit.hourlyRate, hours: hourly ? null : hours, ...dailyHours ? { dailyHours } : {} };
      }) };
    }
    need(team && (members.length || work || !multi && prior && !prior.teamWork && !prior.employeeMembers.length && team === prior.team), "Bitte jede Besetzung vollst\xE4ndig ausw\xE4hlen.");
    const share = multi ? raw.share : 1e4;
    need(Number.isSafeInteger(share) && share >= 0 && share <= 1e4, "Umsatzanteile m\xFCssen zwischen 0 und 100 % liegen.");
    return { id, team, employeeMembers: members, teamWork: work, share };
  });
  need(hourly || crews.reduce((s, c) => s + c.share, 0) === 1e4, "Die Umsatzanteile aller Besetzungen m\xFCssen zusammen 100 % ergeben.");
  return multi ? crewPatch(crews) : { team: crews[0].team, teamWork: crews[0].teamWork, employeeMembers: crews[0].employeeMembers };
}
function measurementDates(report) {
  const start = Date.parse(report.date + "T12:00:00Z"), end = Date.parse((report.endDate || report.date) + "T12:00:00Z"), count = 1 + Math.round((end - start) / 864e5);
  return !Number.isFinite(start) || !Number.isFinite(end) || count < 1 || count > 7 ? [] : Array.from({ length: count }, (_, i) => new Date(start + i * 864e5).toISOString().slice(0, 10));
}
function dailyHoursTotal(worker, report) {
  const dates = measurementDates(report), map = worker.dailyHours;
  if (!dates.length) return null;
  if (dates.length === 1) return typeof worker.hours === "number" && Number.isFinite(worker.hours) && worker.hours >= 0 && worker.hours <= 24 ? worker.hours : null;
  if (!map || Object.keys(map).length !== dates.length || !dates.every((d) => Object.hasOwn(map, d) && typeof map[d] === "number" && Number.isFinite(map[d]) && map[d] >= 0 && map[d] <= 24)) return null;
  return dates.reduce((s, d) => s + map[d], 0);
}
function measurementHoursIssues(report) {
  if (report.kind && report.kind !== "measurement") return [];
  return reportCrews(report).flatMap((c) => c.teamWork ? c.teamWork.workers.flatMap((w) => {
    const total = dailyHoursTotal(w, report);
    return total === null || typeof w.hours !== "number" || Math.abs(total - w.hours) > 1e-6 ? [`${c.team}: Stunden f\xFCr ${w.name} jedem einzelnen Aufma\xDFtag zuordnen (0 f\xFCr arbeitsfreie Tage).`] : [];
  }) : []);
}
function canonicalDailyHours(value, report, hours, name) {
  const dates = measurementDates(report);
  need(dates.length, "Bitte den Aufma\xDFzeitraum pr\xFCfen.");
  if (dates.length === 1) {
    need(typeof hours === "number" && Number.isFinite(hours) && hours >= 0 && hours <= 24, `Bitte g\xFCltige Stunden f\xFCr ${name} eintragen.`);
    return { [dates[0]]: hours };
  }
  need(value && typeof value === "object" && !Array.isArray(value), `Bitte die Stunden f\xFCr ${name} jedem einzelnen Aufma\xDFtag zuordnen.`);
  const entries = Object.entries(value);
  need(entries.length === dates.length && dates.every((d) => Object.hasOwn(value, d)), `Bitte die Stunden f\xFCr ${name} an jedem Aufma\xDFtag angeben (0 f\xFCr arbeitsfreie Tage).`);
  let total = 0;
  const result = {};
  for (const [date, amount] of entries) {
    need(dates.includes(date), "Tagesstunden m\xFCssen innerhalb des Aufma\xDFzeitraums liegen.");
    need(typeof amount === "number" && Number.isFinite(amount) && amount >= 0 && amount <= 24, "Tagesstunden m\xFCssen zwischen 0 und 24 liegen.");
    total += amount;
    result[date] = amount;
  }
  need(typeof hours === "number" && Math.abs(total - hours) < 1e-6, `Die Tagesstunden f\xFCr ${name} m\xFCssen den Gesamtstunden entsprechen.`);
  return result;
}
export {
  canonicalCrews,
  canonicalDailyHours,
  crewPatch,
  crewWorkers,
  dailyHoursTotal,
  equalCrewShares,
  hasContractors,
  measurementDates,
  measurementHoursIssues,
  reportCrews
};
