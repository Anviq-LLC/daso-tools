import { createRequire as testCreateRequire } from 'node:module'; const require = testCreateRequire(import.meta.url);

// lib/team-members.ts
function teamMembers(team) {
  return team.members ?? (team.employees || []).filter(Boolean).map((name) => ({ name, role: "fitter", hourlyRate: team.hourlyRate ?? null }));
}
var teamWorkers = (team) => teamMembers(team).map((m) => ({ name: m.name, role: m.role, hourlyRate: m.hourlyRate, hours: null }));

// lib/employees.ts
function employeeTeamCode(members) {
  return [...members].sort((a, b) => a.code.localeCompare(b.code, "de", { numeric: true }) || a.employeeId.localeCompare(b.employeeId)).map((m) => m.code).join(" / ");
}

// lib/report-crews.ts
function crewPatch(crews) {
  return { crews, team: crews.map((c) => c.team).filter(Boolean).join(" + "), teamWork: null, employeeMembers: [] };
}
function equalCrewShares(crews) {
  return crews.map((crew, i) => ({ ...crew, share: Math.floor(1e4 / crews.length) + (i < 1e4 % crews.length ? 1 : 0) }));
}

// lib/plan-crew.ts
var key = (value) => value.trim().normalize("NFKC").toLowerCase().replace(/\s+/g, " ");
function planCrewPatch(project, day) {
  const known = new Map((project.employees || []).filter((e) => !e.inactive).map((e) => [key(e.firstName + " " + e.lastName), e])), members = [];
  for (const name of day.employees) {
    const e = known.get(key(name));
    if (e && !members.some((m) => m.employeeId === e.id)) members.push({ employeeId: e.id, name: `${e.firstName} ${e.lastName}`, code: e.code, trial: false });
  }
  members.sort((a, b) => a.code.localeCompare(b.code, "de", { numeric: true }));
  const crews = [];
  if (members.length) crews.push({ id: "plan-own", team: employeeTeamCode(members), employeeMembers: members, teamWork: null, share: 0 });
  for (const c of day.contractors) {
    const team = (project.teams || []).find((t) => key(t.company) === key(c.name)), workers = team ? teamWorkers(team).filter((w) => w.name) : [];
    if (!team || !workers.length || crews.some((x) => x.teamWork?.code === team.code)) continue;
    crews.push({ id: "plan-" + team.code, team: team.code, employeeMembers: [], teamWork: { code: team.code, company: team.company, workers }, share: 0 });
  }
  if (!crews.length) return null;
  return crews.length === 1 ? { team: crews[0].team, teamWork: crews[0].teamWork, employeeMembers: crews[0].employeeMembers, crews: void 0 } : crewPatch(equalCrewShares(crews));
}
export {
  planCrewPatch
};
