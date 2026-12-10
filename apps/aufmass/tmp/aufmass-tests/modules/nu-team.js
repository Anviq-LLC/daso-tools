import { createRequire as testCreateRequire } from 'node:module'; const require = testCreateRequire(import.meta.url);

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
export {
  addNuTeam,
  applyNuTeam,
  nuTeam,
  nuTeamChoices,
  nuTeams
};
