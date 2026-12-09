// Sheet/transfer status per project, week and subcontractor. Kept in its own row so it never collides with the main state token.
const PAYERS = /^(david sommerhoff|sandra harzbecker)$/i;
const KEY = /^aufmass-v4\|.{1,300}$/s;

export async function payerName(env, email) {
  if (env.DEV_IDENTITY === '1' && email === 'dev@localhost') return 'Entwicklung';
  const row = await env.MA_DB?.prepare('SELECT name FROM employees WHERE lower(email) = ? AND archived_at IS NULL').bind(email).first().catch(() => null);
  return PAYERS.test(row?.name || '') ? row.name : '';
}

// Returns the next flow, or null when the request is not allowed.
export function applyFlow(flow, body, payer, now = new Date()) {
  if (!body || !['sheets', 'transfers'].includes(body.kind) || !KEY.test(body.key || '')) return null;
  if (body.kind === 'transfers' && !payer) return null;
  const bucket = { ...(flow?.[body.kind] || {}) };
  if (body.kind === 'sheets') bucket[body.key] ??= { at: now.toISOString() };
  else if (body.paid === false) delete bucket[body.key];
  else bucket[body.key] = { at: now.toISOString().slice(0, 10), by: payer };
  return { sheets: {}, transfers: {}, ...flow, [body.kind]: bucket };
}
