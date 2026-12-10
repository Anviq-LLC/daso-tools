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
function employeeTeamCode(members) {
  return [...members].sort((a, b) => a.code.localeCompare(b.code, "de", { numeric: true }) || a.employeeId.localeCompare(b.employeeId)).map((m) => m.code).join(" / ");
}
var TRIAL_EMPLOYEE_ID = "__daso_trial__";
function findEmployee(employees, id) {
  return employees.find((e) => e.id === id || e.legacyIds?.includes(id));
}
function employeeChoices(employees, members) {
  const choices = employees.filter((e) => !e.inactive || members.some((m) => m.employeeId === e.id || e.legacyIds?.includes(m.employeeId))).map((e) => {
    const stored = members.find((m) => m.employeeId === e.id || e.legacyIds?.includes(m.employeeId));
    return stored || { employeeId: e.id, name: e.firstName + " " + e.lastName, code: e.code, trial: false };
  });
  return [...choices, ...members.filter((m) => m.employeeId !== TRIAL_EMPLOYEE_ID && !findEmployee(employees, m.employeeId)), trialEmployee(members)];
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
export {
  TRIAL_EMPLOYEE_ID,
  assignEmployeeCodes,
  employeeChoices,
  employeeTeamCode,
  findEmployee,
  trialEmployee
};
