import { createRequire as testCreateRequire } from 'node:module'; const require = testCreateRequire(import.meta.url);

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
function employeeTeamCode(members) {
  return [...members].sort((a, b) => a.code.localeCompare(b.code, "de", { numeric: true }) || a.employeeId.localeCompare(b.employeeId)).map((m) => m.code).join(" / ");
}

// lib/report-crews.ts
function reportCrews(report) {
  return report.crews?.length ? report.crews : [{ id: "primary", team: report.team, employeeMembers: report.employeeMembers || [], teamWork: report.teamWork || null, share: 1e4 }];
}
function crewWorkers(crew) {
  return crew.teamWork ? crew.teamWork.workers.map((w, i) => ({ id: `sub:${crew.teamWork.code}:${i}`, name: w.name })) : crew.employeeMembers.map((m) => ({ id: m.employeeId, name: m.name }));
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

// lib/time-reports.ts
var reportKind = (report) => report.kind || "measurement";
var isTimeReport = (report) => reportKind(report) !== "measurement";
var reportLabel = (report) => ({ measurement: "Aufma\xDF", extra: "Mehraufwand", timesheet: "Stundenzettel" })[reportKind(report)];
var roleLabel = (role) => role === "foreman" ? "Obermonteur" : "Monteur";
var allowanceLabel = "Anfahrts-/\xDCbernachtungspauschale";
function calendarDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value + "T12:00:00Z")) || (/* @__PURE__ */ new Date(value + "T12:00:00Z")).toISOString().slice(0, 10) !== value) throw Error("Ung\xFCltiges Datum im Stundenbericht.");
  return value;
}
function timeReportBounds(sheet) {
  const dates = [...new Set(sheet.entries.map((entry) => calendarDate(entry.date)))].sort();
  return { date: dates[0] || calendarDate(sheet.anchorDate), endDate: dates.at(-1) || calendarDate(sheet.anchorDate) };
}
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
function timePricingComplete(report) {
  return !isTimeReport(report) || !!report.timeSheet?.entries.length && report.timeSheet.entries.every((e) => workMinutes(e) !== null && e.rates?.billingHourly != null && (e.allowanceQuantity !== void 0 ? !e.allowanceQuantity || e.rates?.allowanceBilling != null : (!e.travelQuantity || e.rates?.travelBilling != null) && (!e.overnightQuantity || e.rates?.overnightBilling != null)));
}
function timeRevenueAvailable(report) {
  return !isTimeReport(report) || !!report.timeSheet?.entries.some((entry) => workMinutes(entry) !== null && entry.rates?.billingHourly != null || (entry.allowanceQuantity !== void 0 ? entry.allowanceQuantity > 0 && entry.rates?.allowanceBilling != null : entry.travelQuantity > 0 && entry.rates?.travelBilling != null || entry.overnightQuantity > 0 && entry.rates?.overnightBilling != null));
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

// lib/business.ts
var money = (cents) => new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(cents / 100);
var qty2 = (value) => new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
var qty = (value) => new Intl.NumberFormat("de-DE", { maximumFractionDigits: 4 }).format(value);
var today = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(/* @__PURE__ */ new Date());
var dateLabel = (value) => value ? (/* @__PURE__ */ new Date(value.slice(0, 10) + "T12:00:00Z")).toLocaleDateString("de-DE", { timeZone: "UTC" }) : "\u2014";
function weekOf(date) {
  const d = /* @__PURE__ */ new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const year = d.getUTCFullYear();
  const first = new Date(Date.UTC(year, 0, 1));
  return `${year}-W${String(Math.ceil(((+d - +first) / 864e5 + 1) / 7)).padStart(2, "0")}`;
}
function weekLabel(week) {
  const [y, w] = week.split("-W");
  return `KW ${w}/${y?.slice(2)}`;
}
function weekStart(week) {
  const [y, w] = week.split("-W").map(Number);
  const d = new Date(Date.UTC(y, 0, 4, 12));
  d.setUTCDate(d.getUTCDate() - (d.getUTCDay() || 7) + 1 + (w - 1) * 7);
  return d.toISOString().slice(0, 10);
}
function shiftWeek(week, amount) {
  const d = /* @__PURE__ */ new Date(weekStart(week) + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + amount * 7);
  return weekOf(d.toISOString().slice(0, 10));
}
function parseDecimal(value) {
  if (typeof value === "number") return value;
  let s = String(value ?? "").trim().replace(/\s|€|EUR/gi, "");
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  return Number(s);
}
function decimalValue(parts) {
  if (!parts.length) return 0;
  const values = parts.map(({ customer, factor }) => {
    if (!Number.isSafeInteger(customer) || !Number.isFinite(factor) || factor < 0) throw Error("Ung\xFCltiger Betrag oder Multiplikator.");
    const [coefficient, exponent = "0"] = String(factor).split("e"), decimals = coefficient.split(".")[1]?.length || 0, shift = Number(exponent) - decimals;
    return { customer: BigInt(customer), numerator: BigInt(coefficient.replace(".", "")) * BigInt(10) ** BigInt(Math.max(0, shift)), scale: Math.max(0, -shift) };
  });
  const scale = values.reduce((max, v) => Math.max(max, v.scale), 0), denominator = BigInt(10) ** BigInt(scale), numerator = values.reduce((sum, v) => sum + v.customer * v.numerator * BigInt(10) ** BigInt(scale - v.scale), BigInt(0));
  return Number(numerator < BigInt(0) ? -((-numerator + denominator / BigInt(2)) / denominator) : (numerator + denominator / BigInt(2)) / denominator);
}
function employeeValue(parts) {
  if (parts.some((p) => p.factor > 1)) throw Error("Ung\xFCltiger Mitarbeiterfaktor.");
  return decimalValue(parts);
}
function totals(lines, fallbackFactor = 0.9) {
  const parts = lines.map((l) => ({ customer: lineCustomerValue(l), factor: l.employeeFactor ?? fallbackFactor }));
  return { customer: parts.reduce((sum, p) => sum + p.customer, 0), employee: employeeValue(parts) };
}
function reportTotals(reports, fallbackFactor = 0.9) {
  const plain = reports.filter((r) => !r.revenueAllocation), base = totals(plain.flatMap((r) => r.lines), fallbackFactor);
  return reports.filter((r) => r.revenueAllocation).reduce((s, r) => ({ customer: s.customer + r.revenueAllocation.customer, employee: s.employee + r.revenueAllocation.employee }), base);
}
function allocate(amount, weights) {
  const sum = weights.reduce((s, v) => s + v, 0);
  if (!sum) return weights.map(() => 0);
  const sign = amount < 0 ? -1 : 1, parts = weights.map((w, i) => {
    const n = BigInt(Math.abs(amount)) * BigInt(w);
    return { i, value: Number(n / BigInt(sum)), rest: n % BigInt(sum) };
  });
  let left = Math.abs(amount) - parts.reduce((s, p) => s + p.value, 0);
  for (const p of [...parts].sort((a, b) => a.rest === b.rest ? a.i - b.i : a.rest > b.rest ? -1 : 1)) {
    if (left-- <= 0) break;
    p.value++;
  }
  return parts.map((p) => p.value * sign);
}
function crewReports(report, fallbackFactor = 0.9) {
  if (!report.crews?.length) return [report];
  const crews = reportCrews(report), total = reportTotals([report], fallbackFactor), weights = isTimeReport(report) ? crews.map((c) => {
    const ids = new Set(crewWorkers(c).map((w) => w.id));
    return report.lines.filter((l) => ids.has(l.workerId || "")).reduce((s, l) => s + lineCustomerValue(l), 0);
  }) : crews.map((c) => c.share), customers = allocate(total.customer, weights), employees = allocate(total.employee, weights);
  return crews.flatMap((crew, i) => {
    const ids = new Set(crewWorkers(crew).map((w) => w.id)), entries = report.timeSheet?.entries.filter((e) => ids.has(e.workerId)), lines = isTimeReport(report) ? report.lines.filter((l) => ids.has(l.workerId || "")) : report.lines.map((l) => ({ ...l, quantity: l.quantity * crew.share / 1e4 }));
    if (isTimeReport(report) && !entries?.length) return [];
    return [{ ...report, crews: void 0, team: crew.team, teamWork: crew.teamWork, employeeMembers: isTimeReport(report) ? crew.employeeMembers.filter((m) => entries?.some((e) => e.workerId === m.employeeId)) : crew.employeeMembers, ...report.timeSheet ? { timeSheet: { ...report.timeSheet, entries: entries || [] } } : {}, lines, revenueAllocation: { customer: customers[i], employee: employees[i] } }];
  });
}
function employeeShares(report, fallbackFactor = 0.9, includeIncomplete = false) {
  if (report.crews?.length) return crewReports(report, fallbackFactor).flatMap((r) => employeeShares(r, fallbackFactor, includeIncomplete));
  const members = report.employeeMembers || [], normal = members.filter((m) => !m.trial).length, trial = members.length - normal;
  if (!members.length || !normal || !includeIncomplete && !timePricingComplete(report)) return [];
  const amount = reportTotals([report], fallbackFactor).employee, sign = amount < 0 ? -1 : 1;
  const personal = members.map((m) => report.lines.filter((l) => l.workerId === m.employeeId).reduce((sum, l) => sum + lineCustomerValue(l), 0)), personalTotal = personal.reduce((a, b) => a + b, 0);
  const transferred = personal.reduce((sum, value, i) => sum + (members[i].trial ? value : 0), 0);
  const weights = isTimeReport(report) && personalTotal > 0 ? members.map((m, i) => m.trial ? personal[i] * normal : personal[i] * normal * 2 + transferred) : members.map((m) => trial ? m.trial ? normal : 2 * normal + trial : 1), denominator = BigInt(weights.reduce((a, b) => a + b, 0));
  const shares = members.map((member, i) => {
    const numerator = BigInt(Math.abs(amount)) * BigInt(weights[i]);
    return { ...member, employee: Number(numerator / denominator), share: weights[i] / Number(denominator), remainder: numerator % denominator };
  });
  let rest = Math.abs(amount) - shares.reduce((s, m) => s + m.employee, 0);
  for (const row of [...shares].sort((a, b) => a.remainder === b.remainder ? b.share - a.share || a.employeeId.localeCompare(b.employeeId) : a.remainder > b.remainder ? -1 : 1)) {
    if (rest-- <= 0) break;
    row.employee++;
  }
  return shares.map(({ remainder, ...member }) => ({ ...member, employee: member.employee * sign }));
}
function employeeTurnover(reports, fallbackFactor = 0.9, includeIncomplete = false) {
  const assigned = reports.flatMap((r) => crewReports(r, fallbackFactor)).filter((r) => r.employeeMembers?.length && r.employeeMembers.some((m) => !m.trial) && (includeIncomplete || timePricingComplete(r))), map = /* @__PURE__ */ new Map();
  for (const report of assigned) for (const member of employeeShares(report, fallbackFactor, includeIncomplete)) {
    const old = map.get(member.employeeId) || { employeeId: member.employeeId, name: member.name, code: member.code, employee: 0, trialReports: 0, reports: 0 };
    old.employee += member.employee;
    old.trialReports += member.trial ? 1 : 0;
    old.reports++;
    map.set(member.employeeId, old);
  }
  const values = [...map.values()], correction = reportTotals(assigned, fallbackFactor).employee - values.reduce((s, m) => s + m.employee, 0);
  const ranked = [...values].sort((a, b) => b.employee - a.employee || a.employeeId.localeCompare(b.employeeId));
  let remaining = Math.abs(correction);
  while (remaining > 0 && ranked.length) {
    let changed = false;
    for (const member of ranked) {
      if (correction < 0 && member.employee <= 0) continue;
      member.employee += correction < 0 ? -1 : 1;
      changed = true;
      if (--remaining === 0) break;
    }
    if (!changed) break;
  }
  return values.sort((a, b) => a.name.localeCompare(b.name, "de"));
}
function reportCost(report) {
  if (report.crews?.length) {
    const costs = crewReports(report).filter((r) => r.teamWork).map(reportCost);
    return !costs.length || costs.some((c) => c === null) ? null : costs.reduce((s, c) => s + c, 0);
  }
  if (isTimeReport(report)) return timeCost(report);
  if (measurementHoursIssues(report).length) return null;
  const work = report.teamWork;
  if (!work || !work.workers.length || work.workers.some((w) => {
    const r = workerRate(work, w);
    return typeof r !== "number" || !Number.isSafeInteger(r) || r < 0 || typeof w.hours !== "number" || !Number.isFinite(w.hours) || w.hours < 0;
  })) return null;
  return decimalValue(work.workers.map((w) => ({ customer: workerRate(work, w), factor: w.hours })));
}
function teamResult(reports, fallbackFactor = 0.9) {
  const value = reportTotals(reports, fallbackFactor);
  const contractors = reports.flatMap((r) => crewReports(r, fallbackFactor)).filter((r) => r.teamWork), costs = contractors.map(reportCost), missingHours = costs.filter((c) => c === null).length;
  const cost = !costs.length || missingHours ? null : costs.reduce((sum, c) => sum + c, 0);
  return { ...value, cost, profit: cost === null || !reports.every(timePricingComplete) ? null : value.employee - cost, missingHours };
}
function dailyTeams(reports, fallbackFactor = 0.9) {
  const days = /* @__PURE__ */ new Map();
  for (const report of reports.flatMap(reportDays).flatMap((r) => crewReports(r, fallbackFactor))) {
    const endDate = report.endDate || report.date, key = report.date + "|" + endDate, day = days.get(key) || { date: report.date, endDate, teams: /* @__PURE__ */ new Map() }, item = day.teams.get(report.team) || { team: report.team, reports: [] };
    item.reports.push(report);
    day.teams.set(report.team, item);
    days.set(key, day);
  }
  return [...days.values()].sort((a, b) => b.date.localeCompare(a.date) || b.endDate.localeCompare(a.endDate)).map((day) => ({ ...day, teams: [...day.teams.values()].map((t) => ({ ...t, ...teamResult(t.reports, fallbackFactor) })).sort((a, b) => a.team.localeCompare(b.team, "de", { numeric: true })) }));
}
var revenueKinds = ["measurement", "extra", "timesheet"];
var emptyRevenue = () => ({ measurement: { amount: 0, complete: true, count: 0 }, extra: { amount: 0, complete: true, count: 0 }, timesheet: { amount: 0, complete: true, count: 0 } });
function addRevenue(a, b) {
  const known = a.count > 0 && a.amount !== null || b.count > 0 && b.amount !== null;
  return { amount: known ? (a.amount || 0) + (b.amount || 0) : null, complete: a.complete && b.complete, count: a.count + b.count };
}
function revenueTotal(values) {
  const cells = revenueKinds.map((kind) => values[kind]).filter((c) => c.count);
  return { amount: cells.some((c) => c.amount !== null) ? cells.reduce((sum, c) => sum + (c.amount || 0), 0) : null, complete: cells.every((c) => c.complete), count: cells.reduce((sum, c) => sum + c.count, 0) };
}
function dailyRevenue(reports, fallbackFactor = 0.9) {
  const days = /* @__PURE__ */ new Map();
  for (const report of reports.flatMap(reportDays).flatMap((r) => crewReports(r, fallbackFactor))) {
    const endDate = report.endDate || report.date, key = report.date + "|" + endDate, day = days.get(key) || { date: report.date, endDate, reports: [] };
    day.reports.push(report);
    days.set(key, day);
  }
  return [...days.values()].sort((a, b) => b.date.localeCompare(a.date) || b.endDate.localeCompare(a.endDate)).map((day) => {
    const crews = /* @__PURE__ */ new Map(), employees = /* @__PURE__ */ new Map();
    for (const report of day.reports) {
      const key = report.teamWork ? "sub:" + report.teamWork.code : report.employeeMembers?.length ? "own:" + report.employeeMembers.map((m) => m.employeeId).sort().join("|") : "legacy:" + report.team;
      const crew = crews.get(key) || [];
      crew.push(report);
      crews.set(key, crew);
    }
    const teams = [...crews].map(([id, crew]) => {
      const first = crew[0], values2 = emptyRevenue();
      for (const kind of revenueKinds) {
        const selected = crew.filter((r) => reportKind(r) === kind);
        if (!selected.length) continue;
        const complete = selected.every(timePricingComplete), available = selected.some(timeRevenueAvailable);
        values2[kind] = { amount: available ? reportTotals(selected, fallbackFactor).employee : null, complete, count: selected.length };
        for (const member of employeeTurnover(selected, fallbackFactor, true)) {
          const row = employees.get(member.employeeId) || { id: member.employeeId, label: member.code + " \xB7 " + member.name, detail: "", values: emptyRevenue(), total: { amount: 0, complete: true, count: 0 } };
          row.values[kind] = addRevenue(row.values[kind], { amount: available ? member.employee : null, complete, count: member.reports });
          employees.set(member.employeeId, row);
        }
      }
      const total2 = revenueTotal(values2), result = teamResult(crew, fallbackFactor), accounting2 = crew.some((r) => r.teamWork) ? { cost: result.cost, profit: result.cost === null || !total2.complete || total2.amount === null ? null : total2.amount - result.cost, missingHours: result.missingHours } : void 0;
      return { id, label: first.employeeMembers?.length ? employeeTeamCode(first.employeeMembers) : first.team, detail: first.teamWork ? [first.teamWork.company, ...first.teamWork.workers.map((w) => w.name)].filter(Boolean).join(" \xB7 ") : (first.employeeMembers || []).map((m) => m.name).join(" \xB7 "), values: values2, total: total2, accounting: accounting2 };
    }).sort((a, b) => a.label.localeCompare(b.label, "de", { numeric: true }));
    const values = emptyRevenue();
    for (const team of teams) for (const kind of revenueKinds) values[kind] = addRevenue(values[kind], team.values[kind]);
    const total = revenueTotal(values), costRows = teams.flatMap((t) => t.accounting ? [t.accounting] : []), cost = costRows.length && costRows.every((c) => c.cost !== null) ? costRows.reduce((s, c) => s + c.cost, 0) : null;
    const accounting = costRows.length ? { cost, profit: cost === null || !total.complete || total.amount === null ? null : total.amount - cost, missingHours: costRows.reduce((s, c) => s + c.missingHours, 0) } : void 0;
    return { date: day.date, endDate: day.endDate, drafts: day.reports.some((r) => r.state === "draft"), summary: { values, total, accounting }, teams, employees: [...employees.values()].map((row) => ({ ...row, total: revenueTotal(row.values) })).sort((a, b) => a.label.localeCompare(b.label, "de", { numeric: true })) };
  });
}
function reportDateRange(report) {
  const bounds = isTimeReport(report) && report.timeSheet ? timeReportBounds(report.timeSheet) : report;
  return dateLabel(bounds.date) + (bounds.endDate && bounds.endDate !== bounds.date ? " \u2013 " + dateLabel(bounds.endDate) : "");
}
function aggregateKey(row) {
  return [row.number, row.unit, row.price, row.employeeFactor].join("|");
}
function aggregate(reports, fallbackFactor = 0.9) {
  const map = /* @__PURE__ */ new Map();
  for (const r of reports) for (const l of r.lines) {
    const employeeFactor = l.employeeFactor ?? fallbackFactor, key = aggregateKey({ ...l, employeeFactor });
    const row = map.get(key) || { key, number: l.number, description: l.description, unit: l.unit, price: l.price, employeePrice: l.employeePrice, employeeFactor, quantity: 0, customerValue: 0, employeeValue: 0 };
    row.quantity += l.quantity;
    row.customerValue += lineCustomerValue(l);
    map.set(key, row);
  }
  return [...map.values()].map((row) => ({ ...row, employeeValue: employeeValue([{ customer: row.customerValue, factor: row.employeeFactor }]) })).sort((a, b) => a.number.localeCompare(b.number, "de", { numeric: true }));
}
function aggregateTotals(rows, fallbackFactor = 0.9) {
  return { customer: rows.reduce((s, r) => s + r.customerValue, 0), employee: employeeValue(rows.map((r) => ({ customer: r.customerValue, factor: r.employeeFactor ?? fallbackFactor }))) };
}
function normalizeFinancialData(data) {
  const factors = new Map(data.projects.map((p) => [p.id, p.factor]));
  const reports = data.reports.map((r) => ({ ...r, lines: r.lines.map((l) => ({ ...l, employeeFactor: l.employeeFactor ?? factors.get(r.projectId) ?? 0.9 })) }));
  return { ...data, reports };
}
function deadlineFrom(date, days, working) {
  const d = /* @__PURE__ */ new Date(date.slice(0, 10) + "T12:00:00Z");
  for (let n = 0; n < days; ) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (!working || d.getUTCDay() !== 0) n++;
  }
  return d.toISOString().slice(0, 10);
}
var defaultTemplate = `Sehr geehrte Damen und Herren,

anbei senden wir Ihnen die aktuellen Aufma\xDFe aus {{kw}} zu.

Sollten Sie Fragen haben oder Anpassungen bzw. K\xFCrzungen vornehmen, wenden Sie sich bitte vorab an unseren Kollegen {{kontakt}}.

Generelle Empfehlung von uns nach VOB/B \xA7 2 Abs. 2 ist das Aufma\xDF Basis der Verg\xFCtung und soll nach \xA7 14 Nr. 2 VOB/B m\xF6glichst gemeinsam vom Auftragnehmer und Auftraggeber vorgenommen werden.

K\xFCrzungen ohne Angabe von Gr\xFCnden bzw. Freigabe von unserem Obermonteur sind nicht zul\xE4ssig. Klare Rechenfehler sind hiervon ausgenommen.

Bitte senden Sie uns das Aufma\xDF innerhalb der vertraglichen Frist per E-Mail zur\xFCck.

Nach Ablauf der vertraglich vereinbarten Pr\xFCffrist werden wir die erfassten Leistungen auf Grundlage der vertraglichen Vereinbarungen abrechnen. Bitte teilen Sie uns Einwendungen innerhalb dieser Frist schriftlich und positionsbezogen mit.`;
var hourlyNote = "Hinweis f\xFCr Stundenlohnzettel/Mehraufwandstunden: \xA7 15 Abs. 3 VOB/B, sofern Stundenlohnzettel oder Mehraufwandstunden nicht innerhalb der vertraglichen Pr\xFCfzeit bem\xE4ngelt oder abgelehnt werden, so gelten sie als akzeptiert und werden abgerechnet.";
function mailBody(project, week) {
  return project.template.replaceAll("{{kw}}", weekLabel(week)).replaceAll("{{kontakt}}", project.contact || "unseren Ansprechpartner").replaceAll("{{projekt}}", project.name) + (project.hourlyNote ? "\n\n" + hourlyNote : "");
}
var reviewText = "Bitte pr\xFCfen Sie das Aufma\xDF innerhalb der vertraglich vereinbarten Pr\xFCffrist und teilen Sie uns Einwendungen schriftlich und positionsbezogen mit. Nach Ablauf dieser Frist werden wir die Leistungen auf Grundlage der vertraglichen Vereinbarungen abrechnen.";
function normalize(s) {
  return s.toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss").replace(/quadratmeter|quadrat meter/g, "qm").replace(/kubikmeter/g, "m3").replace(/stück|stueck/g, "st").replace(/[^a-z0-9.,]+/g, " ").trim();
}
function distance(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 0; i < a.length; i++) {
    const next = [i + 1];
    for (let j = 0; j < b.length; j++) next.push(Math.min(next[j] + 1, prev[j + 1] + 1, prev[j] + (a[i] === b[j] ? 0 : 1)));
    prev = next;
  }
  return prev[b.length];
}
function matchPositions(positions, query) {
  const q = normalize(query.replace(/\.{2,}|…/g, " "));
  if (!q) return positions.slice(0, 40);
  const tokens = q.split(" ").filter((x) => x.length > 1 && !["meter", "st", "qm", "verbaut", "montiert", "und"].includes(x));
  return positions.map((p) => {
    const original = normalize(p.number + " " + p.description);
    const variants = [.../* @__PURE__ */ new Set([original, original.replace(/wickelfalz/g, "spiral"), original.replace(/spiral/g, "wickelfalz")])];
    const score = Math.max(...variants.map((s) => {
      const words = s.split(" ");
      let value = 0;
      for (const t of tokens) {
        if (s.includes(t)) {
          value += /\d/.test(t) ? 8 : 5;
          continue;
        }
        if (t.length >= 4 && !/\d/.test(t)) {
          const limit = t.length >= 8 ? 2 : 1;
          if (words.some((w) => distance(t, w) <= limit || w.length > t.length && distance(t, w.slice(0, t.length)) <= limit)) value += 3;
        }
      }
      if (s.includes(q)) value += 30;
      return value;
    })) + (original.includes(q) ? 2 : 0);
    return { p, score };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 40).map((x) => x.p);
}
function speechQuantity(text) {
  const m = text.match(/(\d+(?:[,.]\d+)?)\s*(?:stück|stueck|meter|m²|quadratmeter|qm|lfm|m\b)/i);
  return m ? parseDecimal(m[1]) : null;
}
export {
  aggregate,
  aggregateKey,
  aggregateTotals,
  crewReports,
  dailyRevenue,
  dailyTeams,
  dateLabel,
  deadlineFrom,
  defaultTemplate,
  employeeShares,
  employeeTurnover,
  employeeValue,
  hourlyNote,
  mailBody,
  matchPositions,
  money,
  normalize,
  normalizeFinancialData,
  parseDecimal,
  qty,
  qty2,
  reportCost,
  reportDateRange,
  reportTotals,
  reviewText,
  shiftWeek,
  speechQuantity,
  teamResult,
  today,
  totals,
  weekLabel,
  weekOf,
  weekStart
};
