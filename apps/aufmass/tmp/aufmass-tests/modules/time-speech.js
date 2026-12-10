import { createRequire as testCreateRequire } from 'node:module'; const require = testCreateRequire(import.meta.url);

// lib/speech.ts
function cleanSpeech(value) {
  return value.trim().replace(/[.!?,;:…]+\s*$/u, "").trim();
}
var units = ["null", "eins", "zwei", "drei", "vier", "fuenf", "sechs", "sieben", "acht", "neun"];
var words = { ein: 1, eine: 1, einen: 1, einmal: 1, zwo: 2, zehn: 10, elf: 11, zwoelf: 12, dreizehn: 13, vierzehn: 14, fuenfzehn: 15, sechzehn: 16, siebzehn: 17, achtzehn: 18, neunzehn: 19, zwanzig: 20, dreissig: 30, vierzig: 40, fuenfzig: 50, sechzig: 60, siebzig: 70, achtzig: 80, neunzig: 90, hundert: 100 };
units.forEach((s, i) => words[s] = i);
for (const [ten, n] of Object.entries({ ...words }).filter(([, n2]) => n2 >= 20 && n2 < 100)) for (let i = 1; i < 10; i++) words[(i === 1 ? "ein" : units[i]) + "und" + ten] = n + i;
function numberWord(word) {
  if (words[word] !== void 0) return words[word];
  for (const [part, factor] of [["tausend", 1e3], ["hundert", 100]]) {
    const index = word.indexOf(part);
    if (index >= 0) {
      const left = word.slice(0, index), right = word.slice(index + part.length).replace(/^und/, "");
      const a = left ? numberWord(left) : 1, b = right ? numberWord(right) : 0;
      if (a !== void 0 && b !== void 0) return a * factor + b;
    }
  }
}
function spokenAmount(input) {
  const s = cleanSpeech(input).toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss"), parts = s.split(/\s+(?:komma|punkt)\s+/), negative = /\bminus\b|^-/.test(s);
  const numeric = parts[0].match(/\d+(?:[.,]\d+)*/);
  let whole;
  if (numeric) {
    let value = numeric[0];
    if (value.includes(",")) value = value.replaceAll(".", "");
    else if (/^\d{1,3}(?:\.\d{3})+$/.test(value)) value = value.replaceAll(".", "");
    else value = value.replace(".", ",");
    whole = value;
  } else {
    const values = parts[0].split(" ").map(numberWord).filter((n) => n !== void 0);
    if (!values.length) return "";
    whole = String(values.reduce((a, v) => v === 100 ? (a || 1) * 100 : a + v, 0));
  }
  if (parts[1]) {
    const digits = parts[1].split(" ").map((w) => /^\d+$/.test(w) ? w : numberWord(w)).filter((n) => n !== void 0);
    if (digits.length) whole = whole.split(",")[0] + "," + digits.join("");
  }
  return (negative ? "-" : "") + whole;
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

// lib/time-speech.ts
function number(text) {
  if (/\b(?:oder|vielleicht|minus)\b|^-/.test(text)) return null;
  if (/\b(?:keine?|ohne|null|nein)\b/i.test(text)) return 0;
  const raw = spokenAmount(text), value = Number(raw.replace(",", "."));
  return raw && Number.isSafeInteger(value) && value >= 0 ? value : null;
}
function spokenClock(input) {
  const text = cleanSpeech(input).toLowerCase().replace(/^[\s,:;.]*(?:um|gegen|ab|von|bis)\s+/, "").replace(/\s+(?:morgens|vormittags|mittags|nachmittags|abends)\b/g, "").replace(/(?:[,;:.\s]+(?:und|dann|sowie|mit|die|der))*[,;:.\s]*$/, ""), afternoon = /\b(?:nachmittags|abends)\b/i.test(input);
  if (/\b(?:oder|vielleicht)\b/.test(text)) return null;
  let h = null, m = 0;
  const numeric = text.match(/^(\d{1,2})\s*[:.,]\s*(\d{1,2})(?:\s*uhr)?[\s.,;]*$/);
  if (numeric) {
    h = Number(numeric[1]);
    m = Number(numeric[2]);
  } else if (/^halb\s+/.test(text)) {
    h = number(text.replace(/^halb\s+/, ""));
    m = 30;
    if (h !== null) h = (h + 23) % 24;
  } else if (/^viertel\s+(nach|vor)\s+/.test(text)) {
    const before = /^viertel\s+vor/.test(text);
    h = number(text.replace(/^viertel\s+(?:nach|vor)\s+/, ""));
    m = before ? 45 : 15;
    if (before && h !== null) h = (h + 23) % 24;
  } else if (text.includes("uhr")) {
    const parts = text.split(/\s*uhr\s*/);
    if (parts.length !== 2) return null;
    h = number(parts[0]);
    m = parts[1].trim() ? number(parts[1].replace(/\bminuten?\b/g, "")) : 0;
  } else {
    const tokens = text.replace(/[.,;]$/, "").trim().split(/\s+/);
    if (tokens.length === 2) {
      h = number(tokens[0]);
      m = number(tokens[1]);
    } else h = number(text);
  }
  if (h === null || m === null || h > 23 || m > 59) return null;
  if (afternoon && h < 12) h += 12;
  return String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0");
}
function parseTimeSpeech(input) {
  const transcript = cleanSpeech(input), patch = {}, recognized = [], unrecognized = [];
  const taskMatch = /(?:ausgeführte[n]?\s+arbeiten|tätigkeit|arbeitstext|beschreibung)\s*:?\s*|(?:^|[,;.]\s*)arbeiten\s*:?\s*/iu.exec(transcript), commands = taskMatch ? transcript.slice(0, taskMatch.index) : transcript;
  if (taskMatch) {
    const task = cleanSpeech(transcript.slice(taskMatch.index + taskMatch[0].length));
    if (task) {
      patch.task = task;
      recognized.push("Arbeiten");
    } else unrecognized.push("Arbeiten");
  }
  const role = /\b(ober\s?monteur|monteur)\b/i.exec(commands);
  if (role) {
    patch.role = /ober/i.test(role[1]) ? "foreman" : "fitter";
    recognized.push("Funktion");
  }
  const expression = /(?<![\p{L}\p{N}])(anfang(?:\s+der\s+arbeiten)?|beginn(?:\s+der\s+arbeiten)?|arbeitsbeginn|start|ende(?:\s+der\s+arbeiten)?|arbeitsende|pause[n]?|anfahrts?[-]?(?:\s*(?:\/|beziehungsweise|bzw\.?|oder|und)\s*übernachtungs?)?(?:\s*pauschale)?|übernachtungs?(?:\s*pauschale)?|pauschale)(?![\p{L}\p{N}])/giu, markers = [...commands.matchAll(expression)];
  const found = /* @__PURE__ */ new Map();
  for (const [index, marker] of markers.entries()) {
    const label = marker[1].toLowerCase(), value = commands.slice(marker.index + marker[0].length, markers[index + 1]?.index ?? commands.length).trim(), key = /^(anfang|beginn|arbeitsbeginn|start)/.test(label) ? "start" : /^(ende|arbeitsende)/.test(label) ? "end" : label.startsWith("pause") ? "pauseMinutes" : "allowanceQuantity";
    let parsed;
    if (key === "start" || key === "end") parsed = spokenClock(value);
    else if (key === "pauseMinutes" && /\bhalbe?\s+stunde\b/i.test(value)) parsed = 30;
    else {
      parsed = number(value);
      if (key === "pauseMinutes" && parsed !== null && /\bstunden?\b/i.test(value)) parsed = Math.round(parsed * 60 * 1e6) / 1e6;
    }
    if (parsed === null || typeof parsed === "number" && parsed > 1440) {
      unrecognized.push({ start: "Anfang", end: "Ende", pauseMinutes: "Pause", allowanceQuantity: "Pauschale" }[key]);
      continue;
    }
    found.set(key, [...found.get(key) || [], parsed]);
  }
  for (const [key, values] of found) {
    const label = { start: "Anfang", end: "Ende", pauseMinutes: "Pause", allowanceQuantity: "Pauschale" }[key];
    if (new Set(values).size !== 1) {
      unrecognized.push(label);
      continue;
    }
    Object.assign(patch, { [key]: values[0] });
    recognized.push(label);
  }
  return { patch, recognized: [...new Set(recognized)], unrecognized: [...new Set(unrecognized)], transcript };
}
function applyTimeSpeech(report, project, target, patch) {
  const entry = report.timeSheet?.entries.find((e) => e.workerId === target.workerId && e.date === target.date), worker = timeWorkers(report).find((w) => w.id === target.workerId);
  if (!entry || !worker || !report.timeSheet) return null;
  const updated = editTimeEntry(entry, patch, project, worker), next = { ...report, timeSheet: { ...report.timeSheet, entries: report.timeSheet.entries.map((e) => e.id === entry.id ? updated : e) } };
  return { ...next, lines: timeLines(next) };
}
export {
  applyTimeSpeech,
  parseTimeSpeech,
  spokenClock
};
