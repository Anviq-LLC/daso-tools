import { addAliases, mergeCompanies, mergePreview, setWorkerArchived } from '../dist/admin.mjs';

export function applyFirmFix(state, body) {
  if (body.op === 'archiveWorker') return setWorkerArchived(state || {}, String(body.workerId || ''), true);
  if (body.op === 'mergeFirms') {
    const from = String(body.companyId || ''), into = String(body.targetId || '');
    if (mergePreview(state || {}, from, into).keyConflicts) throw Error('Beide Firmen haben Abrechnungen für dieselbe Woche. Bitte im Nachunternehmer-Tool zusammenführen.');
    return mergeCompanies(state, from, into);
  }
  return addAlias(state, body);
}

export function addAlias(state, body) {
  const companies = state?.companies || [], id = String(body.companyId || ''), alias = String(body.alias || '').trim().slice(0, 160);
  const company = companies.find((c) => c.id === id && !c.archived && !c.inactive);
  if (!company) throw Error('Nachunternehmer nicht gefunden.');
  if (!alias) throw Error('Bitte einen Namen angeben.');
  return { ...state, companies: companies.map((c) => (c === company ? { ...c, aliases: addAliases(c.aliases, [alias], c.name) } : c)) };
}
