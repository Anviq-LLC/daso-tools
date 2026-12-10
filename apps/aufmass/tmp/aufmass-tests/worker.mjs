var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// app/api/company/route.ts
var route_exports = {};
__export(route_exports, {
  GET: () => GET,
  POST: () => POST
});

// db/raw.ts
import { env } from "cloudflare:workers";

// lib/team-members.ts
function teamMembers(team) {
  return team.members ?? (team.employees || []).filter(Boolean).map((name) => ({ name, role: "fitter", hourlyRate: team.hourlyRate ?? null }));
}
var workerRate = (work, worker) => worker.hourlyRate !== void 0 ? worker.hourlyRate : work.hourlyRate ?? null;

// lib/employees.ts
function assignEmployeeCodes(employees, previous = []) {
  const letters = (name) => Array.from(name.trim().normalize("NFD").replace(/\p{M}/gu, "").replace(/ß/g, "SS").toUpperCase().replace(/[^\p{L}]/gu, ""));
  const baseCode = (employee) => (letters(employee.firstName)[0] || "") + (letters(employee.lastName)[0] || "");
  const unchanged = /* @__PURE__ */ new Map(), reserved = /* @__PURE__ */ new Set();
  for (const p of previous) {
    if (p.code && !reserved.has(p.code) && !new RegExp("^" + baseCode(p) + "[0-9]+$", "u").test(p.code) && employees.some((e) => e.id === p.id && e.firstName === p.firstName && e.lastName === p.lastName)) {
      unchanged.set(p.id, p.code);
      reserved.add(p.code);
    }
  }
  const used = new Set(unchanged.values());
  return employees.map((e) => {
    const existing = unchanged.get(e.id);
    if (existing) return { ...e, code: existing };
    const first = letters(e.firstName), last = letters(e.lastName);
    if (!first.length || !last.length) return { ...e, code: "" };
    const base = first[0] + last[0];
    let code = base;
    for (const letter of [...first.slice(1), ...last.slice(1)]) {
      if (!used.has(code)) break;
      code += letter;
    }
    if (used.has(code)) {
      const full = code;
      let n = 2;
      while (used.has(code)) code = full + "-" + n++;
    }
    used.add(code);
    return { ...e, code };
  });
}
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
function crewPatch(crews) {
  return { crews, team: crews.map((c) => c.team).filter(Boolean).join(" + "), teamWork: null, employeeMembers: [] };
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
        const employeeId = text(m.employeeId, 100), before = prior?.employeeMembers.find((p) => p.employeeId === employeeId), employee = findEmployee(project.employees || [], employeeId), identity2 = employee?.id || employeeId;
        need(identity2 && !people.has(identity2), "Ein Mitarbeiter kann im selben Bericht nur einer Besetzung zugeordnet werden.");
        people.add(identity2);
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
  for (const [date2, amount] of entries) {
    need(dates.includes(date2), "Tagesstunden m\xFCssen innerhalb des Aufma\xDFzeitraums liegen.");
    need(typeof amount === "number" && Number.isFinite(amount) && amount >= 0 && amount <= 24, "Tagesstunden m\xFCssen zwischen 0 und 24 liegen.");
    total += amount;
    result[date2] = amount;
  }
  need(typeof hours === "number" && Math.abs(total - hours) < 1e-6, `Die Tagesstunden f\xFCr ${name} m\xFCssen den Gesamtstunden entsprechen.`);
  return result;
}

// lib/ids.ts
function randomId() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = bytes[6] & 15 | 64;
  bytes[8] = bytes[8] & 63 | 128;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// lib/time-reports.ts
var reportKind = (report) => report.kind || "measurement";
var isTimeReport = (report) => reportKind(report) !== "measurement";
var reportLabel = (report) => ({ measurement: "Aufma\xDF", extra: "Mehraufwand", timesheet: "Stundenzettel" })[reportKind(report)];
var roleLabel = (role) => role === "foreman" ? "Obermonteur" : "Monteur";
var allowanceLabel = "Anfahrts-/\xDCbernachtungspauschale";
var defaultTimeRates = () => ({ fitter: { costHourly: null, billingHourly: null, allowanceCost: 0, allowanceBilling: null, travelCost: 0, travelBilling: null, overnightCost: 0, overnightBilling: null }, foreman: { costHourly: null, billingHourly: null, allowanceCost: 0, allowanceBilling: null, travelCost: 0, travelBilling: null, overnightCost: 0, overnightBilling: null } });
function combinedRate(values, ignoreZero = false) {
  const known = [...new Set(values.filter((v) => v !== null && (!ignoreZero || v !== 0)))];
  return known.length === 1 ? known[0] : known.length ? null : ignoreZero ? 0 : null;
}
function combinedRoleRates(rates) {
  return { ...rates, allowanceCost: rates.allowanceCost === void 0 ? combinedRate([rates.travelCost, rates.overnightCost], true) : rates.allowanceCost, allowanceBilling: rates.allowanceBilling === void 0 ? combinedRate([rates.travelBilling, rates.overnightBilling]) : rates.allowanceBilling };
}
var projectTimeRates = (project) => {
  const rates = project.timeRates || defaultTimeRates();
  return { fitter: combinedRoleRates(rates.fitter), foreman: combinedRoleRates(rates.foreman) };
};
function validateTimeRates(input) {
  if (input === void 0) return defaultTimeRates();
  if (!input || typeof input !== "object") throw Error("Bitte die Stundens\xE4tze und Pauschalen pr\xFCfen.");
  const result = defaultTimeRates();
  for (const role of ["fitter", "foreman"]) {
    const raw = input[role];
    if (!raw || typeof raw !== "object") throw Error("S\xE4tze f\xFCr Monteur und Obermonteur fehlen.");
    const value = combinedRoleRates(raw);
    for (const key2 of Object.keys(result[role])) {
      if (key2 === "costHourly") {
        result[role].costHourly = null;
        continue;
      }
      if (key2 === "allowanceCost") {
        result[role].allowanceCost = 0;
        continue;
      }
      const n = value[key2];
      if (n === null && ["billingHourly", "allowanceCost", "allowanceBilling", "travelBilling", "overnightBilling"].includes(key2)) {
        Object.assign(result[role], { [key2]: null });
        continue;
      }
      if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 0 || n > 1e8) throw Error("S\xE4tze m\xFCssen g\xFCltige Eurobetr\xE4ge mit h\xF6chstens zwei Nachkommastellen sein.");
      Object.assign(result[role], { [key2]: n });
    }
  }
  return result;
}
function calendarDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value + "T12:00:00Z")) || (/* @__PURE__ */ new Date(value + "T12:00:00Z")).toISOString().slice(0, 10) !== value) throw Error("Ung\xFCltiges Datum im Stundenbericht.");
  return value;
}
function offsetDate(value, days) {
  const d = /* @__PURE__ */ new Date(calendarDate(value) + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
function timeDates(anchor, mode) {
  if (mode === "day") return [calendarDate(anchor)];
  const d = /* @__PURE__ */ new Date(calendarDate(anchor) + "T12:00:00Z");
  return Array.from({ length: 7 }, (_, i) => offsetDate(anchor, i - (d.getUTCDay() || 7) + 1));
}
function timeReportBounds(sheet) {
  const dates = [...new Set(sheet.entries.map((entry) => calendarDate(entry.date)))].sort();
  return { date: dates[0] || calendarDate(sheet.anchorDate), endDate: dates.at(-1) || calendarDate(sheet.anchorDate) };
}
var weekdayShort = (date2) => (/* @__PURE__ */ new Date(date2 + "T12:00:00Z")).toLocaleDateString("de-DE", { weekday: "short", timeZone: "UTC" }).replace(/\.$/, "");
function workMinutes(entry) {
  const clock = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s) ? Number(s.slice(0, 2)) * 60 + Number(s.slice(3)) : null;
  const start = clock(entry.start), end = clock(entry.end);
  if (start === null || end === null || end <= start || !Number.isFinite(entry.pauseMinutes) || entry.pauseMinutes < 0 || entry.pauseMinutes >= end - start) return null;
  return end - start - entry.pauseMinutes;
}
function billedMinutes(entry) {
  const work = workMinutes(entry), cut = entry.interruptionMinutes || 0;
  return work === null || cut > work ? null : work - cut;
}
function timeWorkers(report) {
  if (report.crews?.length) return reportCrews(report).flatMap((crew) => timeWorkers({ ...report, crews: void 0, team: crew.team, teamWork: crew.teamWork, employeeMembers: crew.employeeMembers }));
  if (report.teamWork) {
    const codes = assignEmployeeCodes(report.teamWork.workers.map((worker, index) => {
      const parts = worker.name.trim().split(/\s+/);
      return { id: `sub:${report.teamWork.code}:${index}`, firstName: parts[0] || "Mitarbeiter", lastName: parts.slice(1).join(" ") || parts[0] || "Sub", code: "" };
    }));
    return codes.map((worker, index) => ({ id: worker.id, name: report.teamWork.workers[index].name, code: worker.code, trial: false, contractorRate: workerRate(report.teamWork, report.teamWork.workers[index]), role: report.teamWork.workers[index].role }));
  }
  return (report.employeeMembers || []).map((m) => ({ id: m.employeeId, name: m.name, code: m.code, trial: m.trial, contractorRate: void 0 }));
}
function entryRates(project, worker, role) {
  return { ...projectTimeRates(project)[role], costHourly: worker.contractorRate ?? null, allowanceCost: 0, ...worker.contractorRate === void 0 ? { allowanceCost: 0, travelCost: 0, overnightCost: 0 } : {} };
}
function timeReadiness(report) {
  const entries = report.timeSheet?.entries || [], issues = [];
  if (!entries.length) issues.push("Bitte mindestens einen Arbeitstag mit Mitarbeiter erfassen.");
  for (const e of entries) {
    const who = `${weekdayShort(e.date)} ${e.code}`;
    if (workMinutes(e) === null) issues.push(`${who}: Anfang, Ende und Pause pr\xFCfen.`);
    else if (billedMinutes(e) === null) issues.push(`${who}: Unterbrechung ist l\xE4nger als die Arbeitszeit.`);
    else if (e.interruptionMinutes && !e.interruptionNote?.trim()) issues.push(`${who}: Notiz zur Unterbrechung fehlt.`);
    if (!e.task.trim()) issues.push(`${who}: ausgef\xFChrte Arbeiten fehlen.`);
    if (!report.parentReportId && timeWorkers(report).find((w) => w.id === e.workerId)?.contractorRate !== void 0 && e.rates?.costHourly == null) issues.push(`${who}: Nachunternehmerkostensatz im Team fehlt.`);
    if (e.rates?.billingHourly == null) issues.push(`${who}: Projektstundenverrechnungssatz f\xFCr ${roleLabel(e.role)} fehlt.`);
    if (e.allowanceQuantity !== void 0) {
      if (e.allowanceQuantity > 0 && e.rates?.allowanceBilling == null) issues.push(`${who}: ${allowanceLabel} f\xFCr die Abrechnung im Projekt fehlt.`);
    } else {
      if (e.travelQuantity > 0 && e.rates?.travelBilling == null || e.overnightQuantity > 0 && e.rates?.overnightBilling == null) issues.push(`${who}: gespeicherter Pauschalensatz im Projekt fehlt.`);
    }
  }
  return [...new Set(issues)];
}
function canonicalTimeSheet(project, report, old) {
  const input = report.timeSheet;
  if (!input || !["day", "week"].includes(input.mode) || !Array.isArray(input.entries) || input.entries.length > 140) throw Error("Bitte Tages- oder Wochenbericht mit h\xF6chstens 140 Eintr\xE4gen w\xE4hlen.");
  const anchorDate = calendarDate(input.anchorDate), allowed = new Set(timeDates(anchorDate, input.mode)), workers = timeWorkers(report), seen = /* @__PURE__ */ new Set(), ids = /* @__PURE__ */ new Set(), prior = old?.timeSheet;
  const entries = input.entries.map((e) => {
    const date2 = calendarDate(e.date);
    if (!allowed.has(date2)) throw Error("Arbeitstag geh\xF6rt nicht zum gew\xE4hlten Berichtszeitraum.");
    const worker = workers.find((w) => w.id === e.workerId);
    if (!worker) throw Error("Bitte die Besetzung f\xFCr den Arbeitstag neu ausw\xE4hlen.");
    const identity2 = date2 + "|" + worker.id;
    if (seen.has(identity2)) throw Error("Ein Mitarbeiter darf pro Tag nur einmal eingetragen werden.");
    seen.add(identity2);
    if (!["foreman", "fitter"].includes(e.role)) throw Error("Bitte Monteur oder Obermonteur ausw\xE4hlen.");
    const whole = (v) => {
      const n = typeof v === "string" && v.trim() !== "" ? Number(v.replace(",", ".")) : v;
      return typeof n === "number" && Number.isFinite(n) ? n : v;
    };
    e = { ...e, pauseMinutes: whole(e.pauseMinutes ?? 0), ...e.interruptionMinutes == null ? { interruptionMinutes: 0 } : { interruptionMinutes: whole(e.interruptionMinutes) }, ...e.allowanceQuantity !== void 0 && e.allowanceQuantity !== null ? { allowanceQuantity: whole(e.allowanceQuantity) } : { allowanceQuantity: void 0, travelQuantity: whole(e.travelQuantity ?? 0), overnightQuantity: whole(e.overnightQuantity ?? 0) } };
    for (const [label, value] of [["Pause", e.pauseMinutes], ["Unterbrechung", e.interruptionMinutes ?? 0], ...e.allowanceQuantity !== void 0 ? [["Pauschale", e.allowanceQuantity]] : [["Anfahrt", e.travelQuantity], ["\xDCbernachtung", e.overnightQuantity]]]) if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1440) throw Error(`${label} muss eine g\xFCltige Zahl sein (${worker.code} \xB7 ${date2}, Wert: ${JSON.stringify(value) ?? "leer"}).`);
    for (const value of [e.start, e.end]) if (typeof value !== "string" || value && !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) throw Error("Ung\xFCltige Uhrzeit.");
    const before = prior?.entries.find((p) => p.id === e.id && p.workerId === worker.id), id = before?.id || randomId();
    if (ids.has(id)) throw Error("Stundenzeile wurde doppelt eingetragen.");
    ids.add(id);
    const rates = before?.role === e.role && before.rates ? { ...before.rates } : entryRates(project, worker, e.role);
    const current = entryRates(project, worker, e.role);
    if (e.allowanceQuantity !== void 0 && before && before.allowanceQuantity === void 0) {
      rates.allowanceCost = current.allowanceCost;
      rates.allowanceBilling = current.allowanceBilling;
    }
    for (const key2 of ["billingHourly", "travelBilling", "overnightBilling", "allowanceCost", "allowanceBilling"]) if (rates[key2] == null) rates[key2] = current[key2] ?? null;
    rates.billingHourly = current.billingHourly;
    if (e.allowanceQuantity !== void 0) {
      rates.allowanceBilling = current.allowanceBilling;
      rates.allowanceCost = 0;
    }
    if (worker.contractorRate === void 0) {
      rates.costHourly = null;
      rates.allowanceCost = 0;
      rates.travelCost = 0;
      rates.overnightCost = 0;
    }
    if (before?.allowanceQuantity !== void 0 && e.allowanceQuantity === void 0) throw Error("Dieser Eintrag verwendet die gemeinsame Pauschale. Bitte das Formular neu laden.");
    return { id, date: date2, workerId: worker.id, name: worker.name, code: worker.code, role: e.role, start: e.start, end: e.end, pauseMinutes: e.pauseMinutes, ...e.interruptionMinutes ? { interruptionMinutes: e.interruptionMinutes, interruptionNote: String(e.interruptionNote || "").trim().slice(0, 500) } : {}, task: String(e.task || "").trim().slice(0, 6e3), ...e.allowanceQuantity !== void 0 ? { allowanceQuantity: e.allowanceQuantity, travelQuantity: 0, overnightQuantity: 0 } : { travelQuantity: e.travelQuantity, overnightQuantity: e.overnightQuantity }, rates };
  }).sort((a, b) => a.date.localeCompare(b.date) || a.code.localeCompare(b.code, "de"));
  return { mode: input.mode, anchorDate, factor: prior?.factor ?? project.factor, entries };
}
function timeLines(report) {
  if (!isTimeReport(report) || !report.timeSheet) return report.lines;
  const kind = reportKind(report), prefix = kind === "extra" ? "MW" : "SZ", factor = report.timeSheet.factor;
  return report.timeSheet.entries.flatMap((e) => {
    const role = e.role === "foreman" ? "OM" : "M", base = { positionId: `service:${kind}:${e.role}`, description: `${reportLabel(report)} \xB7 ${roleLabel(e.role)}`, employeeFactor: factor, remark: `${e.code} \xB7 ${e.task}`, serviceDate: e.date, workerId: e.workerId }, minutes = billedMinutes(e), rows = [];
    if (minutes) {
      const price = e.rates?.billingHourly ?? 0;
      rows.push({ ...base, id: e.id + ":h", number: prefix + "-" + role, unit: "Std", price, employeePrice: Math.round(price * factor), quantity: minutes / 60, exactMinutes: minutes });
    }
    const fees = e.allowanceQuantity !== void 0 ? [["p", e.allowanceQuantity, e.rates?.allowanceBilling ?? 0, allowanceLabel]] : [["a", e.travelQuantity, e.rates?.travelBilling ?? 0, "Anfahrt"], ["u", e.overnightQuantity, e.rates?.overnightBilling ?? 0, "\xDCbernachtung"]];
    for (const [type, quantity, price, label] of fees) if (quantity) rows.push({ ...base, id: e.id + ":" + type, positionId: base.positionId + ":" + type, number: prefix + "-" + role + "-" + type.toUpperCase(), description: `${reportLabel(report)} \xB7 ${label} \xB7 ${roleLabel(e.role)}`, unit: "St", price, employeePrice: Math.round(price * factor), quantity });
    return rows;
  });
}

// lib/business.ts
function weekOf(date2) {
  const d = /* @__PURE__ */ new Date(date2 + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const year = d.getUTCFullYear();
  const first = new Date(Date.UTC(year, 0, 1));
  return `${year}-W${String(Math.ceil(((+d - +first) / 864e5 + 1) / 7)).padStart(2, "0")}`;
}
function weekStart(week) {
  const [y, w] = week.split("-W").map(Number);
  const d = new Date(Date.UTC(y, 0, 4, 12));
  d.setUTCDate(d.getUTCDate() - (d.getUTCDay() || 7) + 1 + (w - 1) * 7);
  return d.toISOString().slice(0, 10);
}
function normalizeFinancialData(data) {
  const factors = new Map(data.projects.map((p) => [p.id, p.factor]));
  const reports = data.reports.map((r) => ({ ...r, lines: r.lines.map((l) => ({ ...l, employeeFactor: l.employeeFactor ?? factors.get(r.projectId) ?? 0.9 })) }));
  return { ...data, reports };
}
var defaultTemplate = `Sehr geehrte Damen und Herren,

anbei senden wir Ihnen die aktuellen Aufma\xDFe aus {{kw}} zu.

Sollten Sie Fragen haben oder Anpassungen bzw. K\xFCrzungen vornehmen, wenden Sie sich bitte vorab an unseren Kollegen {{kontakt}}.

Generelle Empfehlung von uns nach VOB/B \xA7 2 Abs. 2 ist das Aufma\xDF Basis der Verg\xFCtung und soll nach \xA7 14 Nr. 2 VOB/B m\xF6glichst gemeinsam vom Auftragnehmer und Auftraggeber vorgenommen werden.

K\xFCrzungen ohne Angabe von Gr\xFCnden bzw. Freigabe von unserem Obermonteur sind nicht zul\xE4ssig. Klare Rechenfehler sind hiervon ausgenommen.

Bitte senden Sie uns das Aufma\xDF innerhalb der vertraglichen Frist per E-Mail zur\xFCck.

Nach Ablauf der vertraglich vereinbarten Pr\xFCffrist werden wir die erfassten Leistungen auf Grundlage der vertraglichen Vereinbarungen abrechnen. Bitte teilen Sie uns Einwendungen innerhalb dieser Frist schriftlich und positionsbezogen mit.`;

// lib/company.ts
var COMPANY_ID = "daso:company-profile";
var companyFields = ["name", "street", "postalCode", "city", "country", "phone", "email", "website", "taxNumber", "vatId", "registerCourt", "registerNumber", "managingDirector", "bankName", "iban", "bic"];
var defaultCompany = () => ({ id: COMPANY_ID, name: "Daso L\xFCftungsbau", street: "", postalCode: "", city: "", country: "", phone: "", email: "", website: "", taxNumber: "", vatId: "", registerCourt: "", registerNumber: "", managingDirector: "", bankName: "", iban: "", bic: "", token: "initial", updatedAt: "" });
function validateCompany(input) {
  if (!input || typeof input !== "object") throw Error("Firmenangaben fehlen.");
  const result = defaultCompany();
  for (const key2 of companyFields) {
    const raw = input[key2];
    if (typeof raw !== "string" || raw.length > 300 || /[\u0000-\u001f]/.test(raw)) throw Error("Bitte die Firmenangaben pr\xFCfen.");
    result[key2] = raw.trim();
  }
  if (!result.name) throw Error("Firmenname fehlt.");
  if (result.email && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(result.email)) throw Error("Firmen-E-Mail pr\xFCfen.");
  if (result.website && !/^https?:\/\//i.test(result.website)) result.website = "https://" + result.website;
  return result;
}

// lib/employee-directory.ts
var EMPLOYEE_DIRECTORY_ID = "daso:employee-directory";
var nameKey = (e) => [e.firstName, e.lastName].map((s) => s.trim().normalize("NFKC").toLocaleLowerCase("de-DE").replace(/\s+/g, " ")).join("|");
function mergeProjectEmployees(projects) {
  const ambiguous = /* @__PURE__ */ new Set(), byId = /* @__PURE__ */ new Map();
  for (const p of projects) {
    const seen = /* @__PURE__ */ new Set();
    for (const e of p.employees || []) {
      const key2 = nameKey(e);
      if (seen.has(key2)) ambiguous.add(key2);
      seen.add(key2);
    }
  }
  for (const p of [...projects].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id))) for (const e of p.employees || []) {
    if (!e.id || e.id === TRIAL_EMPLOYEE_ID || !e.firstName.trim() || !e.lastName.trim()) continue;
    if (!byId.has(e.id)) byId.set(e.id, { ...e, firstName: e.firstName.trim(), lastName: e.lastName.trim(), ...e.legacyIds?.length ? { legacyIds: [...e.legacyIds] } : {} });
  }
  const employees = [], byName = /* @__PURE__ */ new Map();
  for (const e of byId.values()) {
    const prior = findEmployee(employees, e.id) || (!ambiguous.has(nameKey(e)) ? byName.get(nameKey(e)) : void 0);
    if (prior) {
      prior.legacyIds = [.../* @__PURE__ */ new Set([...prior.legacyIds || [], e.id, ...e.legacyIds || []])].filter((id) => id !== prior.id);
    } else {
      employees.push(e);
      byName.set(nameKey(e), e);
    }
  }
  return assignEmployeeCodes(employees, employees);
}
function addDirectoryEmployees(current, added) {
  const additions = added.filter((e) => !findEmployee(current, e.id));
  return mergeProjectEmployees([{ id: "directory", employees: current, updatedAt: "1" }, { id: "new", employees: additions, updatedAt: "0" }]);
}
async function employeeDirectory(projects, stored) {
  if (stored) return stored;
  const employees = mergeProjectEmployees(projects), hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(employees)));
  return { id: EMPLOYEE_DIRECTORY_ID, employees, token: "legacy-" + Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join(""), updatedAt: "" };
}
var personKey = (name) => name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).sort().join(" ");
function reconcilePlanEmployees(current, people) {
  const employees = current.map((e) => ({ ...e })), incoming = [];
  let changed = false;
  const full = (e) => personKey(e.firstName + " " + e.lastName);
  for (const person of people) {
    const parts = person.name.trim().split(/\s+/);
    if (parts.length < 2) continue;
    const firstName = parts.slice(0, -1).join(" "), lastName = parts[parts.length - 1], key2 = personKey(person.name);
    const hit = employees.find((e) => e.planId === person.id) || employees.find((e) => !e.planId && full(e) === key2);
    if (hit) {
      if (hit.planId !== person.id || hit.firstName !== firstName || hit.lastName !== lastName || hit.inactive) {
        hit.planId = person.id;
        hit.firstName = firstName;
        hit.lastName = lastName;
        delete hit.inactive;
        changed = true;
      }
    } else incoming.push({ id: crypto.randomUUID(), firstName, lastName, code: "", planId: person.id });
  }
  if (people.length) {
    for (const linked of employees.filter((e) => e.planId)) {
      for (let i = employees.length - 1; i >= 0; i--) {
        const e = employees[i];
        if (e.planId || full(e) !== full(linked)) continue;
        linked.legacyIds = [.../* @__PURE__ */ new Set([...linked.legacyIds || [], e.id, ...e.legacyIds || []])];
        employees.splice(i, 1);
        changed = true;
      }
    }
    const known = new Set(people.map((x) => x.id));
    for (const e of employees) if (e.planId && !known.has(e.planId) && !e.inactive) {
      e.inactive = true;
      changed = true;
    }
    for (const e of employees) if (!e.planId && !e.inactive) {
      e.inactive = true;
      changed = true;
    }
  }
  return { employees, incoming, changed };
}

// db/raw.ts
function db() {
  if (!env.DB) throw new Error("Datenbank ist noch nicht bereit.");
  return env.DB;
}
function bucket() {
  if (!env.BUCKET) throw new Error("Anlagenablage ist noch nicht bereit.");
  return env.BUCKET;
}
async function readData(projectId) {
  const rows = await db().prepare(projectId ? "SELECT id,kind,data FROM records WHERE project_id = ? OR kind = ? OR id IN (?,?)" : "SELECT id,kind,data FROM records WHERE kind != 'inbound'").bind(...projectId ? [projectId, "project", EMPLOYEE_DIRECTORY_ID, COMPANY_ID] : []).all();
  const data = { projects: [], positions: [], reports: [], files: [], audit: [] }, map = { project: "projects", position: "positions", report: "reports", file: "files" };
  let stored;
  data.company = defaultCompany();
  for (const r of rows.results) {
    if (r.id === COMPANY_ID) {
      data.company = JSON.parse(r.data);
      continue;
    }
    if (r.id === EMPLOYEE_DIRECTORY_ID) {
      stored = JSON.parse(r.data);
      continue;
    }
    const key2 = map[r.kind];
    if (key2) {
      const value = JSON.parse(r.data);
      data[key2].push(value);
    }
  }
  data.employeeDirectory = await employeeDirectory(data.projects, stored);
  data.projects = data.projects.map((p) => ({ ...p, employees: data.employeeDirectory.employees }));
  if (projectId) {
    const a = await db().prepare("SELECT id,action,user,detail,at FROM audit WHERE project_id = ? ORDER BY at DESC LIMIT 50").bind(projectId).all();
    data.audit = a.results;
  }
  return normalizeFinancialData(data);
}
async function readEmployeeDirectory() {
  const rows = await db().prepare("SELECT id,kind,data FROM records WHERE kind = ? OR id = ?").bind("project", EMPLOYEE_DIRECTORY_ID).all();
  return employeeDirectory(rows.results.filter((r) => r.kind === "project").map((r) => JSON.parse(r.data)), rows.results.find((r) => r.id === EMPLOYEE_DIRECTORY_ID) ? JSON.parse(rows.results.find((r) => r.id === EMPLOYEE_DIRECTORY_ID).data) : void 0);
}
function directoryCondition(token) {
  return token.startsWith("legacy-") ? { sql: "NOT EXISTS (SELECT 1 FROM records WHERE id = ?)", values: [EMPLOYEE_DIRECTORY_ID] } : { sql: "EXISTS (SELECT 1 FROM records WHERE id = ? AND json_extract(data, '$.token') = ?)", values: [EMPLOYEE_DIRECTORY_ID, token] };
}
var projectGuard = "EXISTS (SELECT 1 FROM project_revisions WHERE id = ? AND token = ?)";
function directoryWrite(value, projectId, token) {
  return db().prepare(`INSERT INTO records (id,kind,project_id,data,updated_at) SELECT ?,?,?,?,? WHERE ${projectGuard} ON CONFLICT(id) DO UPDATE SET data=excluded.data, updated_at=excluded.updated_at`).bind(EMPLOYEE_DIRECTORY_ID, "employee-directory", "system", JSON.stringify(value), value.updatedAt, projectId, token);
}
async function createProject(project, user, directory, expectedDirectoryToken) {
  const token = crypto.randomUUID(), condition = directoryCondition(expectedDirectoryToken), now = project.updatedAt;
  const stmts = [db().prepare(`INSERT INTO project_revisions (id,version,token) SELECT ?,0,? WHERE ${condition.sql}`).bind(project.id, token, ...condition.values)];
  if (directory) stmts.push(directoryWrite(directory, project.id, token));
  stmts.push(db().prepare(`INSERT INTO records (id,kind,project_id,data,updated_at) SELECT ?,?,?,?,? WHERE ${projectGuard}`).bind(project.id, "project", project.id, JSON.stringify(project), now, project.id, token), db().prepare(`INSERT INTO audit (id,project_id,action,user,detail,at) SELECT ?,?,?,?,?,? WHERE ${projectGuard}`).bind(crypto.randomUUID(), project.id, "Projekt angelegt", user, project.name, now, project.id, token));
  const result = await db().batch(stmts);
  if (!result[0].meta.changes) throw Error("Die Daso-Mitarbeiterliste wurde gleichzeitig ge\xE4ndert. Bitte erneut speichern.");
}
async function commit(projectId, action, user, puts, deletes = [], detail = "", expectedVersion, directory) {
  const row = await db().prepare("SELECT version FROM project_revisions WHERE id = ?").bind(projectId).first();
  if (!row) throw new Error("Projekt nicht gefunden.");
  const token = crypto.randomUUID(), now = (/* @__PURE__ */ new Date()).toISOString();
  const guard = projectGuard, condition = directory ? directoryCondition(directory.expectedToken) : { sql: "1 = 1", values: [] };
  const stmts = [db().prepare(`UPDATE project_revisions SET version = version + 1, token = ? WHERE id = ? AND version = ? AND ${condition.sql}`).bind(token, projectId, expectedVersion ?? row.version, ...condition.values)];
  if (directory) stmts.push(directoryWrite(directory.value, projectId, token));
  for (let i = 0; i < deletes.length; i += 70) {
    const ids = deletes.slice(i, i + 70);
    stmts.push(db().prepare(`DELETE FROM records WHERE project_id = ? AND id IN (${ids.map(() => "?").join(",")}) AND ${guard}`).bind(projectId, ...ids, projectId, token));
  }
  for (let i = 0; i < puts.length; i += 12) {
    const items = puts.slice(i, i + 12);
    stmts.push(db().prepare(`INSERT INTO records (id,kind,project_id,data,updated_at) SELECT column1,column2,column3,column4,column5 FROM (VALUES ${items.map(() => "(?,?,?,?,?)").join(",")}) WHERE ${guard} ON CONFLICT(id) DO UPDATE SET data=excluded.data, updated_at=excluded.updated_at`).bind(...items.flatMap((p) => [p.value.id, p.kind, projectId, JSON.stringify(p.value), now]), projectId, token));
  }
  stmts.push(db().prepare(`INSERT INTO audit (id,project_id,action,user,detail,at) SELECT ?,?,?,?,?,? WHERE ${guard}`).bind(crypto.randomUUID(), projectId, action, user, detail, now, projectId, token));
  const result = await db().batch(stmts);
  if (!result[0].meta.changes) throw new Error(directory ? "Die Daso-Mitarbeiterliste oder das Projekt wurde gleichzeitig ge\xE4ndert. Bitte aktualisieren und erneut speichern." : "Das Projekt wurde gleichzeitig ge\xE4ndert. Bitte aktualisieren und erneut speichern.");
}

// lib/auth.ts
import { env as env2 } from "cloudflare:workers";
var b64 = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
var json = (s) => JSON.parse(new TextDecoder().decode(b64(s)));
var cached;
async function signingKeys(team, override) {
  if (override) return JSON.parse(override).keys;
  const url = `https://${team}/cdn-cgi/access/certs`;
  if (cached?.url === url && Date.now() - cached.at < 36e5) return cached.keys;
  const res = await fetch(url);
  if (!res.ok) throw Error("Anmeldung nicht pr\xFCfbar.");
  const keys = (await res.json()).keys;
  cached = { url, keys, at: Date.now() };
  return keys;
}
async function accessEmail(request) {
  const s = env2, token = request.headers.get("cf-access-jwt-assertion");
  if (!token || !s.CF_ACCESS_TEAM_DOMAIN || !s.CF_ACCESS_AUD) return "";
  const [h, p, sig] = token.split(".");
  if (!sig) return "";
  try {
    const head = json(h), body = json(p), jwk = (await signingKeys(s.CF_ACCESS_TEAM_DOMAIN, s.CF_ACCESS_JWKS)).find((k) => k.kid === head.kid);
    if (head.alg !== "RS256" || !jwk) return "";
    const key2 = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    if (!await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key2, b64(sig), new TextEncoder().encode(h + "." + p))) return "";
    if (![].concat(body.aud).includes(s.CF_ACCESS_AUD) || body.iss !== "https://" + s.CF_ACCESS_TEAM_DOMAIN || !(body.exp * 1e3 > Date.now()) || typeof body.email !== "string") return "";
    return body.email.trim().toLowerCase();
  } catch {
    return "";
  }
}
function crossSiteWrite(request) {
  if (["GET", "HEAD", "OPTIONS"].includes(request.method)) return false;
  const site = request.headers.get("sec-fetch-site"), origin = request.headers.get("origin");
  if (site) return site !== "same-origin" && site !== "none";
  return !!origin && origin !== new URL(request.url).origin;
}
async function planUser(email) {
  const plan = env2.PLAN_DB;
  if (!plan) return null;
  const row = await plan.prepare("SELECT name,access_role FROM users WHERE email = ?").bind(email).first();
  if (!row) return null;
  const role = { planer: "Planer", obermonteur: "Obermonteur", buchhaltung: "Buchhaltung" }[row.access_role];
  return role ? { role, name: row.name } : "none";
}
async function identity(request) {
  if (crossSiteWrite(request)) throw Error("Anfrage von einer fremden Seite abgelehnt.");
  const email = await accessEmail(request);
  if (!email) {
    const s = env2;
    if (s.DASO_DEV_IDENTITY === "1" && !s.CF_ACCESS_AUD) return { id: "local", email: "", role: "Planer", name: "Lokale Pr\xFCfung" };
    throw Error("Bitte anmelden.");
  }
  const owner = env2.DASO_OWNER_EMAIL?.trim().toLowerCase();
  if (owner && email === owner) return { id: email, email, role: "Planer", name: email };
  const planned = await planUser(email);
  if (planned === "none") throw Error("Zugriff ist nur f\xFCr freigeschaltete Obermonteure und Planer m\xF6glich.");
  if (planned) return { id: email, email, role: planned.role, name: planned.name || email };
  const row = await db().prepare("SELECT data FROM records WHERE id = ? AND kind = 'access'").bind("access:" + email).first();
  const access = row ? JSON.parse(row.data) : null;
  if (!access || !["Planer", "Obermonteur"].includes(access.role) || access.disabled) throw Error("Zugriff ist nur f\xFCr freigeschaltete Obermonteure und Planer m\xF6glich.");
  return { id: email, email, role: access.role, name: access.name || email };
}
function canPurge(user) {
  const list = (env2.DASO_PURGE_EMAILS || "").toLowerCase().split(",").map((s) => s.trim()).filter(Boolean);
  return !!user.email && list.includes(user.email.toLowerCase());
}
async function actor(request) {
  const user = await identity(request);
  if (user.role === "Buchhaltung" && request.method !== "GET") throw Error("Buchhaltung darf nur lesen.");
  return user.email || user.name;
}
async function planner(request) {
  const user = await identity(request);
  if (user.role !== "Planer") throw Error("Diese Einstellung darf nur ein Planer \xE4ndern.");
  return user;
}

// app/api/company/route.ts
async function GET(request) {
  try {
    const user = await identity(request), row = await db().prepare("SELECT data FROM records WHERE id = ? AND kind = 'company-profile'").bind(COMPANY_ID).first();
    return Response.json({ company: row ? JSON.parse(row.data) : defaultCompany(), editable: user.role === "Planer" }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Firmenangaben konnten nicht geladen werden." }, { status: 403 });
  }
}
async function POST(request) {
  try {
    const user = await planner(request), body = await request.json(), company = validateCompany(body.company), expected = body.company.token;
    company.token = crypto.randomUUID();
    company.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    const condition = "COALESCE((SELECT json_extract(data,'$.token') FROM records WHERE id = ?),'initial') = ?", write = db().prepare(`INSERT INTO records (id,kind,project_id,data,updated_at) SELECT ?,'company-profile','system',?,? WHERE ${condition} ON CONFLICT(id) DO UPDATE SET data=excluded.data,updated_at=excluded.updated_at`).bind(COMPANY_ID, JSON.stringify(company), company.updatedAt, COMPANY_ID, expected), audit = db().prepare("INSERT INTO audit (id,project_id,action,user,detail,at) SELECT ?,'system','Firmenangaben ge\xE4ndert',?,?,? WHERE EXISTS (SELECT 1 FROM records WHERE id = ? AND json_extract(data,'$.token') = ?)").bind(crypto.randomUUID(), user.email || user.name, company.name, company.updatedAt, COMPANY_ID, company.token);
    const results = await db().batch([write, audit]);
    if (!results[0].meta.changes) throw Error("Firmenangaben wurden gleichzeitig ge\xE4ndert. Bitte neu laden und erneut bearbeiten.");
    return Response.json({ company });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Firmenangaben konnten nicht gespeichert werden." }, { status: 400 });
  }
}

// app/api/data/route.ts
var route_exports2 = {};
__export(route_exports2, {
  GET: () => GET2,
  POST: () => POST2
});

// lib/line-adjustments.ts
function remarkAdjustment(remark) {
  const match = /^\s*([+\-−–])\s*(?:(\d+(?:[.,]\d+)?)\s*%)?/.exec(remark);
  return match ? { sign: match[1] === "+" ? 1 : -1, suggested: match[2] === void 0 ? void 0 : Number(match[2].replace(",", ".")) } : null;
}
function adjustedPrice(basePrice, percent) {
  if (!Number.isSafeInteger(basePrice) || basePrice < 0 || !Number.isFinite(percent) || percent < -100 || percent > 1e4 || Math.abs(percent * 100 - Math.round(percent * 100)) > 1e-5) throw Error("EP-Anpassung muss zwischen \u2212100 % und +10.000 % liegen und h\xF6chstens zwei Nachkommastellen haben.");
  const result = Number((BigInt(basePrice) * BigInt(1e4 + Math.round(percent * 100)) + BigInt(5e3)) / BigInt(1e4));
  if (!Number.isSafeInteger(result)) throw Error("Der angepasste EP ist zu gro\xDF.");
  return result;
}
function percentRemark(remark, magnitude) {
  const trigger = remarkAdjustment(remark);
  if (!trigger) return remark;
  if (magnitude === void 0) return remark.replace(/^\s*[+\-−–]\s*(?:\d+(?:[.,]\d+)?\s*%\s*)?/, trigger.sign > 0 ? "+ " : "\u2212 ");
  const prefix = (trigger.sign > 0 ? "+" : "\u2212") + " " + String(magnitude).replace(".", ",") + " % ";
  return remark.replace(/^\s*[+\-−–]\s*(?:\d+(?:[.,]\d+)?\s*%\s*)?/, prefix);
}
function adjustmentMissing(line) {
  if (!remarkAdjustment(line.remark)) return false;
  if (line.priceAdjustment === void 0) return true;
  try {
    adjustedPrice(line.basePrice ?? line.price, line.priceAdjustment);
    return false;
  } catch {
    return true;
  }
}

// lib/project-contacts.ts
var MAX_PROJECT_CONTACTS = 50;
var validEmail = (value) => /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value);
function contactText(contacts) {
  return contacts.map((contact) => {
    const fields = [contact.name, contact.role, contact.phone, contact.email];
    return [fields.some(Boolean) ? fields.join(" \xB7 ") : "", contact.legacyText || ""].filter(Boolean).join("\n");
  }).join("\n");
}
function validateProjectContacts(value) {
  if (value === void 0) return void 0;
  if (!Array.isArray(value) || value.length > MAX_PROJECT_CONTACTS) throw Error(`Bitte h\xF6chstens ${MAX_PROJECT_CONTACTS} weitere Ansprechpartner hinterlegen.`);
  const ids = /* @__PURE__ */ new Set();
  const field = (raw, max, label, multiline = false) => {
    if (raw === void 0) return "";
    if (typeof raw !== "string" || raw.length > max || !multiline && /[\r\n]/.test(raw)) throw Error(`Bitte ${label} beim Ansprechpartner pr\xFCfen (h\xF6chstens ${max} Zeichen).`);
    return multiline ? raw : raw.trim();
  };
  return value.map((raw) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw Error("Ung\xFCltiger Ansprechpartner.");
    const row = raw, id = field(row.id, 100, "die Kennung");
    if (!id || !/^[a-zA-Z0-9_-]+$/.test(id) || ids.has(id)) throw Error("Ein Ansprechpartner wurde doppelt oder ohne g\xFCltige Kennung eingetragen.");
    ids.add(id);
    const name = field(row.name, 160, "den Namen"), role = field(row.role, 160, "die Funktion"), phone = field(row.phone, 100, "die Telefonnummer"), email = field(row.email, 320, "die E-Mail-Adresse"), legacyText = field(row.legacyText, 5e3, "die bisherigen Angaben", true);
    if (email && !validEmail(email)) throw Error("Bitte eine g\xFCltige E-Mail-Adresse beim Ansprechpartner eintragen.");
    return { id, name, role, phone, email, ...legacyText ? { legacyText } : {} };
  }).filter((contact) => contact.name || contact.role || contact.phone || contact.email || contact.legacyText?.trim());
}

// lib/manual-positions.ts
var positionNumberKey = (value) => value.trim().normalize("NFKC").toLocaleLowerCase("de-DE");
function manualPositionDetails(input, positions) {
  if (!input || typeof input !== "object") throw Error("Bitte die Positionsdetails eintragen.");
  const v = input;
  const text3 = (value, label, max, required = false) => {
    const s = typeof value === "string" ? value.trim() : "";
    if (required && !s) throw Error(label + " fehlt.");
    if (s.length > max) throw Error(label + " darf h\xF6chstens " + max + " Zeichen enthalten.");
    return s;
  };
  const number = text3(v.number, "Positionsnummer", 80, true), description = text3(v.description, "Bezeichnung", 3e3, true), unit = text3(v.unit, "Einheit", 30, true), longText = text3(v.longText, "Langtext", 12e3);
  if (/[\r\n\t]/.test(number) || /[\r\n\t]/.test(unit)) throw Error("Positionsnummer und Einheit m\xFCssen einzeilig sein.");
  if (positions.some((p) => positionNumberKey(p.number) === positionNumberKey(number))) throw Error("Die Positionsnummer " + number + " ist bereits im Projekt vorhanden. Bitte eine andere Nummer verwenden.");
  if (typeof v.price !== "number" || !Number.isSafeInteger(v.price) || v.price < 0 || v.price > 1e12) throw Error("Bitte einen g\xFCltigen EP gr\xF6\xDFer oder gleich 0 eintragen.");
  const planned = v.planned ?? null;
  if (planned !== null && (typeof planned !== "number" || !Number.isFinite(planned) || planned < 0 || planned > 1e8 || Math.abs(planned * 1e4 - Math.round(planned * 1e4)) > 1e-3)) throw Error("Die LV-Menge muss zwischen 0 und 100.000.000 liegen und darf h\xF6chstens vier Nachkommastellen haben.");
  return { number, description, unit, price: v.price, longText, planned };
}

// lib/approved-lv-descriptions.ts
var LV_DESCRIPTION_PROJECT_ID = "3df552ac-37a8-4eb4-a871-4178e659baf4";
var APPROVED_LV_DESCRIPTIONS = [
  {
    "id": "8f42910b-1d0e-4a49-955b-c6636059bf89",
    "number": "1.02.001.20",
    "before": "wie vor, jedoch UG2",
    "after": "Axialventilatoren UG2 Baureihe Novax ACN"
  },
  {
    "id": "c2881a0f-2c43-4679-a97f-c22275b7f79b",
    "number": "1.02.001.30",
    "before": "wie vor, jedoch UG3",
    "after": "Axialventilatoren UG3 Baureihe Novax ACN"
  },
  {
    "id": "4cc34139-7c7f-4bea-8c3c-f81ccdbe2bab",
    "number": "1.02.001.50",
    "before": "wie vor, jedoch UG3",
    "after": "Hocheffiziente Axialventilatoren UG3"
  },
  {
    "id": "9a9ff716-c43f-4eab-9b1c-acebf4d3a7a3",
    "number": "1.03.010.20",
    "before": "wie vor, jedoch: 501 - 1000 mm",
    "after": "Gerade Kan\xE4le, rechteckig, Kantenl\xE4nge 501 - 1000 mm"
  },
  {
    "id": "b9735ca3-eef8-4436-a173-e328db9fc005",
    "number": "1.03.010.30",
    "before": "wie vor, jedoch: 1001 - 1500 mm",
    "after": "Gerade Kan\xE4le, rechteckig, Kantenl\xE4nge 1001 - 1500 mm"
  },
  {
    "id": "72f7d45e-a181-4649-9ebf-39394caa7e0e",
    "number": "1.03.010.40",
    "before": "wie vor, jedoch: 1501 - 2000 mm",
    "after": "Gerade Kan\xE4le, rechteckig, Kantenl\xE4nge 1501 - 2000 mm"
  },
  {
    "id": "0053105e-5b72-449c-89e6-401b6ee894d5",
    "number": "1.03.010.50",
    "before": "wie vor, jedoch: > 2000 mm",
    "after": "Gerade Kan\xE4le, rechteckig, Kantenl\xE4nge > 2000 mm"
  },
  {
    "id": "26cba33c-9a1a-497c-9a4a-d73bba673056",
    "number": "1.03.010.70",
    "before": "wie vor, jedoch: 501 - 1000 mm",
    "after": "Formst\xFCcke f\xFCr Kan\xE4le, Kantenl\xE4nge 501 - 1000 mm"
  },
  {
    "id": "246175b7-2465-4ecd-9451-ef9fbb16c66c",
    "number": "1.03.010.80",
    "before": "wie vor, jedoch: 1001 - 1500 mm",
    "after": "Formst\xFCcke f\xFCr Kan\xE4le, Kantenl\xE4nge 1001 - 1500 mm"
  },
  {
    "id": "962c5ffd-dac1-4c3b-b8c3-c453b4558c78",
    "number": "1.03.010.90",
    "before": "wie vor, jedoch: 1501 - 2000 mm",
    "after": "Formst\xFCcke f\xFCr Kan\xE4le, Kantenl\xE4nge 1501 - 2000 mm"
  },
  {
    "id": "048bb697-7a74-4bb2-8ad6-4f76fc70523f",
    "number": "1.03.010.100",
    "before": "l\xE4ngste Kantenl\xE4nge: > 2000 mm",
    "after": "Formst\xFCcke f\xFCr Kan\xE4le, l\xE4ngste Kantenl\xE4nge: > 2000 mm"
  },
  {
    "id": "b1cb86c3-ae76-4336-9679-d87b80664331",
    "number": "1.03.010.120",
    "before": "wie vor jedoch, 200 x 100 mm",
    "after": "Revisions\xF6ffnung 200 x 100 mm"
  },
  {
    "id": "67b51b89-2c08-4b69-afae-5ceeaf01cc55",
    "number": "1.03.010.130",
    "before": "wie vor jedoch, 300 x 200 mm",
    "after": "Revisions\xF6ffnung 300 x 200 mm"
  },
  {
    "id": "a6756b78-8b3b-4563-9dff-59e339d4e47b",
    "number": "1.03.010.140",
    "before": "wie vor jedoch, 400 x 300 mm",
    "after": "Revisions\xF6ffnung 400 x 300 mm"
  },
  {
    "id": "1a256b05-3918-4f27-84d5-7e34cb5fa9e4",
    "number": "1.03.010.150",
    "before": "wie vor jedoch, 500 x 400 mm",
    "after": "Revisions\xF6ffnung 500 x 400 mm"
  },
  {
    "id": "a2e415f5-109b-46d0-9be9-e74766d812d6",
    "number": "1.03.010.160",
    "before": "wie vor jedoch, 600 x 500 mm",
    "after": "Revisions\xF6ffnung 600 x 500 mm"
  },
  {
    "id": "afd2a69f-6cc5-4015-87d3-7d0beec4279f",
    "number": "1.03.020.20",
    "before": "wie vor jedoch, NW 100",
    "after": "Wickelfalzrohr NW 100"
  },
  {
    "id": "ad289f07-9849-43a6-8c49-13b8e1f6bc8d",
    "number": "1.03.020.30",
    "before": "wie vor jedoch, NW 125",
    "after": "Wickelfalzrohr NW 125"
  },
  {
    "id": "044f5dae-1ff0-43a9-80b5-4efb9f3976a9",
    "number": "1.03.020.40",
    "before": "wie vor jedoch, NW 160",
    "after": "Wickelfalzrohr NW 160"
  },
  {
    "id": "2ac3bb27-d644-4196-b0e4-cbf2f339b2e4",
    "number": "1.03.020.50",
    "before": "wie vor jedoch, NW 200",
    "after": "Wickelfalzrohr NW 200"
  },
  {
    "id": "be2eafc0-b33d-41a8-8b06-28b5b489dee0",
    "number": "1.03.020.60",
    "before": "wie vor jedoch, NW 250",
    "after": "Wickelfalzrohr NW 250"
  },
  {
    "id": "db1b9711-44ab-4076-a258-6405b0201514",
    "number": "1.03.020.70",
    "before": "wie vor jedoch, NW 300",
    "after": "Wickelfalzrohr NW 300"
  },
  {
    "id": "5db5caa4-d93d-4c5d-9919-b8487c04e56e",
    "number": "1.03.020.80",
    "before": "wie vor jedoch, NW 315",
    "after": "Wickelfalzrohr NW 315"
  },
  {
    "id": "3defe042-c794-42a7-91f9-fc3afa7f5e6e",
    "number": "1.03.030.20",
    "before": "wie vor jedoch: NW 150",
    "after": "Flexibles Aluminiumrohr NW 150"
  },
  {
    "id": "31f0e732-5147-4e9a-8442-9a6dfb4a10cf",
    "number": "1.03.030.30",
    "before": "wie vor jedoch: NW 200",
    "after": "Flexibles Aluminiumrohr NW 200"
  },
  {
    "id": "0a7a981a-bc5e-44e7-8893-829b60f93dbc",
    "number": "1.03.040.20",
    "before": "wie vor jedoch: NW 100",
    "after": "Wickelfalz-Bogen mit Dichtungen NW 100"
  },
  {
    "id": "41a701a1-3636-4f14-b8fe-bd571a0d67c0",
    "number": "1.03.040.30",
    "before": "wie vor jedoch: NW 125",
    "after": "Wickelfalz-Bogen mit Dichtungen NW 125"
  },
  {
    "id": "ad8b1098-fa93-4e2f-afb9-00516646141c",
    "number": "1.03.040.50",
    "before": "wie vor jedoch: NW 160",
    "after": "Wickelfalz-Bogen mit Dichtungen NW 160"
  },
  {
    "id": "6202852a-5ce3-4747-aec5-03f76c5b859a",
    "number": "1.03.040.51",
    "before": "wie vor jedoch: NW 200",
    "after": "Wickelfalz-Bogen mit Dichtungen NW 200"
  },
  {
    "id": "053156e8-1978-40eb-90a4-8be92308c8f0",
    "number": "1.03.040.52",
    "before": "wie vor jedoch: NW 250",
    "after": "Wickelfalz-Bogen mit Dichtungen NW 250"
  },
  {
    "id": "1b31e496-9820-43a8-9036-69125e7348ed",
    "number": "1.03.040.53",
    "before": "wie vor jedoch: NW 315",
    "after": "Wickelfalz-Bogen mit Dichtungen NW 315"
  },
  {
    "id": "963f7572-ffdc-4cfa-bd0e-bb195660f07f",
    "number": "1.03.040.70",
    "before": "wie vor jedoch: NW 100",
    "after": "Wickelfalz - T - St\xFCck NW 100 / Abg. 90\xB0"
  },
  {
    "id": "7b16288d-38f9-4d8b-ba01-d423e7904461",
    "number": "1.03.040.80",
    "before": "wie vor jedoch: NW 125",
    "after": "Wickelfalz - T - St\xFCck NW 125 / Abg. 90\xB0"
  },
  {
    "id": "185a22e0-0566-4b3a-a0ad-065811366728",
    "number": "1.03.040.100",
    "before": "wie vor jedoch: NW 160",
    "after": "Wickelfalz - T - St\xFCck NW 160 / Abg. 90\xB0"
  },
  {
    "id": "7b8a4131-bf7b-4e6d-9a92-56b2dcfd350a",
    "number": "1.03.040.101",
    "before": "wie vor jedoch: NW 200",
    "after": "Wickelfalz - T - St\xFCck NW 200 / Abg. 90\xB0"
  },
  {
    "id": "0bd6440d-6802-4996-9f8e-de56a0373d31",
    "number": "1.03.040.102",
    "before": "wie vor jedoch: NW 250",
    "after": "Wickelfalz - T - St\xFCck NW 250 / Abg. 90\xB0"
  },
  {
    "id": "6df3496c-1bd4-4254-8f5a-9e00908833cf",
    "number": "1.03.040.103",
    "before": "wie vor jedoch: NW 315",
    "after": "Wickelfalz - T - St\xFCck NW 315 / Abg. 90\xB0"
  },
  {
    "id": "dfebc446-b10a-4522-9bd5-6fd57daf1ff1",
    "number": "1.03.040.120",
    "before": "Redu wie vor jedoch: NW 100",
    "after": "Reduzierung NW 100"
  },
  {
    "id": "85d4e946-7b55-45f4-b809-1f4b0848a2ae",
    "number": "1.03.040.130",
    "before": "wie vor jedoch: NW 125",
    "after": "Reduzierung NW 125"
  },
  {
    "id": "bf203545-f7c6-49cb-bd2b-8140371a775a",
    "number": "1.03.040.140",
    "before": "wie vor jedoch: NW 160",
    "after": "Reduzierung NW 160"
  },
  {
    "id": "cd1383d6-3dae-4c91-a58d-b711d08d4212",
    "number": "1.03.040.141",
    "before": "wie vor jedoch: NW 200",
    "after": "Reduzierung NW 200"
  },
  {
    "id": "29cb1ac2-15a3-4e48-9ae6-ac21857f9e8e",
    "number": "1.03.040.142",
    "before": "wie vor jedoch: NW 250",
    "after": "Reduzierung NW 250"
  },
  {
    "id": "873996a4-3e27-4247-b1b9-c5f43a515286",
    "number": "1.03.040.143",
    "before": "wie vor jedoch: NW 315",
    "after": "Reduzierung NW 315"
  }
];
function approvedLVDescriptionChanges(projectId, positions) {
  if (projectId !== LV_DESCRIPTION_PROJECT_ID) return [];
  const available = new Map(positions.filter((p) => p.projectId === projectId).map((p) => [p.id, p]));
  return APPROVED_LV_DESCRIPTIONS.filter((change) => {
    const position = available.get(change.id);
    return position?.number === change.number && position.description === change.before;
  });
}

// lib/plan.ts
import { env as env3 } from "cloudflare:workers";
async function readPlan() {
  const plan = env3.PLAN_DB;
  if (!plan) return { projects: [], employees: [], contractors: [], assigned: [] };
  const [projects, contacts, resources, assigned] = await plan.batch([
    plan.prepare("SELECT p.id,p.name,p.address,p.project_email AS email,p.measurement_email AS measurementEmail,p.invoice_email AS invoiceEmail,p.order_number AS orderNumber,p.project_number AS number,p.customer_id AS customerId,c.name AS customer,r.name AS foreman FROM projects p LEFT JOIN customers c ON c.id = p.customer_id LEFT JOIN resources r ON r.id = p.foreman_id WHERE p.archived_at IS NULL ORDER BY p.sort_order, p.name"),
    plan.prepare("SELECT customer_id AS customerId,name,role,email,phone,mobile FROM contacts ORDER BY name"),
    plan.prepare("SELECT id,name,kind,role FROM resources WHERE archived_at IS NULL ORDER BY sort_order, name"),
    plan.prepare("SELECT a.project_id AS projectId,r.id AS contractorId,r.name AS name,MAX(a.count) AS max FROM assignments a JOIN resources r ON r.id = a.resource_id WHERE r.kind = 'contractor' AND r.archived_at IS NULL AND a.assignment_type = 'project' AND a.project_id IS NOT NULL GROUP BY a.project_id,r.id")
  ]);
  return {
    assigned: assigned.results.map((a) => ({ projectId: String(a.projectId || ""), contractorId: String(a.contractorId || ""), name: String(a.name || ""), max: Number(a.max) || 1 })),
    employees: resources.results.filter((r) => r.kind === "employee").map((r) => ({ id: r.id || "", name: r.name || "", role: r.role || "" })),
    contractors: resources.results.filter((r) => r.kind === "contractor").map((r) => ({ id: r.id || "", name: r.name || "" })),
    projects: projects.results.map((p) => ({ id: p.id || "", name: p.name || "", address: p.address || "", email: p.email || "", measurementEmail: p.measurementEmail || "", invoiceEmail: p.invoiceEmail || "", orderNumber: p.orderNumber || "", number: p.number || "", customer: p.customer || "", foreman: p.foreman || "", contacts: contacts.results.filter((c) => c.customerId === p.customerId).map((c) => ({ name: c.name || "", role: c.role || "", email: c.email || "", phone: c.phone || c.mobile || "" })) }))
  };
}
async function readPlanDay(projectId, day) {
  const plan = env3.PLAN_DB;
  if (!plan || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return { employees: [], contractors: [] };
  const rows = await plan.prepare("SELECT r.name AS name,r.kind AS kind,a.count AS count FROM assignments a JOIN resources r ON r.id = a.resource_id WHERE a.project_id = ? AND a.day = ? AND a.assignment_type = 'project' AND r.archived_at IS NULL ORDER BY r.name").bind(projectId, day).all();
  return { employees: rows.results.filter((r) => r.kind === "employee").map((r) => r.name || ""), contractors: rows.results.filter((r) => r.kind === "contractor").map((r) => ({ name: r.name || "", count: Math.max(1, Number(r.count) || 1) })) };
}
async function readPlanPeople(projectId) {
  const plan = env3.PLAN_DB;
  if (!plan) return [];
  const rows = await plan.prepare("SELECT DISTINCT r.name AS name FROM assignments a JOIN resources r ON r.id = a.resource_id WHERE a.project_id = ? AND r.kind = 'employee' AND r.archived_at IS NULL AND a.assignment_type = 'project' ORDER BY r.name").bind(projectId).all();
  return rows.results.map((r) => r.name || "");
}
async function readNuDirectory() {
  try {
    const nu = env3.NU_DB;
    if (!nu) return null;
    try {
      const flag = await nu.prepare("SELECT value FROM nu_settings WHERE key = 'nuMaster'").first();
      if (flag) {
        if (flag.value !== "1") return null;
        const [c, w, tm, a] = await Promise.all([nu.prepare("SELECT id, name, aliases, archived FROM nu_firms").all(), nu.prepare("SELECT company_id, team_id, name, role, archived FROM nu_workers").all(), nu.prepare("SELECT id, company_id, name FROM nu_teams").all(), nu.prepare("SELECT company_id, project_id, all_projects, fitter_rate_cents, foreman_rate_cents FROM nu_agreements").all()]);
        const rates = await nu.prepare("SELECT json_extract(w.value,'$.companyId') AS company_id, json_extract(w.value,'$.name') AS name, json_extract(w.value,'$.rate') AS rate FROM state s, json_each(s.data,'$.workers') w WHERE s.id = 'main'").all().catch(() => ({ results: [] })), firmRates = await nu.prepare("SELECT json_extract(c.value,'$.id') AS id, json_extract(c.value,'$.rate') AS rate FROM state s, json_each(s.data,'$.companies') c WHERE s.id = 'main'").all().catch(() => ({ results: [] }));
        const workerRate2 = new Map(rates.results.map((r) => [(r.company_id || "") + "|" + (r.name || "").trim(), r.rate])), firmRate = new Map(firmRates.results.map((r) => [r.id || "", r.rate]));
        return { companies: c.results.map((r) => ({ id: r.id, name: r.name, aliases: JSON.parse(r.aliases || "[]"), archived: !!r.archived, rate: firmRate.get(r.id) ?? null })), teams: tm.results.map((r) => ({ id: r.id, companyId: r.company_id, name: r.name })), workers: w.results.map((r) => ({ companyId: r.company_id, teamId: r.team_id, name: r.name, role: r.role, archived: !!r.archived, rate: workerRate2.get(r.company_id + "|" + r.name.trim()) ?? null })), projectAgreements: a.results.map((r) => ({ companyId: r.company_id, projectId: r.project_id, allProjects: !!r.all_projects, fitterRateCents: r.fitter_rate_cents, foremanRateCents: r.foreman_rate_cents })) };
      }
    } catch {
    }
    const row = await nu.prepare("SELECT data FROM state WHERE id = 'main'").first();
    if (!row) return null;
    const s = JSON.parse(row.data);
    return s.settings?.nuMaster ? { companies: s.companies || [], teams: s.teams || [], workers: s.workers || [], projectAgreements: s.projectAgreements || [] } : null;
  } catch {
    return null;
  }
}

// lib/nu-team.ts
var key = (v) => v.trim().normalize("NFKC").toLowerCase().replace(/\s+/g, " ");
var cents = (euro) => typeof euro === "number" && Number.isFinite(euro) && euro > 0 ? Math.round(euro * 100) : null;
function nuTeams(dir, firm, planProjectId) {
  const nu = nuTeam(dir, firm, planProjectId);
  if (!nu) return null;
  const own = (dir.teams || []).filter((t) => t.companyId === nu.companyId), ids = new Set(own.map((t) => t.id)), workers = dir.workers.filter((w) => w.companyId === nu.companyId && !w.archived && w.name.trim());
  const byName = new Map(nu.members.map((m) => [m.name, m])), groups = own.map((t) => ({ id: t.id, name: t.name.trim() || "Team", members: workers.filter((w) => w.teamId === t.id).map((w) => byName.get(w.name.trim())).filter((m) => !!m) }));
  const loose = workers.filter((w) => !w.teamId || !ids.has(w.teamId)).map((w) => byName.get(w.name.trim())).filter((m) => !!m);
  if (loose.length) groups.push({ id: "none", name: own.length ? "Ohne Team" : "Team 1", members: loose });
  return { companyId: nu.companyId, name: nu.name, teams: groups.filter((g) => g.members.length) };
}
function nuTeam(dir, firm, planProjectId) {
  const company = dir.companies.find((c) => !c.archived && [c.name, ...c.aliases || []].some((n) => key(n) === key(firm)));
  if (!company) return null;
  const members = dir.workers.filter((w) => w.companyId === company.id && !w.archived && w.name.trim()).map((w) => {
    const role = /ober|foreman/i.test(w.role || "") ? "foreman" : "fitter";
    return { name: w.name.trim(), role, hourlyRate: cents(w.rate) ?? cents(company.rate) };
  });
  return { companyId: company.id, name: company.name, members };
}
function applyNuTeam(team, nu, current) {
  if (!nu.members.length) return team;
  return { ...team, nuId: nu.companyId, members: nu.members.map((m) => ({ ...m, hourlyRate: m.hourlyRate ?? current.find((c) => c.name === m.name)?.hourlyRate ?? null })) };
}
function nuTeamChoices(dir) {
  return dir.companies.filter((c) => !c.archived).map((c) => {
    const t = nuTeams(dir, c.name, "");
    return t ? { companyId: t.companyId, company: t.name, teams: t.teams.map((g) => ({ id: g.id, name: g.name, people: g.members.length })) } : null;
  }).filter((x) => !!x && x.teams.length > 0).sort((a, b) => a.company.localeCompare(b.company, "de"));
}
function addNuTeam(teams, dir, nuTeamId, planProjectId) {
  for (const c of dir.companies.filter((x) => !x.archived)) {
    const firm = nuTeams(dir, c.name, planProjectId), g = firm?.teams.find((x) => x.id === nuTeamId);
    if (!firm || !g) continue;
    if (teams.some((t) => t.nuTeamId === nuTeamId)) return teams;
    const mine = teams.filter((t) => t.nuId === firm.companyId || t.company === firm.name), legacy = (c2) => /^T\d+/.test(c2) ? c2.replace(/^T\d+/, "") : "", others = new Set(teams.filter((t) => !mine.includes(t)).map((t) => t.tag ?? legacy(t.code)).filter(Boolean)), letters = firm.name.replace(/[^\p{L}]/gu, "").toUpperCase() || "X";
    let tag = mine.map((t) => t.tag).find(Boolean) || "";
    if (!tag) {
      let len = 1;
      while (len < letters.length && others.has(letters.slice(0, len))) len++;
      tag = letters.slice(0, len);
    }
    let code = g.name + " " + tag, n = 2;
    while (teams.some((t) => t.code === code)) code = g.name + " " + tag + " " + n++;
    const planId = mine.find((t) => t.planId)?.planId;
    return [...teams, applyNuTeam({ code, company: firm.name, ...planId ? { planId } : {}, nuTeamId, tag, members: [] }, { companyId: firm.companyId, members: g.members }, [])];
  }
  throw Error("Dieses Team gibt es im Nachunternehmer-Tool nicht.");
}

// app/api/data/route.ts
import { env as env4 } from "cloudflare:workers";
function text2(v, max = 2e3) {
  return String(v ?? "").trim().slice(0, max);
}
function need2(ok, message) {
  if (!ok) throw new Error(message);
}
function date(v) {
  const s = text2(v, 10);
  need2(/^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(+/* @__PURE__ */ new Date(s + "T12:00:00Z")) && (/* @__PURE__ */ new Date(s + "T12:00:00Z")).toISOString().slice(0, 10) === s, "Ung\xFCltiges Datum.");
  return s;
}
function emails(v) {
  const s = text2(v, 1e3);
  need2(!/[\r\n]/.test(s) && s.split(/[;,]/).filter((x) => x.trim()).every((x) => /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(x.trim())), "Bitte E-Mail-Adressen pr\xFCfen (mehrere mit Komma trennen).");
  return s;
}
function integer(v, max = 1e12) {
  const n = Number(v);
  need2(typeof v === "number" && Number.isSafeInteger(n) && n >= 0 && n <= max, "Ung\xFCltiger Geldbetrag.");
  return n;
}
async function purgeStaleDrafts(projectId, user) {
  const data = await readData(projectId), cutoff = new Date(Date.now() - 864e5).toISOString(), stale = new Set(data.reports.filter((r) => r.state === "draft" && r.updatedAt < cutoff).map((r) => r.id));
  for (const r of data.reports) if (r.parentReportId && !stale.has(r.id)) stale.delete(r.parentReportId);
  if (!stale.size) return;
  const now = (/* @__PURE__ */ new Date()).toISOString(), puts = [], deletes = [], keys = [];
  for (const r of data.reports.filter((x) => stale.has(x.id))) {
    const files = data.files.filter((f) => f.reportId === r.id);
    puts.push({ kind: "deletedreport", value: { id: "deleted:" + r.id, report: r, files, reason: "Entwurf nach 24 Stunden automatisch gel\xF6scht", user, at: now } });
    deletes.push(r.id, ...files.map((f) => f.id));
    keys.push(...files.flatMap((f) => [f.key, f.original?.key]).filter((k) => !!k));
  }
  await commit(projectId, "purgeDrafts", user, puts, deletes, `${stale.size} Entw\xFCrfe nach 24 Stunden gel\xF6scht`);
  await Promise.all(keys.map((k) => bucket().delete(k).catch(() => {
  })));
}
function planMaster(m, p) {
  return { name: m.name || p.name, number: m.number || p.number, orderNumber: m.orderNumber, customer: m.customer, address: m.address, foremanName: m.foreman, ...m.measurementEmail ? { measurementEmail: m.measurementEmail } : {}, ...m.invoiceEmail ? { invoiceEmail: m.invoiceEmail } : {} };
}
async function planLinkedTo(planId, exceptId) {
  return db().prepare("SELECT id,json_extract(data,'$.name') AS name FROM records WHERE kind = 'project' AND json_extract(data,'$.planId') = ? AND id != ?").bind(planId, exceptId).first();
}
async function mergePlan(source, targetId) {
  need2(targetId && targetId !== source.id, "Bitte ein anderes Zielprojekt w\xE4hlen.");
  const row = await db().prepare("SELECT data FROM records WHERE id = ? AND kind = 'project'").bind(targetId).first();
  need2(row, "Zielprojekt nicht gefunden.");
  const target = JSON.parse(row.data);
  need2(!target.archivedAt, "Das Zielprojekt ist archiviert. Bitte zuerst wiederherstellen.");
  need2(!(source.planId && target.planId && source.planId !== target.planId), "Beide Projekte sind mit verschiedenen Einteilungs-Projekten verkn\xFCpft. Bitte bei einem zuerst die Verkn\xFCpfung l\xF6sen.");
  const counts = (await db().prepare("SELECT kind,COUNT(*) AS n FROM records WHERE project_id = ? AND kind != 'project' GROUP BY kind").bind(source.id).all()).results;
  const numbers = async (id) => (await db().prepare("SELECT json_extract(data,'$.number') AS number FROM records WHERE project_id = ? AND kind = 'position'").bind(id).all()).results.map((r) => String(r.number));
  const have = new Set(await numbers(targetId)), duplicatePositions = (await numbers(source.id)).filter((n) => have.has(n)).length;
  const teams = target.teams || [], teamsAdded = (source.teams || []).filter((t) => !teams.some((x) => x.code === t.code)), teamConflicts = (source.teams || []).filter((t) => teams.some((x) => x.code === t.code && x.company !== t.company)).map((t) => t.code);
  let planAction = "none", master;
  if (source.planId) {
    const m = target.planId ? void 0 : (await readPlan()).projects.find((x) => x.id === source.planId);
    if (m) {
      planAction = "adopt";
      master = planMaster(m, target);
    } else planAction = "drop";
  }
  const kinds = Object.fromEntries(counts.map((c) => [c.kind, c.n]));
  return { target, teamsAdded, teamConflicts, planAction, master, duplicatePositions, impact: { reports: kinds.report || 0, files: kinds.file || 0, positions: kinds.position || 0, deletedReports: kinds.deletedreport || 0, other: counts.filter((c) => !["report", "file", "position", "deletedreport"].includes(c.kind)).reduce((a, c) => a + c.n, 0) } };
}
async function GET2(request) {
  try {
    const user = await actor(request);
    await syncPlanProjects().catch(() => {
    });
    const project = new URL(request.url).searchParams.get("project") || void 0;
    if (project) await purgeStaleDrafts(project, user).catch(() => {
    });
    return Response.json(await readData(project), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Daten konnten nicht geladen werden." }, { status: 400 });
  }
}
async function POST2(request) {
  try {
    const user = await actor(request);
    need2(Number(request.headers.get("content-length") || 0) < 3e6, "Import ist zu gro\xDF. Bitte aufteilen.");
    const b = await request.json();
    const action = text2(b.action, 50), now = (/* @__PURE__ */ new Date()).toISOString();
    let projectId = text2(b.projectId, 100);
    if (action === "saveProject" && !projectId) {
      const planId = text2(b.project?.planId, 100);
      need2(planId && (await readPlan()).projects.some((m) => m.id === planId), "Projekte werden in der Einteilung angelegt.");
      need2(!await db().prepare("SELECT 1 AS n FROM records WHERE kind = 'project' AND json_extract(data,'$.planId') = ?").bind(planId).first(), "Dieses Projekt ist bereits angelegt.");
      const id2 = crypto.randomUUID(), directory = await readEmployeeDirectory(), p = projectValues(b.project, id2, now), employees = directory.employees;
      p.employees = employees;
      const changed = directory.token.startsWith("legacy-") || JSON.stringify(employees) !== JSON.stringify(directory.employees), next = changed ? { ...directory, employees, token: crypto.randomUUID(), updatedAt: now } : void 0;
      await createProject(p, user, next, directory.token);
      return Response.json({ id: id2 });
    }
    if (action === "listPlanDeleted" || action === "allowPlanProject") {
      await planner(request);
      if (action === "listPlanDeleted") {
        const rows = (await db().prepare("SELECT id,updated_at AS at FROM records WHERE kind = 'plandeleted' ORDER BY updated_at DESC").all()).results, plan = await readPlan();
        return Response.json({ items: rows.map((r) => {
          const planId2 = r.id.slice(8), m2 = plan.projects.find((x) => x.id === planId2);
          return { planId: planId2, name: m2?.name || "", number: m2?.number || "", customer: m2?.customer || "", inPlan: !!m2, at: r.at };
        }) });
      }
      const planId = text2(b.planId, 100);
      need2(planId, "Bitte ein Einteilungs-Projekt w\xE4hlen.");
      const m = (await readPlan()).projects.find((x) => x.id === planId);
      const gone = await db().batch([db().prepare("DELETE FROM records WHERE id = ? AND kind = 'plandeleted'").bind("plandel:" + planId), db().prepare("INSERT INTO audit (id,project_id,action,user,detail,at) VALUES (?,?,?,?,?,?)").bind(crypto.randomUUID(), "system", "Einteilungs-Projekt wieder zugelassen", user, m ? `${m.number || "ohne Nummer"} \xB7 ${m.name}` : planId, now)]);
      need2(gone[0].meta.changes, "Dieses Projekt ist nicht gesperrt.");
      lastSync = 0;
      return Response.json({ ok: true });
    }
    if (["archiveProject", "deleteProject", "projectImpact", "linkProject", "unlinkProject", "mergeImpact", "mergeProjects"].includes(action)) await planner(request);
    need2(projectId, "Bitte ein Projekt ausw\xE4hlen.");
    const revision = await db().prepare("SELECT version FROM project_revisions WHERE id = ?").bind(projectId).first();
    need2(revision, "Projekt nicht gefunden.");
    const data = await readData(projectId), project = data.projects.find((p) => p.id === projectId);
    need2(project, "Projekt nicht gefunden.");
    const puts = [], deletes = [];
    let detail = "", id = "", extra = {}, createdPosition, directoryChange;
    const saveEmployees = (input) => {
      const directory = data.employeeDirectory;
      need2(b.employeeDirectoryToken === directory.token, "Die Daso-Mitarbeiterliste wurde ge\xE4ndert. Bitte Daten aktualisieren und erneut bearbeiten.");
      void input;
      return directory.employees;
    };
    const reportById = (reportId) => {
      const r = data.reports.find((x) => x.id === reportId);
      need2(r, "Aufma\xDF nicht gefunden.");
      return r;
    };
    if (action === "saveProject") {
      need2(b.project.updatedAt === project.updatedAt, "Projekt wurde ge\xE4ndert. Bitte Stammdaten neu \xF6ffnen.");
      puts.push({ kind: "project", value: { ...projectValues({ ...b.project, ...project.planId ? { planId: project.planId, name: project.name, number: project.number, orderNumber: project.orderNumber, customer: project.customer, address: project.address, foremanName: project.foremanName } : {}, timeRates: b.project.timeRates ?? project.timeRates, contactPersons: b.project.contactPersons ?? project.contactPersons }, projectId, now), teams: project.teams || [], employees: project.employees || [], ...project.archivedAt ? { archivedAt: project.archivedAt } : {}, ...project.archivedByPlan ? { archivedByPlan: true } : {} } });
      if (b.project.factor !== project.factor) {
        for (const r of data.reports) puts.push({ kind: "report", value: r });
      }
    } else if (action === "saveProjectTeams") {
      need2(b.updatedAt === project.updatedAt, "Projekt wurde ge\xE4ndert. Bitte aktualisieren.");
      const teams = projectTeams(b.teams, project.teams || [], await planContractors());
      puts.push({ kind: "project", value: { ...project, teams, updatedAt: now } });
      detail = teams.map((t) => t.code).join(", ");
    } else if (action === "addNuTeam") {
      const nuId = String(b.nuTeamId || ""), dir = await readNuDirectory();
      need2(dir, "Das Nachunternehmer-Tool ist nicht verf\xFCgbar.");
      const teams = addNuTeam(project.teams || [], dir, nuId, project.planId || "");
      if (teams !== (project.teams || [])) {
        puts.push({ kind: "project", value: { ...project, teams, updatedAt: now } });
        detail = teams[teams.length - 1].code;
      }
    } else if (action === "saveProjectEmployees") {
      need2(b.updatedAt === project.updatedAt, "Projekt wurde ge\xE4ndert. Bitte aktualisieren.");
      const employees = saveEmployees(b.employees);
      puts.push({ kind: "project", value: { ...project, employees, updatedAt: now } });
      detail = `Daso-Liste f\xFCr alle Projekte \xB7 ${employees.map((e) => e.code).join(", ")}`;
    } else if (action === "saveProjectPeople") {
      need2(b.updatedAt === project.updatedAt, "Projekt wurde ge\xE4ndert. Bitte aktualisieren.");
      const input = b, employees = saveEmployees(input.employees), teams = projectTeams(input.teams, project.teams || [], await planContractors());
      puts.push({ kind: "project", value: { ...project, employees, teams, updatedAt: now } });
      detail = `${employees.length} Daso-Mitarbeiter f\xFCr alle Projekte \xB7 ${teams.length} Nachunternehmer-Teams in diesem Projekt`;
    } else if (action === "addPosition") {
      const details = manualPositionDetails(b.position, data.positions);
      id = crypto.randomUUID();
      createdPosition = { ...details, id, projectId, isSupplement: true };
      puts.push({ kind: "position", value: createdPosition });
      detail = `${details.number} \xB7 ${details.description}`;
    } else if (action === "completeLVDescriptions") {
      const changes = approvedLVDescriptionChanges(projectId, data.positions), expected = b.changes;
      need2(changes.length > 0, "Keine unver\xE4nderten, gepr\xFCften LV-Kurztexte mehr zur \xDCbernahme vorhanden.");
      need2(JSON.stringify(expected) === JSON.stringify(changes), "Das LV wurde inzwischen ge\xE4ndert. Bitte die Vorschau erneut \xF6ffnen.");
      for (const change of changes) {
        const position = data.positions.find((p) => p.id === change.id);
        puts.push({ kind: "position", value: { ...position, description: change.after } });
      }
      id = crypto.randomUUID();
      puts.push({ kind: "lvtextrevision", value: { id, projectId, changes, createdAt: now, author: user } });
      detail = `${changes.length} gepr\xFCfte LV-Kurztexte vervollst\xE4ndigt: ${changes.map((change) => change.number).join(", ")}. Preise, Mengen und bestehende Aufma\xDFe unver\xE4ndert.`;
    } else if (action === "importLV") {
      need2(Array.isArray(b.positions) && b.positions.length > 0 && b.positions.length <= 2e3, "Bitte 1\u20132.000 LV-Positionen importieren.");
      const numbers = /* @__PURE__ */ new Set();
      const positions = b.positions.map((v) => {
        const number = text2(v.number, 80), description = text2(v.description, 3e3), unit = text2(v.unit, 30);
        need2(number && description && unit, "Jede Position ben\xF6tigt Nummer, Bezeichnung und Einheit.");
        need2(!numbers.has(number), "Doppelte LV-Nummer: " + number);
        numbers.add(number);
        return { id: crypto.randomUUID(), projectId, number, description, unit, price: integer(v.price), longText: text2(v.longText, 12e3), planned: v.planned === null || v.planned === void 0 ? null : Number(v.planned) };
      });
      const supplements = data.positions.filter((p) => p.isSupplement);
      need2(!positions.some((p) => supplements.some((s) => positionNumberKey(s.number) === positionNumberKey(p.number))), "Eine importierte Positionsnummer ist bereits als Nachtragsposition vorhanden. Bitte die Nummer in der Importdatei \xE4ndern.");
      deletes.push(...data.positions.filter((p) => !p.isSupplement).map((p) => p.id));
      puts.push(...positions.map((value) => ({ kind: "position", value })));
      detail = `${positions.length} Positionen; ${supplements.length} Nachtragspositionen bleiben erhalten; bisherige Aufma\xDFe behalten ihre Preise.`;
    } else if (action === "saveReport") {
      const v = b.report, clientDraftId = text2(v.clientDraftId, 100), old = v.id ? data.reports.find((r2) => r2.id === v.id) : clientDraftId ? data.reports.find((r2) => r2.clientDraftId === clientDraftId) : void 0;
      need2(!clientDraftId || /^[a-zA-Z0-9_-]+$/.test(clientDraftId), "Ung\xFCltige Entwurfskennung.");
      if (!v.id && old && clientDraftId) return Response.json({ ok: true, id: old.id, reusedDraft: true });
      need2(!clientDraftId || !data.reports.some((r2) => r2.clientDraftId === clientDraftId && r2.id !== old?.id), "Entwurf wurde bereits unter einer anderen Kennung gespeichert.");
      if (v.id) {
        need2(old, "Aufma\xDF nicht gefunden.");
        need2(old.updatedAt === v.updatedAt, "Dieses Aufma\xDF wurde ge\xE4ndert. Bitte neu \xF6ffnen.");
      }
      const kind = reportKind(v);
      need2(["measurement", "extra", "timesheet"].includes(kind), "Ung\xFCltige Formularart.");
      const parentReportId = old?.parentReportId || text2(v.parentReportId, 100), parent = parentReportId ? data.reports.find((r2) => r2.id === parentReportId) : void 0;
      need2(!old || v.parentReportId === void 0 || v.parentReportId === old.parentReportId, "Die Zuordnung zum Aufma\xDF kann nicht ge\xE4ndert werden.");
      if (parentReportId) {
        need2(kind === "extra" && parent && reportKind(parent) === "measurement" && parent.projectId === projectId && parent.id !== old?.id, "Mehraufwand muss zu einem Aufma\xDF dieses Projekts geh\xF6ren.");
      }
      need2(!old || reportKind(old) === kind, "Die Formularart eines gespeicherten Berichts kann nicht ge\xE4ndert werden.");
      const bounds = isTimeReport(v) ? timeReportBounds(v.timeSheet) : null, day = bounds ? bounds.date : date(v.date), end = bounds ? bounds.endDate : date(v.endDate || v.date);
      need2(end >= day, "Das Enddatum darf nicht vor dem Startdatum liegen.");
      if (old && weekOf(old.date) !== weekOf(day)) need2(!data.reports.some((r2) => r2.parentReportId === old.id), "Bitte zuerst die verkn\xFCpften Mehraufwandberichte entfernen.");
      if (parent) need2(day >= parent.date && end <= (parent.endDate || parent.date), "Die Mehraufwandtage m\xFCssen im Zeitraum des zugeh\xF6rigen Aufma\xDFes liegen.");
      if (old && kind === "measurement") need2(data.reports.filter((r2) => r2.parentReportId === old.id).every((r2) => r2.date >= day && (r2.endDate || r2.date) <= end), "Der neue Zeitraum muss die verkn\xFCpften Mehraufwandtage einschlie\xDFen.");
      const area = text2(v.area, 200);
      need2(Array.isArray(v.lines) && v.lines.length <= 500, "Zu viele Positionen.");
      const crew = canonicalCrews(v, project, old || parent, (Math.round((Date.parse(end) - Date.parse(day)) / 864e5) + 1) * 24, isTimeReport(v)), team = crew.team, employeeMembers = crew.employeeMembers || [], teamWork = crew.teamWork || null;
      const lines = isTimeReport(v) ? [] : v.lines.map((l) => {
        const position = data.positions.find((p) => p.id === l.positionId), prior = old?.lines.find((x) => x.id === l.id);
        need2(position || prior, "LV-Position nicht mehr verf\xFCgbar. Bitte neu ausw\xE4hlen.");
        const source = prior || position, quantity = Number(l.quantity), inputRemark = text2(l.remark, 2e3), trigger = remarkAdjustment(inputRemark), basePrice = prior?.basePrice ?? source.price, requested = l.priceAdjustment;
        need2(requested === void 0 || typeof requested === "number" && Number.isFinite(requested), "Ung\xFCltige EP-Anpassung.");
        const priceAdjustment = trigger ? requested === void 0 ? trigger.suggested === void 0 ? void 0 : trigger.sign * trigger.suggested : trigger.sign * Math.abs(requested) : 0, remark = trigger && priceAdjustment !== void 0 ? percentRemark(inputRemark, Math.abs(priceAdjustment)) : inputRemark, price = trigger || prior?.basePrice !== void 0 ? adjustedPrice(basePrice, priceAdjustment ?? 0) : source.price, employeeFactor = prior?.employeeFactor ?? project.factor;
        need2(Number.isFinite(quantity) && quantity >= 0 && quantity <= 1e8, "Mengen m\xFCssen eine g\xFCltige Zahl ab 0 sein.");
        return { id: prior?.id || crypto.randomUUID(), positionId: prior?.positionId || position.id, number: source.number, description: source.description, unit: source.unit, price, ...trigger || prior?.basePrice !== void 0 ? { basePrice, priceAdjustment } : {}, employeePrice: Math.round(price * employeeFactor), employeeFactor, quantity, remark };
      });
      id = old?.id || crypto.randomUUID();
      const r = { id, projectId, ...parentReportId ? { parentReportId } : {}, ...old?.clientDraftId || clientDraftId ? { clientDraftId: old?.clientDraftId || clientDraftId } : {}, ...isTimeReport(v) ? { kind } : old?.kind ? { kind: old.kind } : {}, date: day, endDate: end, team, teamWork, employeeMembers, ...crew.crews ? { crews: crew.crews } : {}, author: text2(v.author || project.foremanName || user, 160), area, note: text2(v.note, 12e3), lines, state: "draft", createdAt: old?.createdAt || now, updatedAt: now };
      if (isTimeReport(v)) {
        r.timeSheet = canonicalTimeSheet(project, { ...r, timeSheet: v.timeSheet }, old);
        r.lines = timeLines(r);
        for (const c of reportCrews(r)) if (c.teamWork) c.teamWork.workers = c.teamWork.workers.map((w, i) => ({ ...w, hours: r.timeSheet.entries.filter((e) => e.workerId === `sub:${c.teamWork.code}:${i}`).reduce((sum, e) => sum + (workMinutes(e) || 0) / 60, 0) }));
      }
      puts.push({ kind: "report", value: r });
      detail = `${day} \xB7 ${team} \xB7 ${area}`;
    } else if (["finalizeReport", "deleteDraft"].includes(action)) {
      const r = reportById(text2(b.id));
      id = r.id;
      need2(!b.updatedAt || r.updatedAt === b.updatedAt, "Aufma\xDF wurde zwischenzeitlich ge\xE4ndert.");
      if (action === "finalizeReport") {
        need2(r.state === "draft" && r.lines.length, "Bitte mindestens eine Leistung eintragen.");
        let finalized = r;
        need2(!measurementHoursIssues(r).length, measurementHoursIssues(r).join(" "));
        if (isTimeReport(r)) {
          finalized = { ...r, timeSheet: canonicalTimeSheet(project, r, r) };
          finalized.lines = timeLines(finalized);
          need2(!timeReadiness(finalized).length, timeReadiness(finalized).join(" "));
        } else need2(!r.lines.some(adjustmentMissing), "Bitte den prozentualen Zu- oder Abschlag an jeder markierten Position eintragen (0 % ist zul\xE4ssig).");
        puts.push({ kind: "report", value: { ...finalized, state: "ready", updatedAt: now } });
      }
      if (action === "deleteDraft") {
        need2(!data.reports.some((child) => child.parentReportId === r.id), "Bitte zuerst die verkn\xFCpften Mehraufwandberichte entfernen.");
        need2(r.state === "draft", "Nur unversandte Entw\xFCrfe k\xF6nnen gel\xF6scht werden.");
        need2(!data.files.some((f) => f.reportId === r.id), "Bitte zuerst die Anlagen entfernen.");
        deletes.push(r.id);
      }
    } else if (action === "linkProject") {
      need2(!project.planId, "Dieses Projekt ist bereits mit der Einteilung verkn\xFCpft.");
      need2(!project.archivedAt, "Archivierte Projekte lassen sich nicht verkn\xFCpfen. Bitte zuerst wiederherstellen.");
      const planId = text2(b.planId, 100), m = (await readPlan()).projects.find((x) => x.id === planId);
      need2(m, "Dieses Projekt gibt es in der Einteilung nicht (mehr).");
      const other = await planLinkedTo(planId, projectId);
      need2(!other, `Dieses Einteilungs-Projekt ist bereits mit \u201E${other?.name}\u201C verkn\xFCpft. Bitte beide Projekte zusammenf\xFChren.`);
      puts.push({ kind: "project", value: { ...project, ...planMaster(m, project), planId, updatedAt: now } });
      detail = `${project.number} \xB7 ${project.name} \xB7 mit Einteilung verkn\xFCpft: ${m.number || "ohne Nummer"} \xB7 ${m.name}`;
    } else if (action === "unlinkProject") {
      need2(project.planId, "Dieses Projekt ist nicht mit der Einteilung verkn\xFCpft.");
      const { planId: _plan, archivedByPlan: _by, ...rest } = project;
      puts.push({ kind: "project", value: { ...rest, updatedAt: now } });
      detail = `${project.number} \xB7 ${project.name} \xB7 Verkn\xFCpfung mit der Einteilung gel\xF6st`;
    } else if (action === "mergeImpact" || action === "mergeProjects") {
      const plan = await mergePlan(project, text2(b.targetId, 100));
      if (action === "mergeImpact") return Response.json({ ok: true, number: project.number, target: { id: plan.target.id, name: plan.target.name, number: plan.target.number }, impact: plan.impact, duplicatePositions: plan.duplicatePositions, teamsAdded: plan.teamsAdded.map((t) => t.code), teamConflicts: plan.teamConflicts, planAction: plan.planAction });
      need2(text2(b.confirmNumber, 100) === project.number, "Bitte die Nummer des Quellprojekts zur Best\xE4tigung eintragen.");
      const { target } = plan, tRev = await db().prepare("SELECT version FROM project_revisions WHERE id = ?").bind(target.id).first();
      need2(tRev, "Zielprojekt nicht gefunden.");
      const sTok = crypto.randomUUID(), tTok = crypto.randomUUID(), guard = "EXISTS (SELECT 1 FROM project_revisions WHERE id = ? AND token = ?) AND EXISTS (SELECT 1 FROM project_revisions WHERE id = ? AND token = ?)", g = [projectId, sTok, target.id, tTok];
      const { planId: _plan, archivedByPlan: _by, ...sourceRest } = project, nextSource = { ...sourceRest, archivedAt: project.archivedAt || now, updatedAt: now };
      const nextTarget = { ...target, ...plan.planAction === "adopt" ? { ...plan.master, planId: project.planId } : {}, teams: [...target.teams || [], ...plan.teamsAdded], updatedAt: now };
      const moved = `${plan.impact.reports} Aufma\xDFe, ${plan.impact.files} Dateien, ${plan.impact.positions} Positionen`;
      const done = await db().batch([
        db().prepare("UPDATE project_revisions SET version = version + 1, token = ? WHERE id = ? AND version = ?").bind(sTok, projectId, revision.version),
        db().prepare("UPDATE project_revisions SET version = version + 1, token = ? WHERE id = ? AND version = ? AND EXISTS (SELECT 1 FROM project_revisions WHERE id = ? AND token = ?)").bind(tTok, target.id, tRev.version, projectId, sTok),
        db().prepare(`UPDATE records SET project_id = ?, data = json_set(data,'$.projectId',?) WHERE project_id = ? AND kind != 'project' AND json_extract(data,'$.projectId') IS NOT NULL AND ${guard}`).bind(target.id, target.id, projectId, ...g),
        db().prepare(`UPDATE records SET project_id = ? WHERE project_id = ? AND kind != 'project' AND ${guard}`).bind(target.id, projectId, ...g),
        db().prepare(`UPDATE records SET data = ?, updated_at = ? WHERE id = ? AND kind = 'project' AND ${guard}`).bind(JSON.stringify(nextTarget), now, target.id, ...g),
        db().prepare(`UPDATE records SET data = ?, updated_at = ? WHERE id = ? AND kind = 'project' AND ${guard}`).bind(JSON.stringify(nextSource), now, projectId, ...g),
        db().prepare(`INSERT INTO audit (id,project_id,action,user,detail,at) SELECT ?,?,?,?,?,? WHERE ${guard}`).bind(crypto.randomUUID(), target.id, "Projekte zusammengef\xFChrt", user, `${project.number} \xB7 ${project.name} \u2192 hierher \xFCbernommen: ${moved}`, now, ...g),
        db().prepare(`INSERT INTO audit (id,project_id,action,user,detail,at) SELECT ?,?,?,?,?,? WHERE ${guard}`).bind(crypto.randomUUID(), projectId, "Projekte zusammengef\xFChrt", user, `${moved} nach ${target.number} \xB7 ${target.name} verschoben, Projekt archiviert`, now, ...g)
      ]);
      need2(done[0].meta.changes && done[1].meta.changes, "Eines der Projekte wurde gleichzeitig ge\xE4ndert. Bitte aktualisieren und erneut versuchen.");
      return Response.json({ ok: true, id: target.id });
    } else if (action === "archiveProject") {
      const archived = b.archived === true, { archivedAt: _old, archivedByPlan: _by, ...rest } = project;
      puts.push({ kind: "project", value: { ...rest, ...archived ? { archivedAt: now } : {}, updatedAt: now } });
      detail = `${project.number} \xB7 ${project.name} \xB7 ${archived ? "archiviert" : "wiederhergestellt"}`;
    } else if (action === "projectImpact" || action === "deleteProject") {
      need2(project.archivedAt, "Bitte das Projekt zuerst archivieren.");
      const impact = { reports: data.reports.length, files: data.files.length }, sensitive = data.reports.length > 0;
      if (action === "projectImpact") return Response.json({ ok: true, impact, sensitive, number: project.number });
      if (sensitive) need2(text2(b.confirmNumber, 100) === project.number, "Bitte die Projektnummer zur Best\xE4tigung eintragen.");
      const keys = data.files.flatMap((f) => [f.key, f.original?.key]).filter((k) => !!k);
      await db().batch([db().prepare("DELETE FROM records WHERE project_id = ?").bind(projectId), db().prepare("DELETE FROM audit WHERE project_id = ?").bind(projectId), db().prepare("DELETE FROM project_revisions WHERE id = ?").bind(projectId), ...project.planId ? [db().prepare("INSERT OR REPLACE INTO records (id,kind,project_id,data,updated_at) VALUES (?,'plandeleted','system','{}',?)").bind("plandel:" + project.planId, now)] : [], db().prepare("INSERT INTO audit (id,project_id,action,user,detail,at) VALUES (?,?,?,?,?,?)").bind(crypto.randomUUID(), "system", "Projekt gel\xF6scht", user, `${project.number} \xB7 ${project.name} \xB7 ${impact.reports} Aufma\xDFe`, now)]);
      await Promise.all(keys.map((k) => bucket().delete(k).catch(() => {
      })));
      return Response.json({ ok: true, id: projectId });
    } else if (action === "deleteReport") {
      const r = reportById(text2(b.id)), reason = text2(b.reason, 2e3);
      id = r.id;
      if (r.state === "ready") await planner(request).catch(() => {
        throw new Error("Abgeschlossene Aufma\xDFe darf nur ein Planer l\xF6schen.");
      });
      need2(reason, "Bitte einen Grund f\xFCr das L\xF6schen angeben.");
      need2(!b.updatedAt || r.updatedAt === b.updatedAt, "Aufma\xDF wurde zwischenzeitlich ge\xE4ndert.");
      need2(!data.reports.some((c) => c.parentReportId === r.id), "Bitte zuerst die verkn\xFCpften Mehraufwandberichte entfernen.");
      const files = data.files.filter((f) => f.reportId === r.id);
      puts.push({ kind: "deletedreport", value: { id: "deleted:" + r.id, report: r, files, reason, user, at: now } });
      deletes.push(r.id, ...files.map((f) => f.id));
      detail = `${r.date} \xB7 ${r.team} \xB7 ${reason}`;
    } else throw new Error("Unbekannte Aktion.");
    await commit(projectId, action, user, puts, deletes, detail, revision.version, directoryChange);
    return Response.json({ ok: true, id, ...extra, ...createdPosition ? { position: createdPosition } : {} });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Speichern fehlgeschlagen." }, { status: 400 });
  }
}
var lastSync = 0;
async function syncPlanProjects() {
  if (Date.now() - lastSync < Number(env4.DASO_PLAN_SYNC_SECONDS ?? 120) * 1e3) return;
  const plan = await readPlan();
  if (!plan.projects.length) return;
  lastSync = Date.now();
  const rows = await db().prepare("SELECT id,kind,data FROM records WHERE kind IN ('project','plandeleted')").all();
  const existing = rows.results.filter((r) => r.kind === "project").map((r) => JSON.parse(r.data)), removed = new Set(rows.results.filter((r) => r.kind === "plandeleted").map((r) => r.id.slice(8)));
  const repaired = await db().prepare("SELECT 1 AS n FROM records WHERE id = 'migration:plan-email-1'").first();
  if (!repaired) {
    for (const m of plan.projects) {
      const p = existing.find((x) => x.planId === m.id);
      if (p && m.email && p.measurementEmail.trim().toLowerCase() === m.email.trim().toLowerCase()) {
        try {
          await commit(p.id, "Aufma\xDF-E-Mail bereinigt", "Montageplanung", [{ kind: "project", value: { ...p, measurementEmail: "", updatedAt: (/* @__PURE__ */ new Date()).toISOString() } }]);
        } catch {
        }
      }
    }
    await db().prepare("INSERT OR IGNORE INTO records (id,kind,project_id,data,updated_at) VALUES ('migration:plan-email-1','migration','system','{}',?)").bind((/* @__PURE__ */ new Date()).toISOString()).run();
  }
  for (const p of existing) {
    if (!p.planId) continue;
    const m = plan.projects.find((x) => x.id === p.planId), now = (/* @__PURE__ */ new Date()).toISOString();
    let next;
    if (m) {
      const master = planMaster(m, p);
      const differs = Object.keys(master).some((k) => (p[k] || "") !== master[k]);
      if (differs || p.archivedByPlan && p.archivedAt) {
        const { archivedAt, archivedByPlan, ...rest } = p;
        next = { ...rest, ...master, ...!archivedByPlan && archivedAt ? { archivedAt } : {}, updatedAt: now };
      }
    } else if (!p.archivedAt) next = { ...p, archivedAt: now, archivedByPlan: true, updatedAt: now };
    if (next) {
      try {
        await commit(p.id, "Projekt mit Montageplanung abgeglichen", "Montageplanung", [{ kind: "project", value: next }]);
      } catch {
      }
    }
  }
  for (const m of plan.projects) {
    if (removed.has(m.id) || existing.some((p) => p.planId === m.id || !p.planId && (m.number && p.number === m.number || p.name.trim().toLowerCase() === m.name.trim().toLowerCase()))) continue;
    try {
      const directory = await readEmployeeDirectory(), now = (/* @__PURE__ */ new Date()).toISOString(), mail = (v) => /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(v.trim()) ? v.trim() : "";
      const base = { id: "", name: m.name, number: m.number || "ohne Nummer", orderNumber: m.orderNumber, customer: m.customer, address: m.address, areas: [], foremanName: m.foreman, contact: m.foreman, measurementEmail: "", invoiceEmail: "", cc: "", contacts: "", factor: 0.9, deadlineDays: 0, deadlineType: "calendar", template: defaultTemplate, hourlyNote: false, timeRates: defaultTimeRates(), planId: m.id, updatedAt: "" };
      const contactPersons = m.contacts.map((c) => ({ id: crypto.randomUUID(), name: c.name, role: c.role, phone: c.phone, email: mail(c.email) }));
      let project;
      try {
        project = projectValues({ ...base, contactPersons }, "plan-" + m.id, now);
      } catch {
        project = projectValues(base, "plan-" + m.id, now);
      }
      project.employees = directory.employees;
      await createProject(project, "Montageplanung", void 0, directory.token);
    } catch {
    }
  }
  const anchor = await db().prepare("SELECT id FROM records WHERE kind = 'project' ORDER BY id LIMIT 1").first();
  if (!anchor) return;
  try {
    const directory = await readEmployeeDirectory(), { employees, incoming, changed } = reconcilePlanEmployees(directory.employees, plan.employees.map((e) => ({ id: e.id, name: e.name })));
    if (changed || incoming.length) await commit(anchor.id, "Mitarbeiter aus Montageplanung", "Montageplanung", [], [], incoming.length + " neu", void 0, { value: { ...directory, employees: incoming.length ? addDirectoryEmployees(employees, incoming) : employees, token: crypto.randomUUID(), updatedAt: (/* @__PURE__ */ new Date()).toISOString() }, expectedToken: directory.token });
  } catch {
  }
  const rows2 = await db().prepare("SELECT data FROM records WHERE kind = 'project'").all();
  const cleaned = await db().prepare("SELECT 1 AS n FROM records WHERE id = 'migration:plan-teams-1'").first();
  const manualGone = await db().prepare("SELECT 1 AS n FROM records WHERE id = 'migration:manual-teams-1'").first();
  const nuDir = await readNuDirectory();
  for (const row of rows2.results) {
    const p = JSON.parse(row.data);
    if (!p.planId) continue;
    const mine = plan.assigned.filter((a) => a.projectId === p.planId), assignedNames = new Set(mine.map((a) => a.name.trim().toLowerCase())), contractorNames = new Set(plan.contractors.map((c) => c.name.trim().toLowerCase()));
    let teams = (p.teams || []).map((t) => ({ ...t }));
    if (!manualGone) teams = teams.filter((t) => t.planId || t.nuId);
    if (!cleaned) {
      const used = new Set((await db().prepare("SELECT data FROM records WHERE kind = 'report' AND project_id = ?").bind(p.id).all()).results.flatMap((r) => reportCrews(JSON.parse(r.data)).map((c) => c.team)));
      teams = teams.filter((t) => !(contractorNames.has(t.company.trim().toLowerCase()) && !assignedNames.has(t.company.trim().toLowerCase()) && teamMembers(t).every((m) => m.hourlyRate === null) && !teamMembers(t).some((m) => m.name) && !used.has(t.code)));
    }
    const codes = new Set(teams.map((t) => t.code)), added = [];
    const doneFirms = /* @__PURE__ */ new Set();
    for (const a of mine) {
      const name = a.name.trim(), workers = [name, ...a.max >= 2 ? [name + " 2"] : []].map((n) => ({ name: n, role: "fitter", hourlyRate: null })), t = teams.find((x) => x.planId === a.contractorId) || teams.find((x) => !x.planId && x.company.trim().toLowerCase() === name.toLowerCase());
      const nts = nuDir ? nuTeams(nuDir, name, p.planId) : null;
      if (nts?.teams.length) {
        if (doneFirms.has(nts.companyId)) {
          for (const list of [teams, added]) for (let i = list.length - 1; i >= 0; i--) if (list[i].planId === a.contractorId && list[i].nuId !== nts.companyId) list.splice(i, 1);
          continue;
        }
        doneFirms.add(nts.companyId);
        const sameFirm = new Set(mine.filter((x) => nuDir && nuTeams(nuDir, x.name.trim(), p.planId)?.companyId === nts.companyId).map((x) => x.contractorId)), norm = (v) => v.trim().normalize("NFKC").toLowerCase().replace(/\s+/g, " ");
        const ofFirm = (x) => !!x.planId && sameFirm.has(x.planId) || x.nuId === nts.companyId, firm = () => [...teams, ...added].filter(ofFirm), letters = name.replace(/[^\p{L}]/gu, "").toUpperCase() || "X", legacy = (c) => /^T\d+/.test(c) ? c.replace(/^T\d+/, "") : "", others = new Set([...teams, ...added].filter((x) => !ofFirm(x)).map((x) => x.tag ?? legacy(x.code)).filter(Boolean));
        let tag = firm().map((x) => x.tag).find(Boolean) || "";
        if (!tag) {
          let len = 1;
          while (len < letters.length && others.has(letters.slice(0, len))) len++;
          tag = letters.slice(0, len);
        }
        const old = firm().filter((x) => !x.nuTeamId);
        for (const g of nts.teams) {
          const nu = { companyId: nts.companyId, members: g.members };
          let hit = firm().find((x) => x.nuTeamId === g.id);
          if (!hit) {
            const names = new Set(g.members.map((m) => norm(m.name)));
            hit = old.find((x) => teamMembers(x).some((m) => names.has(norm(m.name))));
            if (hit) old.splice(old.indexOf(hit), 1);
          }
          if (hit) {
            hit.planId = a.contractorId;
            hit.company = name;
            hit.nuTeamId = g.id;
            hit.tag = hit.tag || tag;
            if (/^T\d+/.test(hit.code)) {
              let code2 = g.name + " " + hit.tag, n2 = 2;
              while ([...teams, ...added].some((x) => x !== hit && x.code === code2)) code2 = g.name + " " + hit.tag + " " + n2++;
              codes.delete(hit.code);
              codes.add(code2);
              hit.legacyCodes = [.../* @__PURE__ */ new Set([...hit.legacyCodes || [], hit.code])];
              hit.code = code2;
            }
            Object.assign(hit, applyNuTeam(hit, nu, teamMembers(hit)));
            continue;
          }
          let code = g.name + " " + tag, n = 2;
          while (codes.has(code)) code = g.name + " " + tag + " " + n++;
          codes.add(code);
          added.push(applyNuTeam({ code, company: name, planId: a.contractorId, nuTeamId: g.id, tag, members: [] }, nu, []));
        }
        const live = new Set(nts.teams.map((g) => g.id));
        for (const list of [teams, added]) for (let i = list.length - 1; i >= 0; i--) {
          const x = list[i];
          if (ofFirm(x) && (x.nuTeamId ? !live.has(x.nuTeamId) : old.includes(x))) list.splice(i, 1);
        }
        continue;
      }
      if (nuDir) {
        for (const list of [teams, added]) for (let i = list.length - 1; i >= 0; i--) if (list[i].planId === a.contractorId && !list[i].nuTeamId) list.splice(i, 1);
        continue;
      }
      const nt = nuDir ? nuTeam(nuDir, name, p.planId) : null;
      if (t) {
        t.planId = a.contractorId;
        t.company = name;
        if (!teamMembers(t).some((m) => m.name)) t.members = workers;
        if (nt) Object.assign(t, applyNuTeam(t, nt, teamMembers(t)));
      } else if (name) {
        let n = 1;
        while ([...codes].some((c) => c.match(/^T(\d+)/)?.[1] === String(n))) n++;
        const letters = name.replace(/[^\p{L}]/gu, "").toUpperCase(), tags = new Set([...codes].map((c) => c.replace(/^T\d+/, "")));
        let len = Math.min(1, letters.length);
        while (len < letters.length && tags.has(letters.slice(0, len))) len++;
        const code = "T" + n + letters.slice(0, len);
        codes.add(code);
        added.push(nt ? applyNuTeam({ code, company: name, planId: a.contractorId, members: workers }, nt, workers) : { code, company: name, planId: a.contractorId, members: workers });
      }
    }
    if (nuDir) for (let i = teams.length - 1; i >= 0; i--) {
      const t = teams[i];
      if (t.nuTeamId) continue;
      const firm = nuTeams(nuDir, t.company, p.planId), names = new Set(teamMembers(t).map((m) => m.name.trim().toLowerCase())), g = firm?.teams.find((x) => x.members.some((m) => names.has(m.name.trim().toLowerCase())));
      teams.splice(i, 1);
      if (g && !teams.some((x) => x.nuTeamId === g.id) && !added.some((x) => x.nuTeamId === g.id)) {
        try {
          const all = addNuTeam([...teams, ...added], nuDir, g.id, p.planId), fresh = all[all.length - 1];
          fresh.legacyCodes = [.../* @__PURE__ */ new Set([...t.legacyCodes || [], t.code])];
          added.push(fresh);
        } catch {
        }
      }
    }
    if (nuDir) for (let i = teams.length - 1; i >= 0; i--) {
      const t = teams[i];
      if (!t.nuTeamId || !t.nuId || doneFirms.has(t.nuId)) continue;
      const firm = nuDir.companies.find((c) => c.id === t.nuId && !c.archived), g = firm && nuTeams(nuDir, firm.name, p.planId)?.teams.find((x) => x.id === t.nuTeamId);
      if (!g) teams.splice(i, 1);
      else Object.assign(t, applyNuTeam(t, { companyId: t.nuId, members: g.members }, teamMembers(t)));
    }
    const next = [...teams, ...added];
    if (JSON.stringify(next) !== JSON.stringify(p.teams || [])) {
      try {
        await commit(p.id, "Nachunternehmer aus Montageplanung", "Montageplanung", [{ kind: "project", value: { ...p, teams: next, updatedAt: (/* @__PURE__ */ new Date()).toISOString() } }], [], added.map((t) => t.company).join(", "));
      } catch {
      }
    }
  }
  if (!cleaned) await db().prepare("INSERT OR IGNORE INTO records (id,kind,project_id,data,updated_at) VALUES ('migration:plan-teams-1','migration','system','{}',?)").bind((/* @__PURE__ */ new Date()).toISOString()).run();
  if (!manualGone) await db().prepare("INSERT OR IGNORE INTO records (id,kind,project_id,data,updated_at) VALUES ('migration:manual-teams-1','migration','system','{}',?)").bind((/* @__PURE__ */ new Date()).toISOString()).run();
}
function projectValues(v, id, now) {
  need2(v && text2(v.name) && text2(v.number), "Projektname und Projektnummer fehlen.");
  const factor = Number(v.factor);
  need2(Number.isFinite(factor) && factor >= 0 && factor <= 1, "Mitarbeiterfaktor muss zwischen 0 und 1 liegen.");
  const days = integer(v.deadlineDays ?? 0, 90), contactPersons = validateProjectContacts(v.contactPersons);
  return { id, name: text2(v.name, 200), foremanName: text2(v.foremanName, 160), number: text2(v.number, 100), orderNumber: text2(v.orderNumber, 100), customer: text2(v.customer, 200), address: text2(v.address, 1e3), areas: [...new Set((v.areas || []).map((x) => text2(x, 200)).filter(Boolean))].slice(0, 100), teams: projectTeams(v.teams || []), employees: projectEmployees(v.employees || []), measurementEmail: emails(v.measurementEmail), invoiceEmail: emails(v.invoiceEmail), cc: emails(v.cc), contact: text2(v.contact, 200) || text2(v.foremanName, 160), ...v.planId ? { planId: text2(v.planId, 100) } : {}, contacts: contactPersons === void 0 ? text2(v.contacts, 5e3) : contactText(contactPersons), ...contactPersons === void 0 ? {} : { contactPersons }, factor, deadlineDays: days, deadlineType: v.deadlineType === "working" ? "working" : "calendar", template: text2(v.template || defaultTemplate, 2e4), hourlyNote: !!v.hourlyNote, timeRates: validateTimeRates(v.timeRates), updatedAt: now };
}
async function planContractors() {
  try {
    return (await readPlan()).contractors;
  } catch {
    return [];
  }
}
function projectTeams(_input, previous = [], _contractors = []) {
  return previous;
}
function projectEmployees(input, previous = []) {
  need2(Array.isArray(input) && input.length <= 500, "Bitte h\xF6chstens 500 Mitarbeiter hinterlegen.");
  const ids = /* @__PURE__ */ new Set();
  const employees = input.map((e) => {
    const id = text2(e.id, 100), prior = findEmployee(previous, id), linked = !!prior?.planId, firstName = linked ? prior.firstName : text2(e.firstName, 80), lastName = linked ? prior.lastName : text2(e.lastName, 80);
    need2(id !== TRIAL_EMPLOYEE_ID && id && !ids.has(id), "Mitarbeiter-ID fehlt oder ist doppelt.");
    ids.add(id);
    need2(firstName && lastName && /^[\p{L}]/u.test(firstName) && /^[\p{L}]/u.test(lastName), "Bitte Vor- und Nachname vollst\xE4ndig eintragen.");
    return { id: prior?.id || id, firstName, lastName, code: "", ...prior?.legacyIds?.length ? { legacyIds: prior.legacyIds } : {}, ...prior?.planId ? { planId: prior.planId } : {}, ...prior?.inactive ? { inactive: true } : {} };
  });
  for (const prior of previous) if (prior.planId && !employees.some((e) => e.id === prior.id)) employees.push({ id: prior.id, firstName: prior.firstName, lastName: prior.lastName, code: "", ...prior.legacyIds?.length ? { legacyIds: prior.legacyIds } : {}, planId: prior.planId, ...prior.inactive ? { inactive: true } : {} });
  need2(new Set(employees.map((e) => e.id)).size === employees.length, "Mitarbeiter wurde mehrfach eingetragen.");
  return assignEmployeeCodes(employees, previous);
}

// app/api/files/route.ts
var route_exports3 = {};
__export(route_exports3, {
  DELETE: () => DELETE,
  GET: () => GET3,
  POST: () => POST3
});

// lib/file-names.ts
function asciiFileName(name) {
  return name.replace(/ß/g, "ss").replace(/ẞ/g, "SS").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\x20-\x7e]|["\\]/g, "_");
}
function contentDisposition(name, inline = false) {
  const safe = name.replace(/[\r\n\u0000]/g, "");
  return `${inline ? "inline" : "attachment"}; filename="${asciiFileName(safe)}"; filename*=UTF-8''${encodeURIComponent(safe)}`;
}

// app/api/files/route.ts
async function getFile(id) {
  const row = await db().prepare("SELECT data FROM records WHERE id = ? AND kind = ?").bind(id, "file").first();
  if (!row) throw new Error("Datei nicht gefunden.");
  return JSON.parse(row.data);
}
async function GET3(request) {
  try {
    await actor(request);
    const stored = await getFile(new URL(request.url).searchParams.get("id") || ""), file = new URL(request.url).searchParams.get("original") === "1" && stored.original ? { ...stored, ...stored.original } : stored;
    const inline = new URL(request.url).searchParams.get("inline") === "1" && /^(application\/pdf|image\/(png|jpeg|gif|webp|avif))$/.test(file.mime);
    const obj = await bucket().get(file.key);
    if (!obj) throw new Error("Datei nicht verf\xFCgbar.");
    return new Response(obj.body, { headers: { "Content-Type": file.mime || "application/octet-stream", "Content-Disposition": contentDisposition(file.name, inline), "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Datei konnte nicht geladen werden." }, { status: 400 });
  }
}
async function POST3(request) {
  let key2 = "", originalKey = "";
  try {
    const user = await actor(request);
    const form = await request.formData(), upload = form.get("file");
    if (!(upload instanceof File) || !upload.size || upload.size > 20 * 1024 * 1024) throw new Error("Datei muss zwischen 1 Byte und 20 MB gro\xDF sein.");
    const projectId = String(form.get("projectId") || ""), reportId = String(form.get("reportId") || ""), kind = String(form.get("kind") || "attachment");
    if (!["attachment", "longtext"].includes(kind)) throw new Error("Unbekannter Dateityp.");
    const revision = await db().prepare("SELECT version FROM project_revisions WHERE id = ?").bind(projectId).first();
    if (!revision) throw new Error("Projekt nicht gefunden.");
    const data = await readData(projectId);
    if (kind === "attachment" && !data.reports.some((r) => r.id === reportId)) throw new Error("Bitte Aufma\xDF zuerst speichern.");
    const normalized = kind === "attachment" && form.get("orientationNormalized") === "1" && /^(application\/pdf|image\/(png|jpeg))$/.test(upload.type), original = form.get("originalFile");
    if (original !== null && (!(original instanceof File) || !normalized || !original.size || original.size > 20 * 1024 * 1024)) throw Error("Originalanlage ist ung\xFCltig.");
    const id = crypto.randomUUID();
    key2 = `${projectId}/${id}`;
    const meta = { id, projectId, reportId, kind, ...normalized ? { orientationNormalized: true } : {}, name: upload.name.replace(/[\r\n]/g, "").slice(0, 200), mime: upload.type || "application/octet-stream", size: upload.size, key: key2, createdAt: (/* @__PURE__ */ new Date()).toISOString() };
    if (original instanceof File) {
      originalKey = key2 + ":original";
      meta.original = { key: originalKey, name: original.name.replace(/[\r\n]/g, "").slice(0, 200), mime: original.type || "application/octet-stream", size: original.size };
      await bucket().put(originalKey, await original.arrayBuffer(), { httpMetadata: { contentType: meta.original.mime } });
    }
    await bucket().put(key2, await upload.arrayBuffer(), { httpMetadata: { contentType: meta.mime } });
    await commit(projectId, "Datei hochgeladen", user, [{ kind: "file", value: meta }], [], meta.name, revision.version);
    return Response.json(meta);
  } catch (e) {
    if (key2) await bucket().delete(key2).catch(() => {
    });
    if (originalKey) await bucket().delete(originalKey).catch(() => {
    });
    return Response.json({ error: e instanceof Error ? e.message : "Upload fehlgeschlagen." }, { status: 400 });
  }
}
async function DELETE(request) {
  try {
    const user = await actor(request), file = await getFile(new URL(request.url).searchParams.get("id") || "");
    const revision = await db().prepare("SELECT version FROM project_revisions WHERE id = ?").bind(file.projectId).first();
    if (file.kind !== "attachment" && file.kind !== "longtext") throw new Error("Alte Versand- und R\xFCcklaufnachweise bleiben erhalten.");
    await commit(file.projectId, "Datei entfernt", user, [], [file.id], file.name, revision?.version);
    await bucket().delete(file.key);
    if (file.original) await bucket().delete(file.original.key);
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "L\xF6schen fehlgeschlagen." }, { status: 400 });
  }
}

// app/api/plan/route.ts
var route_exports4 = {};
__export(route_exports4, {
  GET: () => GET4
});
async function GET4(request) {
  try {
    await actor(request);
    const q = new URL(request.url).searchParams, project = q.get("project"), day = q.get("day");
    if (project && q.get("people") === "1") return Response.json({ employees: await readPlanPeople(project) }, { headers: { "Cache-Control": "no-store" } });
    if (project && day) return Response.json(await readPlanDay(project, day), { headers: { "Cache-Control": "no-store" } });
    return Response.json(await readPlan(), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Montageplanung nicht erreichbar." }, { status: 400 });
  }
}

// app/api/me/route.ts
var route_exports5 = {};
__export(route_exports5, {
  GET: () => GET5
});
async function GET5(request) {
  try {
    const user = await identity(request);
    return Response.json({ role: user.role, name: user.name, canPurge: canPurge(user) }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Bitte anmelden." }, { status: 400 });
  }
}

// app/api/contractors/route.ts
var route_exports6 = {};
__export(route_exports6, {
  GET: () => GET6
});

// lib/types.ts
var emptyData = { projects: [], positions: [], reports: [], files: [], audit: [] };

// app/api/contractors/route.ts
async function GET6(request) {
  try {
    await actor(request);
    const week = new URL(request.url).searchParams.get("week") || "";
    if (!/^\d{4}-W\d{2}$/.test(week) || weekOf(weekStart(week)) !== week) throw Error("Bitte eine g\xFCltige Kalenderwoche ausw\xE4hlen.");
    const start = weekStart(week), end = offsetDate(start, 6);
    const rows = await db().prepare("SELECT id,kind,data FROM records WHERE kind = 'project' OR id = ? OR (kind = 'report' AND json_extract(data, '$.date') <= ? AND COALESCE(json_extract(data, '$.endDate'),json_extract(data, '$.date')) >= ?)").bind(COMPANY_ID, end, start).all();
    const projects = [], reports = [];
    let company = defaultCompany();
    for (const row of rows.results) {
      const value = JSON.parse(row.data);
      if (row.kind === "project") projects.push(value);
      else if (row.kind === "report") reports.push(value);
      else if (row.id === COMPANY_ID) company = value;
    }
    const data = normalizeFinancialData({ ...emptyData, projects, reports, company });
    return Response.json({ projects: data.projects, reports: data.reports, company: data.company }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Auswertung konnte nicht geladen werden." }, { status: 400 });
  }
}

// app/api/archive/route.ts
var route_exports7 = {};
__export(route_exports7, {
  GET: () => GET7,
  POST: () => POST4
});
var fail = (e, status = 400) => Response.json({ error: e instanceof Error ? e.message : "Aktion fehlgeschlagen." }, { status });
async function GET7(request) {
  try {
    await identity(request);
    const project = new URL(request.url).searchParams.get("project") || "";
    if (!project) throw Error("Bitte ein Projekt ausw\xE4hlen.");
    const rows = (await db().prepare("SELECT id,data FROM records WHERE project_id = ? AND kind = 'deletedreport'").bind(project).all()).results;
    const archive = rows.map((r) => {
      const v = JSON.parse(r.data);
      return { id: r.id, date: v.report.date, endDate: v.report.endDate, team: v.report.team, reason: v.reason, user: v.user, at: v.at, files: v.files.length };
    }).sort((a, b) => b.at.localeCompare(a.at));
    return Response.json({ archive }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return fail(e);
  }
}
async function POST4(request) {
  try {
    const user = await identity(request);
    if (!canPurge(user)) return fail(Error("Endg\xFCltig l\xF6schen d\xFCrfen nur freigeschaltete Personen."), 403);
    const b = await request.json();
    if (!b.projectId || !b.id?.startsWith("deleted:")) throw Error("Eintrag nicht gefunden.");
    const row = await db().prepare("SELECT data FROM records WHERE id = ? AND project_id = ? AND kind = 'deletedreport'").bind(b.id, b.projectId).first();
    if (!row) throw Error("Eintrag nicht gefunden.");
    const v = JSON.parse(row.data), keys = v.files.flatMap((f) => [f.key, f.original?.key]).filter((k) => !!k);
    await db().batch([
      db().prepare("DELETE FROM records WHERE id = ? AND project_id = ? AND kind = 'deletedreport'").bind(b.id, b.projectId),
      db().prepare("INSERT INTO audit (id,project_id,action,user,detail,at) VALUES (?,?,?,?,?,?)").bind(crypto.randomUUID(), b.projectId, "purgeReport", user.email || user.name, `${v.report.date} \xB7 ${v.report.team} \xB7 endg\xFCltig gel\xF6scht (Grund: ${v.reason})`, (/* @__PURE__ */ new Date()).toISOString())
    ]);
    await Promise.all(keys.map((k) => bucket().delete(k).catch(() => {
    })));
    return Response.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}

// app/api/nu-teams/route.ts
var route_exports8 = {};
__export(route_exports8, {
  GET: () => GET8
});
async function GET8(request) {
  try {
    await actor(request);
    const dir = await readNuDirectory();
    return Response.json({ available: !!dir, firms: dir ? nuTeamChoices(dir) : [] }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Nachunternehmer-Tool nicht erreichbar." }, { status: 400 });
  }
}

// tests/runtime-worker.ts
var routes = { "/api/company": route_exports, "/api/files": route_exports3, "/api/plan": route_exports4, "/api/me": route_exports5, "/api/contractors": route_exports6, "/api/archive": route_exports7, "/api/nu-teams": route_exports8 };
var runtime_worker_default = { fetch(request) {
  const handler = (routes[new URL(request.url).pathname] || route_exports2)[request.method];
  return handler ? handler(request) : new Response("Not found", { status: 404 });
} };
export {
  runtime_worker_default as default
};
