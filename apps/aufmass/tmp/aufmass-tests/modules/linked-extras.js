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

// lib/team-members.ts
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

// lib/report-crews.ts
function reportCrews(report) {
  return report.crews?.length ? report.crews : [{ id: "primary", team: report.team, employeeMembers: report.employeeMembers || [], teamWork: report.teamWork || null, share: 1e4 }];
}
function crewWorkers(crew) {
  return crew.teamWork ? crew.teamWork.workers.map((w, i) => ({ id: `sub:${crew.teamWork.code}:${i}`, name: w.name })) : crew.employeeMembers.map((m) => ({ id: m.employeeId, name: m.name }));
}

// lib/time-reports.ts
var reportKind = (report) => report.kind || "measurement";
var isTimeReport = (report) => reportKind(report) !== "measurement";
var reportLabel = (report) => ({ measurement: "Aufma\xDF", extra: "Mehraufwand", timesheet: "Stundenzettel" })[reportKind(report)];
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
function calendarDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value + "T12:00:00Z")) || (/* @__PURE__ */ new Date(value + "T12:00:00Z")).toISOString().slice(0, 10) !== value) throw Error("Ung\xFCltiges Datum im Stundenbericht.");
  return value;
}
function timeReportBounds(sheet) {
  const dates = [...new Set(sheet.entries.map((entry) => calendarDate(entry.date)))].sort();
  return { date: dates[0] || calendarDate(sheet.anchorDate), endDate: dates.at(-1) || calendarDate(sheet.anchorDate) };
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
function newTimeEntry(project, report, date, worker) {
  return { id: randomId(), date, workerId: worker.id, name: worker.name, code: worker.code, role: worker.role || "fitter", start: "", end: "", pauseMinutes: 0, task: "", allowanceQuantity: report.parentReportId ? 0 : 1, travelQuantity: 0, overnightQuantity: 0, rates: entryRates(project, worker, worker.role || "fitter") };
}

// lib/business.ts
var dateLabel = (value) => value ? (/* @__PURE__ */ new Date(value.slice(0, 10) + "T12:00:00Z")).toLocaleDateString("de-DE", { timeZone: "UTC" }) : "\u2014";
function reportDateRange(report) {
  const bounds = isTimeReport(report) && report.timeSheet ? timeReportBounds(report.timeSheet) : report;
  return dateLabel(bounds.date) + (bounds.endDate && bounds.endDate !== bounds.date ? " \u2013 " + dateLabel(bounds.endDate) : "");
}

// lib/file-names.ts
function fileName(stem, extension) {
  const safe = stem.normalize("NFC").replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, "-").replace(/\s+/g, " ").replace(/^[. ]+|[. ]+$/g, "").slice(0, 190).trim();
  return `${safe || "Daso-Aufma\xDF"}.${extension}`;
}
var projectName = (project) => project.name.trim() || project.number.trim() || "Bauvorhaben";
function reportFileName(project, report, extension = "pdf") {
  const crews = reportCrews(report).filter((crew) => !isTimeReport(report) || !report.timeSheet?.entries.length || report.timeSheet.entries.some((entry) => crewWorkers(crew).some((worker) => worker.id === entry.workerId)));
  const codes = [...new Set(crews.flatMap((crew) => crew.team.split(/\s*[+/]\s*/)).map((code) => code.trim()).filter(Boolean))].join("-");
  const dates = reportDateRange(report).replace(/ – /g, "-"), kind = isTimeReport(report) ? reportLabel(report) : "";
  return fileName([dates, projectName(project), codes, kind].filter(Boolean).join(" "), extension);
}

// lib/linked-extras.ts
function measurementExtras(report, reports) {
  return reports.filter((r) => r.parentReportId === report.id && r.projectId === report.projectId).sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}
function reportBundle(report, reports) {
  return reportKind(report) === "measurement" ? [report, ...measurementExtras(report, reports)] : [report];
}
function reportSelectionBundle(selected, reports) {
  const found = /* @__PURE__ */ new Map(), ids = new Set(selected.map((r) => r.id));
  for (const report of selected.filter((r) => !r.parentReportId || !ids.has(r.parentReportId))) for (const item of reportBundle(report, reports)) found.set(item.id, item);
  return [...found.values()];
}
function bundleIssue(selected, reports) {
  const ids = new Set(selected.map((r) => r.id));
  for (const report of selected) if (reportKind(report) === "measurement") for (const extra of measurementExtras(report, reports)) {
    if (extra.state !== "ready") return "Zum Aufma\xDF vom " + dateLabel(report.date) + " geh\xF6rt noch ein Mehraufwand-Entwurf. Bitte zuerst fertigstellen.";
    if (!ids.has(extra.id)) return "Zum Aufma\xDF geh\xF6ren Mehraufwandberichte. Bitte das vollst\xE4ndige Versandpaket neu erstellen.";
  }
  return "";
}
function bundleFileName(project, report, reports) {
  const bundle = reportBundle(report, reports);
  return reportFileName(project, bundle.length === 1 ? report : { ...report, crews: bundle.flatMap(reportCrews) });
}
function linkedExtraDraft(parent, project) {
  if (!parent.id || reportKind(parent) !== "measurement") throw Error("Bitte zuerst das Aufma\xDF speichern.");
  const report = { ...structuredClone(parent), id: "", clientDraftId: randomId(), parentReportId: parent.id, kind: "extra", revenueAllocation: void 0, lines: [], note: "Mehraufwand zum Aufma\xDF vom " + dateLabel(parent.date), state: "draft", createdAt: "", updatedAt: "", timeSheet: { mode: parent.endDate !== parent.date ? "week" : "day", anchorDate: parent.date, factor: project.factor, entries: [] } };
  report.timeSheet.entries = timeWorkers(report).map((worker) => ({ ...newTimeEntry(project, report, parent.date, worker), allowanceQuantity: 0 }));
  return report;
}
export {
  bundleFileName,
  bundleIssue,
  linkedExtraDraft,
  measurementExtras,
  reportBundle,
  reportSelectionBundle
};
