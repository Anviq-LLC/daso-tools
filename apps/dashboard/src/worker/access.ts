// Reads and edits the e-mail lists of the Cloudflare Access policies that guard the Daso tools.
// Only e-mail entries are touched; every other rule of a policy is sent back unchanged.
import { HttpError } from './auth.ts';

type Rule = Record<string, unknown>;
type Policy = { id: string; name: string; decision: string; include: Rule[]; reusable?: boolean; [key: string]: unknown };
type Fetcher = typeof fetch;

export type AccessPolicy = { id: string; name: string; decision: string; emails: string[]; otherRules: number; shared: boolean; apps: number };
export type AccessApp = { id: string; name: string; domains: string[]; policies: AccessPolicy[] };

const emailOf = (rule: Rule) => ((rule.email as { email?: string } | undefined)?.email ?? '').toLowerCase();
export const validEmail = (value: string) => /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(value);

async function call<T>(fetcher: Fetcher, token: string, url: string, init?: RequestInit): Promise<T> {
  const res = await fetcher('https://api.cloudflare.com/client/v4' + url, {
    ...init, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20000),
  }).catch(() => { throw new HttpError(502, 'Cloudflare ist nicht erreichbar.'); });
  const data = await res.json().catch(() => ({})) as { success?: boolean; result?: T; errors?: { message: string }[] };
  if (!res.ok || data.success === false) {
    const why = data.errors?.[0]?.message || 'HTTP ' + res.status;
    throw new HttpError(res.status === 403 || res.status === 401 ? 400 : 502, 'Cloudflare lehnt die Anfrage ab: ' + why + (res.status === 403 ? ' (Token braucht "Access: Apps und Richtlinien: Bearbeiten")' : ''));
  }
  return data.result as T;
}

export async function listAccess(fetcher: Fetcher, token: string, account: string): Promise<AccessApp[]> {
  const apps = await call<{ id: string; name: string; domain?: string; destinations?: { uri?: string }[]; self_hosted_domains?: string[] }[]>(fetcher, token, `/accounts/${account}/access/apps?per_page=100`);
  const out: AccessApp[] = [];
  for (const app of apps) {
    const policies = await call<Policy[]>(fetcher, token, `/accounts/${account}/access/apps/${app.id}/policies`);
    out.push({
      id: app.id, name: app.name,
      domains: [...new Set([app.domain, ...(app.self_hosted_domains ?? []), ...(app.destinations ?? []).map((d) => d.uri)].filter(Boolean) as string[])],
      policies: policies.map((p) => ({
        id: p.id, name: p.name, decision: p.decision,
        emails: p.include.map(emailOf).filter(Boolean), otherRules: p.include.filter((r) => !emailOf(r)).length,
        shared: !!p.reusable, apps: Number(p.app_count) || 1,
      })),
    });
  }
  return out;
}

type Change = { account: string; appId: string; policyId: string; email: string; add: boolean; actor: string; protectedEmails: string[] };

// Adds or removes one e-mail on one allow policy. Never removes the signed-in person or a protected owner address.
export async function changeEmail(fetcher: Fetcher, token: string, c: Change): Promise<AccessPolicy> {
  const email = c.email.trim().toLowerCase();
  if (!validEmail(email)) throw new HttpError(400, 'Bitte eine gültige E-Mail-Adresse eingeben.');
  const path = `/accounts/${c.account}/access/apps/${c.appId}/policies/${c.policyId}`;
  const policy = await call<Policy>(fetcher, token, path);
  if (policy.decision !== 'allow') throw new HttpError(400, 'Nur Richtlinien mit "Zulassen" können hier geändert werden.');
  const has = policy.include.some((r) => emailOf(r) === email);
  let include = policy.include;
  if (c.add) {
    if (!has) include = [...include, { email: { email } }];
  } else {
    if (email === c.actor.toLowerCase()) throw new HttpError(400, 'Du kannst dir den eigenen Zugang nicht entziehen.');
    if (c.protectedEmails.map((e) => e.toLowerCase()).includes(email)) throw new HttpError(400, 'Diese Adresse ist geschützt und kann nicht entfernt werden.');
    include = include.filter((r) => emailOf(r) !== email);
    if (!include.length) throw new HttpError(400, 'Eine Richtlinie braucht mindestens einen Eintrag.');
  }
  if (include !== policy.include) {
    const { id: _id, uid: _uid, created_at: _c, updated_at: _u, reusable: _r, app_count: _a, ...rest } = policy as Policy & Record<string, unknown>;
    // Shared (reusable) policies are written through the account-level route and change every tool that uses them.
    const writePath = policy.reusable ? `/accounts/${c.account}/access/policies/${c.policyId}` : path;
    await call(fetcher, token, writePath, { method: 'PUT', body: JSON.stringify({ ...rest, include }) });
  }
  return { id: policy.id, name: policy.name, decision: policy.decision, emails: include.map(emailOf).filter(Boolean), otherRules: include.filter((r) => !emailOf(r)).length, shared: !!policy.reusable, apps: Number(policy.app_count) || 1 };
}
