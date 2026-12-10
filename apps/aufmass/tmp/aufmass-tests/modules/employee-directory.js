import { createRequire as testCreateRequire } from 'node:module'; const require = testCreateRequire(import.meta.url);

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
var TRIAL_EMPLOYEE_ID = "__daso_trial__";
function findEmployee(employees, id) {
  return employees.find((e) => e.id === id || e.legacyIds?.includes(id));
}

// lib/employee-directory.ts
var EMPLOYEE_DIRECTORY_ID = "daso:employee-directory";
var nameKey = (e) => [e.firstName, e.lastName].map((s) => s.trim().normalize("NFKC").toLocaleLowerCase("de-DE").replace(/\s+/g, " ")).join("|");
function mergeProjectEmployees(projects) {
  const ambiguous = /* @__PURE__ */ new Set(), byId = /* @__PURE__ */ new Map();
  for (const p of projects) {
    const seen = /* @__PURE__ */ new Set();
    for (const e of p.employees || []) {
      const key = nameKey(e);
      if (seen.has(key)) ambiguous.add(key);
      seen.add(key);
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
    const firstName = parts.slice(0, -1).join(" "), lastName = parts[parts.length - 1], key = personKey(person.name);
    const hit = employees.find((e) => e.planId === person.id) || employees.find((e) => !e.planId && full(e) === key);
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
export {
  EMPLOYEE_DIRECTORY_ID,
  addDirectoryEmployees,
  employeeDirectory,
  mergeProjectEmployees,
  personKey,
  reconcilePlanEmployees
};
