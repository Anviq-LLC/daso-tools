import { createRequire as testCreateRequire } from 'node:module'; const require = testCreateRequire(import.meta.url);

// lib/ids.ts
function randomId() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = bytes[6] & 15 | 64;
  bytes[8] = bytes[8] & 63 | 128;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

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

// lib/team-members.ts
var workerRate = (work, worker) => worker.hourlyRate !== void 0 ? worker.hourlyRate : work.hourlyRate ?? null;

// lib/report-crews.ts
function reportCrews(report) {
  return report.crews?.length ? report.crews : [{ id: "primary", team: report.team, employeeMembers: report.employeeMembers || [], teamWork: report.teamWork || null, share: 1e4 }];
}

// lib/time-reports.ts
var reportKind = (report) => report.kind || "measurement";
var isTimeReport = (report) => reportKind(report) !== "measurement";
var reportLabel = (report) => ({ measurement: "Aufma\xDF", extra: "Mehraufwand", timesheet: "Stundenzettel" })[reportKind(report)];
var roleLabel = (role) => role === "foreman" ? "Obermonteur" : "Monteur";
var allowanceLabel = "Anfahrts-/\xDCbernachtungspauschale";
var allowanceCount = (entry) => entry.allowanceQuantity ?? entry.travelQuantity + entry.overnightQuantity;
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
    for (const key of Object.keys(result[role])) {
      if (key === "costHourly") {
        result[role].costHourly = null;
        continue;
      }
      if (key === "allowanceCost") {
        result[role].allowanceCost = 0;
        continue;
      }
      const n = value[key];
      if (n === null && ["billingHourly", "allowanceCost", "allowanceBilling", "travelBilling", "overnightBilling"].includes(key)) {
        Object.assign(result[role], { [key]: null });
        continue;
      }
      if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 0 || n > 1e8) throw Error("S\xE4tze m\xFCssen g\xFCltige Eurobetr\xE4ge mit h\xF6chstens zwei Nachkommastellen sein.");
      Object.assign(result[role], { [key]: n });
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
var timeCostLabel = (_report) => "Nachunternehmerkosten";
var weekdayShort = (date) => (/* @__PURE__ */ new Date(date + "T12:00:00Z")).toLocaleDateString("de-DE", { weekday: "short", timeZone: "UTC" }).replace(/\.$/, "");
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
function projectPricedReport(report, project) {
  if (!isTimeReport(report) || !report.timeSheet || report.state !== "draft") return report;
  const workers = timeWorkers(report), timeSheet = { ...report.timeSheet, entries: report.timeSheet.entries.map((entry) => {
    const worker = workers.find((w) => w.id === entry.workerId);
    if (!worker) return entry;
    const current = entryRates(project, worker, entry.role), { billingHourlyOverride, billingHourlyBase, allowanceBillingOverride, allowanceBillingBase, ...rest } = entry;
    return { ...rest, rates: { ...entry.rates || current, costHourly: worker.contractorRate !== void 0 ? entry.rates?.costHourly ?? current.costHourly : null, billingHourly: current.billingHourly, ...entry.allowanceQuantity !== void 0 ? { allowanceBilling: current.allowanceBilling, allowanceCost: 0 } : {}, ...worker.contractorRate === void 0 ? { allowanceCost: 0, travelCost: 0, overnightCost: 0 } : {} } };
  }) };
  const next = { ...report, timeSheet };
  return { ...next, lines: timeLines(next) };
}
function editTimeEntry(entry, patch, project, worker) {
  const next = { ...entry, ...patch }, roleChanged = patch.role && patch.role !== entry.role, current = entryRates(project, worker, next.role);
  next.rates = { ...roleChanged ? current : entry.rates || current, billingHourly: current.billingHourly, allowanceBilling: current.allowanceBilling, allowanceCost: 0, ...worker.contractorRate === void 0 ? { costHourly: null, allowanceCost: 0, travelCost: 0, overnightCost: 0 } : {} };
  if (patch.allowanceQuantity !== void 0 && entry.allowanceQuantity === void 0) next.rates.allowanceCost = current.allowanceCost;
  delete next.billingHourlyOverride;
  delete next.billingHourlyBase;
  delete next.allowanceBillingOverride;
  delete next.allowanceBillingBase;
  return next;
}
function copyTimeEntry(source, target, project, worker) {
  return editTimeEntry(target, { role: source.role, start: source.start, end: source.end, pauseMinutes: source.pauseMinutes, interruptionMinutes: 0, interruptionNote: "", task: source.task, allowanceQuantity: allowanceCount(source), travelQuantity: 0, overnightQuantity: 0 }, project, worker);
}
function newTimeEntry(project, report, date, worker) {
  return { id: randomId(), date, workerId: worker.id, name: worker.name, code: worker.code, role: worker.role || "fitter", start: "", end: "", pauseMinutes: 0, task: "", allowanceQuantity: report.parentReportId ? 0 : 1, travelQuantity: 0, overnightQuantity: 0, rates: entryRates(project, worker, worker.role || "fitter") };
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
function timePricingComplete(report) {
  return !isTimeReport(report) || !!report.timeSheet?.entries.length && report.timeSheet.entries.every((e) => workMinutes(e) !== null && e.rates?.billingHourly != null && (e.allowanceQuantity !== void 0 ? !e.allowanceQuantity || e.rates?.allowanceBilling != null : (!e.travelQuantity || e.rates?.travelBilling != null) && (!e.overnightQuantity || e.rates?.overnightBilling != null)));
}
function timeRevenueAvailable(report) {
  return !isTimeReport(report) || !!report.timeSheet?.entries.some((entry) => workMinutes(entry) !== null && entry.rates?.billingHourly != null || (entry.allowanceQuantity !== void 0 ? entry.allowanceQuantity > 0 && entry.rates?.allowanceBilling != null : entry.travelQuantity > 0 && entry.rates?.travelBilling != null || entry.overnightQuantity > 0 && entry.rates?.overnightBilling != null));
}
function timeDayReport(report, date) {
  const day = reportDays(report).find((day2) => day2.date === date);
  if (!day) return null;
  return isTimeReport(day) && day.timeSheet ? { ...day, date, endDate: date, timeSheet: { ...day.timeSheet, mode: "day", anchorDate: date } } : day;
}
function canonicalTimeSheet(project, report, old) {
  const input = report.timeSheet;
  if (!input || !["day", "week"].includes(input.mode) || !Array.isArray(input.entries) || input.entries.length > 140) throw Error("Bitte Tages- oder Wochenbericht mit h\xF6chstens 140 Eintr\xE4gen w\xE4hlen.");
  const anchorDate = calendarDate(input.anchorDate), allowed = new Set(timeDates(anchorDate, input.mode)), workers = timeWorkers(report), seen = /* @__PURE__ */ new Set(), ids = /* @__PURE__ */ new Set(), prior = old?.timeSheet;
  const entries = input.entries.map((e) => {
    const date = calendarDate(e.date);
    if (!allowed.has(date)) throw Error("Arbeitstag geh\xF6rt nicht zum gew\xE4hlten Berichtszeitraum.");
    const worker = workers.find((w) => w.id === e.workerId);
    if (!worker) throw Error("Bitte die Besetzung f\xFCr den Arbeitstag neu ausw\xE4hlen.");
    const identity = date + "|" + worker.id;
    if (seen.has(identity)) throw Error("Ein Mitarbeiter darf pro Tag nur einmal eingetragen werden.");
    seen.add(identity);
    if (!["foreman", "fitter"].includes(e.role)) throw Error("Bitte Monteur oder Obermonteur ausw\xE4hlen.");
    const whole = (v) => {
      const n = typeof v === "string" && v.trim() !== "" ? Number(v.replace(",", ".")) : v;
      return typeof n === "number" && Number.isFinite(n) ? n : v;
    };
    e = { ...e, pauseMinutes: whole(e.pauseMinutes ?? 0), ...e.interruptionMinutes == null ? { interruptionMinutes: 0 } : { interruptionMinutes: whole(e.interruptionMinutes) }, ...e.allowanceQuantity !== void 0 && e.allowanceQuantity !== null ? { allowanceQuantity: whole(e.allowanceQuantity) } : { allowanceQuantity: void 0, travelQuantity: whole(e.travelQuantity ?? 0), overnightQuantity: whole(e.overnightQuantity ?? 0) } };
    for (const [label, value] of [["Pause", e.pauseMinutes], ["Unterbrechung", e.interruptionMinutes ?? 0], ...e.allowanceQuantity !== void 0 ? [["Pauschale", e.allowanceQuantity]] : [["Anfahrt", e.travelQuantity], ["\xDCbernachtung", e.overnightQuantity]]]) if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1440) throw Error(`${label} muss eine g\xFCltige Zahl sein (${worker.code} \xB7 ${date}, Wert: ${JSON.stringify(value) ?? "leer"}).`);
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
    for (const key of ["billingHourly", "travelBilling", "overnightBilling", "allowanceCost", "allowanceBilling"]) if (rates[key] == null) rates[key] = current[key] ?? null;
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
    return { id, date, workerId: worker.id, name: worker.name, code: worker.code, role: e.role, start: e.start, end: e.end, pauseMinutes: e.pauseMinutes, ...e.interruptionMinutes ? { interruptionMinutes: e.interruptionMinutes, interruptionNote: String(e.interruptionNote || "").trim().slice(0, 500) } : {}, task: String(e.task || "").trim().slice(0, 6e3), ...e.allowanceQuantity !== void 0 ? { allowanceQuantity: e.allowanceQuantity, travelQuantity: 0, overnightQuantity: 0 } : { travelQuantity: e.travelQuantity, overnightQuantity: e.overnightQuantity }, rates };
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
var lineCustomerValue = (line) => line.exactMinutes === void 0 ? Math.round(line.quantity * line.price) : Math.floor((line.exactMinutes * line.price + 30) / 60);
function timeCost(report) {
  const subIds = new Set(timeWorkers(report).filter((w) => w.contractorRate !== void 0).map((w) => w.id));
  if (!subIds.size) return null;
  if (report.parentReportId) return 0;
  const entries = (report.timeSheet?.entries || []).filter((e) => report.teamWork && !report.crews?.length || subIds.has(e.workerId));
  if (!entries.length) return null;
  let cost = 0;
  for (const e of entries) {
    const minutes = workMinutes(e);
    if (minutes === null || !e.rates || e.rates.costHourly == null) return null;
    cost += Math.floor((minutes * e.rates.costHourly + 30) / 60) + (e.allowanceQuantity !== void 0 ? e.allowanceQuantity * (report.state === "ready" ? e.rates.allowanceCost || 0 : 0) : e.travelQuantity * e.rates.travelCost + e.overnightQuantity * e.rates.overnightCost);
  }
  return cost;
}
function reportDays(report) {
  if (!isTimeReport(report) || !report.timeSheet?.entries.length) return [report];
  return [...new Set(report.timeSheet.entries.map((e) => e.date))].sort().map((date) => {
    const entries = report.timeSheet.entries.filter((e) => e.date === date), workerIds = new Set(entries.map((e) => e.workerId)), day = { ...report, date, endDate: date, timeSheet: { ...report.timeSheet, entries }, employeeMembers: report.employeeMembers?.filter((m) => workerIds.has(m.employeeId)) };
    return { ...day, lines: timeLines(day) };
  });
}
function withTimeCrew(report, project, patch) {
  const next = { ...report, ...patch };
  if (!isTimeReport(next) || !next.timeSheet) return next;
  const previousWorkers = new Set(timeWorkers(report).map((w) => w.id)), workers = timeWorkers(next), dates = next.timeSheet.entries.length ? [...new Set(next.timeSheet.entries.map((e) => e.date))] : next.timeSheet.mode === "day" ? [next.timeSheet.anchorDate] : [];
  next.timeSheet = { ...next.timeSheet, entries: dates.flatMap((date) => workers.filter((worker) => !next.parentReportId || !previousWorkers.has(worker.id) || next.timeSheet.entries.some((e) => e.date === date && e.workerId === worker.id)).map((worker) => next.timeSheet.entries.find((e) => e.date === date && e.workerId === worker.id) || newTimeEntry(project, next, date, worker))) };
  next.lines = timeLines(next);
  return next;
}
export {
  allowanceCount,
  allowanceLabel,
  billedMinutes,
  calendarDate,
  canonicalTimeSheet,
  combinedRoleRates,
  copyTimeEntry,
  defaultTimeRates,
  editTimeEntry,
  entryRates,
  isTimeReport,
  lineCustomerValue,
  newTimeEntry,
  offsetDate,
  projectPricedReport,
  projectTimeRates,
  reportDays,
  reportKind,
  reportLabel,
  roleLabel,
  timeCost,
  timeCostLabel,
  timeDates,
  timeDayReport,
  timeLines,
  timePricingComplete,
  timeReadiness,
  timeReportBounds,
  timeRevenueAvailable,
  timeWorkers,
  validateTimeRates,
  weekdayShort,
  withTimeCrew,
  workMinutes
};
