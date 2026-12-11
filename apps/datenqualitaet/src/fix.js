// Every fix goes through the owning tool's own API with the signed-in person's identity,
// so that tool's permissions, validation and audit log apply. This worker never writes to a database.
const employee = (d, id, change) => {
  const { name, role, email } = d.ma.employees.find((e) => e.id === id);
  return ['MITARBEITER_APP', '/api/employees', { id, name, role, email, ...change }];
};
const einteilung = (body) => ['EINTEILUNG_APP', '/api/data', body];
const aufmass = (...bodies) => ['AUFMASS_APP', '/api/data', ...bodies];
const find = (d, id) => d.aufmass.projects.find((p) => p.id === id);
const link = (projectId, planId) => ({ action: 'linkProject', projectId, planId });
const alias = (d, companyId, resourceId) => ['NU_APP', '/api/firm-alias', { companyId, alias: d.plan.resources.find((r) => r.id === resourceId).name }];

const OPS = {
  maEmail: (d, id, email) => employee(d, id, { email }),
  maRename: (d, id, name) => employee(d, id, { name }),
  maArchive: (d, id) => ['MITARBEITER_APP', '/api/employees/archive', { id, archived: true }],
  nuAlias: (d, id, companyId) => alias(d, companyId, id),
  nuAliasFirm: (d, companyId, id) => alias(d, companyId, id),
  nuMergeFirms: (d, companyId, targetId) => ['NU_APP', '/api/firm-alias', { op: 'mergeFirms', companyId, targetId }],
  nuArchiveWorker: (d, workerId) => ['NU_APP', '/api/firm-alias', { op: 'archiveWorker', workerId }],
  planDeleteUser: (d, id) => einteilung({ action: 'deleteUser', id }),
  planAddContractor: (d, id) => einteilung({ action: 'resource', kind: 'contractor', role: 'Nachunternehmer', name: d.nu.firms.find((f) => f.id === id).name }),
  planMergeContractor: (d, fromId, intoId) => einteilung({ action: 'mergeContractors', fromId, intoId }),
  planMergeProject: (d, fromId, intoId) => einteilung({ action: 'mergeProjects', fromId, intoId }),
  planArchiveResource: (d, id) => einteilung({ action: 'archiveResource', id, archived: true }),
  planArchiveProject: (d, id) => einteilung({ action: 'archiveProject', id, archived: true }),
  // An Einteilung project holds one Aufmaß, so an empty one is moved out of the way first.
  aufLink: (d, projectId, planId) => {
    const holder = d.aufmass.projects.find((p) => p.planId === planId);
    return aufmass(...(holder ? [{ action: 'unlinkProject', projectId: holder.id }, { action: 'archiveProject', projectId: holder.id, archived: true }] : []), link(projectId, planId));
  },
  aufAttach: (d, planId, projectId) => aufmass(...(find(d, projectId).archived_at ? [{ action: 'archiveProject', projectId, archived: false }] : []), link(projectId, planId)),
  aufRelink: (d, projectId, planId) => aufmass({ action: 'unlinkProject', projectId }, link(projectId, planId)),
  aufUnlink: (d, projectId) => aufmass({ action: 'unlinkProject', projectId }),
  aufArchive: (d, projectId) => aufmass({ action: 'archiveProject', projectId, archived: true }),
  aufAllow: (d, planId) => aufmass({ action: 'allowPlanProject', planId }),
};

const HOSTS = { MITARBEITER_APP: 'LINK_MITARBEITER', NU_APP: 'LINK_NACHUNTERNEHMER', EINTEILUNG_APP: 'LINK_EINTEILUNG', AUFMASS_APP: 'LINK_AUFMASS' };

// Only an action that a current finding offers may run; ids and select values are never taken on trust.
export function findAction(findings, op, id, value) {
  for (const f of findings) for (const r of f.records) for (const a of r.actions || []) {
    if (a.op !== op || a.id !== id) continue;
    if (!a.input) return a;
    if (a.input.type === 'select' ? a.input.options.some((o) => o.value === value) : value) return a;
  }
  return null;
}

export async function applyFix(env, request, email, data, { op, id, value }) {
  const [binding, path, ...bodies] = OPS[op](data, id, value);
  if (!env[binding]) return { status: 503, error: 'Dieses Tool ist nicht verbunden. Bitte dort korrigieren.' };
  const headers = { 'content-type': 'application/json', 'cf-access-authenticated-user-email': email };
  const token = request.headers.get('cf-access-jwt-assertion');
  if (token) headers['cf-access-jwt-assertion'] = token;
  const url = (env[HOSTS[binding]] || 'https://tool.invalid').replace(/\/+$/, '') + path;
  let res, done = 0;
  for (const body of bodies) {
    res = await env[binding].fetch(new Request(url, { method: 'POST', headers, body: JSON.stringify(body) }));
    if (!res.ok) break;
    done++;
  }
  if (res.ok) return { status: 200 };
  const partial = done ? `Nur teilweise ausgeführt (${done} von ${bodies.length} Schritten), bitte neu prüfen. ` : '';
  const text = await res.text();
  let error;
  try { error = JSON.parse(text).error; } catch { error = text.length < 200 && !text.startsWith('<') ? text : ''; }
  return { status: res.status, error: partial + (error || `Das Tool hat die Änderung abgelehnt (${res.status}).`) };
}
