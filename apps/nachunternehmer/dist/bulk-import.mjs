import { canonicalFirm } from './core.mjs';

// Pasted list: Firma; Team; Name; Funktion; Stundensatz (semicolon, tab or comma). Existing firms, teams and workers are kept.
const split = (line) => line.split(line.includes(';') ? ';' : line.includes('\t') ? '\t' : ',').map((c) => c.trim());
const rate = (v) => { if (!v) return null; const n = Number(v.replace(/\s|€/g, '').replace(',', '.')); return Number.isFinite(n) && n >= 0 && n <= 1000 ? n : NaN; };

export function applyImport(state, text, uid = () => crypto.randomUUID()) {
  state.companies ??= []; state.teams ??= []; state.workers ??= [];
  const out = { firms: 0, teams: 0, workers: 0, errors: [] };
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length && /^firma\b/i.test(lines[0])) lines.shift();
  lines.forEach((line, i) => {
    const [firm = '', teamName = '', name = '', role = '', rateText = ''] = split(line);
    const n = i + 1;
    if (!firm) return out.errors.push(`Zeile ${n}: Firma fehlt.`);
    const r = rate(rateText);
    if (Number.isNaN(r)) return out.errors.push(`Zeile ${n}: Stundensatz ungültig.`);
    const canon = canonicalFirm(firm);
    let company = state.companies.find((c) => c.name.toLowerCase() === canon.toLowerCase());
    if (!company) { company = { id: uid(), name: canon, owner: '', country: '', address: '', email: '', rate: null }; state.companies.push(company); out.firms++; }
    let team = null;
    if (teamName || name) {
      const tn = teamName || 'Team 1';
      team = state.teams.find((t) => t.companyId === company.id && t.name.toLowerCase() === tn.toLowerCase());
      if (!team) { team = { id: uid(), companyId: company.id, name: tn }; state.teams.push(team); out.teams++; }
    }
    if (name && !state.workers.some((w) => w.companyId === company.id && w.name.toLowerCase() === name.toLowerCase())) {
      state.workers.push({ id: uid(), companyId: company.id, name, role: /ober/i.test(role) ? 'Obermonteur' : 'Monteur', rating: null, rate: r ?? company.rate ?? null, teamId: team.id });
      out.workers++;
    }
  });
  return out;
}
