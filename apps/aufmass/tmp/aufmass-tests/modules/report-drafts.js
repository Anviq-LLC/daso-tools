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

// lib/time-reports.ts
var reportKind = (report) => report.kind || "measurement";
var isTimeReport = (report) => reportKind(report) !== "measurement";
var reportLabel = (report) => ({ measurement: "Aufma\xDF", extra: "Mehraufwand", timesheet: "Stundenzettel" })[reportKind(report)];
var roleLabel = (role) => role === "foreman" ? "Obermonteur" : "Monteur";
var allowanceLabel = "Anfahrts-/\xDCbernachtungspauschale";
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
function timeLines(report) {
  if (!isTimeReport(report) || !report.timeSheet) return report.lines;
  const kind = reportKind(report), prefix2 = kind === "extra" ? "MW" : "SZ", factor = report.timeSheet.factor;
  return report.timeSheet.entries.flatMap((e) => {
    const role = e.role === "foreman" ? "OM" : "M", base = { positionId: `service:${kind}:${e.role}`, description: `${reportLabel(report)} \xB7 ${roleLabel(e.role)}`, employeeFactor: factor, remark: `${e.code} \xB7 ${e.task}`, serviceDate: e.date, workerId: e.workerId }, minutes = billedMinutes(e), rows = [];
    if (minutes) {
      const price = e.rates?.billingHourly ?? 0;
      rows.push({ ...base, id: e.id + ":h", number: prefix2 + "-" + role, unit: "Std", price, employeePrice: Math.round(price * factor), quantity: minutes / 60, exactMinutes: minutes });
    }
    const fees = e.allowanceQuantity !== void 0 ? [["p", e.allowanceQuantity, e.rates?.allowanceBilling ?? 0, allowanceLabel]] : [["a", e.travelQuantity, e.rates?.travelBilling ?? 0, "Anfahrt"], ["u", e.overnightQuantity, e.rates?.overnightBilling ?? 0, "\xDCbernachtung"]];
    for (const [type, quantity, price, label] of fees) if (quantity) rows.push({ ...base, id: e.id + ":" + type, positionId: base.positionId + ":" + type, number: prefix2 + "-" + role + "-" + type.toUpperCase(), description: `${reportLabel(report)} \xB7 ${label} \xB7 ${roleLabel(e.role)}`, unit: "St", price, employeePrice: Math.round(price * factor), quantity });
    return rows;
  });
}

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
function lineAdjustment(line, remark = line.remark, requested) {
  const trigger = remarkAdjustment(remark), basePrice = line.basePrice ?? line.price;
  if (!trigger) return { ...line, remark, price: basePrice, ...line.basePrice !== void 0 ? { basePrice, priceAdjustment: 0 } : {} };
  const percent = requested === void 0 ? trigger.suggested === void 0 ? void 0 : trigger.sign * trigger.suggested : trigger.sign * Math.abs(requested);
  return { ...line, remark, basePrice, priceAdjustment: percent, price: previewPrice(basePrice, percent ?? 0) };
}
function previewPrice(basePrice, percent) {
  try {
    return adjustedPrice(basePrice, percent);
  } catch {
    return basePrice;
  }
}

// lib/report-drafts.ts
var prefix = "daso-report-draft-v1:";
var fileIds = /* @__PURE__ */ new WeakMap();
var writtenFiles = /* @__PURE__ */ new Set();
var database;
function openDB() {
  if (database) return database;
  const pending = new Promise((resolve, reject) => {
    const request = indexedDB.open("daso-report-drafts", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("drafts", { keyPath: "key" });
      request.result.createObjectStore("files");
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => {
        request.result.close();
        database = void 0;
      };
      resolve(request.result);
    };
    request.onerror = () => reject(Error("Entwurfsspeicher konnte nicht ge\xF6ffnet werden."));
  });
  database = pending;
  void pending.catch(() => {
    if (database === pending) database = void 0;
  });
  return pending;
}
function completed(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(Error("Entwurf konnte auf diesem Ger\xE4t nicht gesichert werden."));
    tx.onabort = () => reject(Error("Entwurfssicherung wurde abgebrochen."));
  });
}
function requestValue(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
function stored(draft) {
  return { ...draft, files: void 0, fileIds: draft.files.map((file) => {
    let id = fileIds.get(file);
    if (!id) {
      id = randomId();
      fileIds.set(file, id);
    }
    return id;
  }), fileNames: draft.files.map((file) => file.name) };
}
function backupDraftText(draft) {
  localStorage.setItem(prefix + draft.key, JSON.stringify(stored(draft)));
}
async function writeBrowserDraft(draft) {
  const value = stored(draft);
  let textSaved = false;
  try {
    backupDraftText(draft);
    textSaved = true;
  } catch {
  }
  try {
    const db = await openDB(), tx = db.transaction(["drafts", "files"], "readwrite"), done = completed(tx), newIds = [];
    const prior = tx.objectStore("drafts").get(value.key);
    prior.onsuccess = () => {
      for (const id of prior.result?.fileIds || []) if (!value.fileIds.includes(id)) {
        tx.objectStore("files").delete(id);
        writtenFiles.delete(id);
      }
    };
    tx.objectStore("drafts").put(value);
    draft.files.forEach((file, index) => {
      const id = value.fileIds[index], files = tx.objectStore("files"), existing = files.getKey(id);
      existing.onsuccess = () => {
        if (existing.result === void 0) {
          files.put(file, id);
          newIds.push(id);
        }
      };
    });
    await done;
    newIds.forEach((id) => writtenFiles.add(id));
  } catch (error) {
    if (!textSaved || draft.files.length) throw error;
  }
}
async function readBrowserDrafts(projectId) {
  const values = /* @__PURE__ */ new Map();
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(prefix)) continue;
      try {
        const value = JSON.parse(localStorage.getItem(key) || "null");
        if (value?.projectId === projectId && value.report && value.key) values.set(value.key, value);
      } catch {
      }
    }
  } catch {
  }
  let db;
  try {
    db = await openDB();
    const saved = await requestValue(db.transaction("drafts").objectStore("drafts").getAll());
    for (const value of saved) if (value.projectId === projectId && (!values.has(value.key) || values.get(value.key).updatedAt < value.updatedAt)) values.set(value.key, value);
  } catch {
  }
  const drafts = [];
  for (const value of values.values()) {
    const files = [], missingFiles = [];
    if (db) for (const id of value.fileIds || []) {
      const file = await requestValue(db.transaction("files").objectStore("files").get(id)).catch(() => null);
      if (file) {
        files.push(file);
        fileIds.set(file, id);
        writtenFiles.add(id);
      } else missingFiles.push(value.fileNames?.[value.fileIds.indexOf(id)] || "Anlage");
    }
    if (!db) missingFiles.push(...value.fileNames || []);
    drafts.push({ ...value, missingFiles, inputs: value.inputs || { search: "", selected: "", amount: "", remark: "" }, files });
  }
  return drafts.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
async function removeBrowserDraft(key) {
  try {
    localStorage.removeItem(prefix + key);
  } catch {
  }
  const db = await openDB(), tx = db.transaction(["drafts", "files"], "readwrite"), done = completed(tx), store = tx.objectStore("drafts"), request = store.get(key);
  request.onsuccess = () => {
    const value = request.result;
    for (const id of value?.fileIds || []) {
      tx.objectStore("files").delete(id);
      writtenFiles.delete(id);
    }
    store.delete(key);
  };
  await done;
}
function mergeSavedReport(current, submitted, saved, forcePreserve = false) {
  if (!forcePreserve && JSON.stringify(current) === JSON.stringify(submitted)) return saved;
  const lines = current.lines.map((line) => {
    const index = submitted.lines.findIndex((l) => l.id === line.id), canonical = saved.lines[index];
    return index >= 0 && canonical && canonical.positionId === line.positionId ? lineAdjustment({ ...canonical, quantity: line.quantity }, line.remark, line.priceAdjustment) : line;
  });
  const timeSheet = current.timeSheet ? { ...current.timeSheet, factor: saved.timeSheet?.factor ?? current.timeSheet.factor, entries: current.timeSheet.entries.map((entry) => {
    const original = submitted.timeSheet?.entries.find((e) => e.id === entry.id), canonical = saved.timeSheet?.entries.find((e) => e.workerId === original?.workerId && e.date === original?.date);
    return canonical ? { ...entry, id: canonical.id, name: canonical.name, code: canonical.code, ...entry.role === canonical.role ? { rates: canonical.rates } : {} } : entry;
  }) } : void 0;
  const merged = { ...current, ...saved.parentReportId ? { parentReportId: saved.parentReportId } : {}, id: saved.id, createdAt: saved.createdAt, updatedAt: saved.updatedAt, lines, ...timeSheet ? { timeSheet } : {}, employeeMembers: current.employeeMembers?.map((member) => {
    const canonical = saved.employeeMembers?.find((m) => m.employeeId === member.employeeId);
    return canonical || member;
  }) };
  if (isTimeReport(merged)) merged.lines = timeLines(merged);
  return merged;
}
export {
  backupDraftText,
  mergeSavedReport,
  readBrowserDrafts,
  removeBrowserDraft,
  writeBrowserDraft
};
