import { addAliases } from '../dist/admin.mjs';

export function addAlias(state, body) {
  const companies = state?.companies || [], id = String(body.companyId || ''), alias = String(body.alias || '').trim().slice(0, 160);
  const company = companies.find((c) => c.id === id && !c.archived && !c.inactive);
  if (!company) throw Error('Nachunternehmer nicht gefunden.');
  if (!alias) throw Error('Bitte einen Namen angeben.');
  return { ...state, companies: companies.map((c) => (c === company ? { ...c, aliases: addAliases(c.aliases, [alias], c.name) } : c)) };
}
