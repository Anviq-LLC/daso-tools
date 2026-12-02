// Obermonteure may add teams and workers to firms that already exist. Firms, rates, documents and ID data stay with full users.
const clean = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const key = (v) => v.normalize('NFKC').toLowerCase();

export function addToRoster(state, body, id) {
  const s = state || {}, companyId = String(body.companyId || '');
  const company = (s.companies || []).find((c) => c.id === companyId && !c.archived && !c.inactive);
  if (!company) throw Error('Nachunternehmer nicht gefunden.');
  const teams = s.teams || [], workers = s.workers || [];
  if (body.op === 'team') {
    const name = clean(body.name, 80);
    if (!name) throw Error('Bitte einen Teamnamen eingeben.');
    if (teams.some((t) => t.companyId === companyId && key(t.name || '') === key(name))) throw Error('Dieser Teamname ist bereits vergeben.');
    return { ...s, teams: [...teams, { id, companyId, name }] };
  }
  if (body.op === 'worker') {
    const name = clean(body.name, 120), role = body.role === 'Obermonteur' ? 'Obermonteur' : body.role === 'Monteur' ? 'Monteur' : '';
    if (!name || name.split(' ').length < 2) throw Error('Bitte Vor- und Nachname eingeben.');
    if (!role) throw Error('Bitte Monteur oder Obermonteur wählen.');
    const teamId = String(body.teamId || '');
    if (!teams.some((t) => t.id === teamId && t.companyId === companyId)) throw Error('Team nicht gefunden.');
    if (workers.some((w) => w.companyId === companyId && key(w.name || '') === key(name))) throw Error('Diesen Mitarbeiter gibt es bei diesem Nachunternehmer bereits.');
    return { ...s, workers: [...workers, { id, companyId, teamId, name, role, rate: null, assessment: null }] };
  }
  throw Error('Ungültige Anfrage.');
}
