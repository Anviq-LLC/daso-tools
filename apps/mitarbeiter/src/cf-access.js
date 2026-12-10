// Reads and edits the e-mail lists of the Cloudflare Access policies that guard the Daso tools.
// Only e-mail entries are touched; every other rule of a policy is sent back unchanged.
const fail = (status, message) => Object.assign(new Error(message), { status });

const emailOf = (rule) => String(rule?.email?.email ?? '').toLowerCase();
export const validEmail = (value) => /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(value);

async function call(fetcher, token, url, init) {
  const res = await fetcher('https://api.cloudflare.com/client/v4' + url, {
    ...init, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20000),
  }).catch(() => { throw fail(502, 'Cloudflare ist nicht erreichbar.'); });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.success === false) {
    const why = data.errors?.[0]?.message || 'HTTP ' + res.status;
    throw fail(res.status === 403 || res.status === 401 ? 400 : 502, 'Cloudflare lehnt die Anfrage ab: ' + why + (res.status === 403 ? ' (Token braucht "Access: Apps und Richtlinien" mit Bearbeiten.)' : ''));
  }
  return data.result;
}

export async function listAccess(fetcher, token, account) {
  const apps = await call(fetcher, token, `/accounts/${account}/access/apps?per_page=100`);
  const out = [];
  for (const app of apps) {
    const policies = await call(fetcher, token, `/accounts/${account}/access/apps/${app.id}/policies`);
    out.push({
      id: app.id, name: app.name,
      domains: [...new Set([app.domain, ...(app.self_hosted_domains ?? []), ...(app.destinations ?? []).map((d) => d.uri)].filter(Boolean))],
      policies: policies.map((p) => ({
        id: p.id, name: p.name, decision: p.decision, domains: p.include.map((r) => String(r?.email_domain?.domain ?? '').toLowerCase()).filter(Boolean),
        emails: p.include.map(emailOf).filter(Boolean), otherRules: p.include.filter((r) => !emailOf(r)).length,
        shared: !!p.reusable, apps: Number(p.app_count) || 1,
      })),
    });
  }
  return out;
}

// Adds or removes one e-mail on one allow policy. Never removes the signed-in person or a protected owner address.
export async function changeEmail(fetcher, token, c) {
  const email = c.email.trim().toLowerCase();
  if (!validEmail(email)) throw fail(400, 'Bitte eine gültige E-Mail-Adresse eingeben.');
  const path = `/accounts/${c.account}/access/apps/${c.appId}/policies/${c.policyId}`;
  const policy = await call(fetcher, token, path);
  if (policy.decision !== 'allow') throw fail(400, 'Nur Richtlinien mit "Zulassen" können hier geändert werden.');
  const has = policy.include.some((r) => emailOf(r) === email);
  let include = policy.include;
  if (c.add) {
    if (!has) include = [...include, { email: { email } }];
  } else {
    if (email === c.actor.toLowerCase()) throw fail(400, 'Du kannst dir den eigenen Zugang nicht entziehen.');
    if (c.protectedEmails.map((e) => e.toLowerCase()).includes(email)) throw fail(400, 'Diese Adresse ist geschützt und kann nicht entfernt werden.');
    include = include.filter((r) => emailOf(r) !== email);
    if (!include.length) throw fail(400, 'Eine Richtlinie braucht mindestens einen Eintrag.');
  }
  if (include !== policy.include) {
    const { id, uid, created_at, updated_at, reusable, app_count, ...rest } = policy;
    // Shared (reusable) policies are written through the account-level route and change every tool that uses them.
    const writePath = reusable ? `/accounts/${c.account}/access/policies/${c.policyId}` : path;
    await call(fetcher, token, writePath, { method: 'PUT', body: JSON.stringify({ ...rest, include }) });
  }
  return { id: policy.id, name: policy.name, decision: policy.decision, emails: include.map(emailOf).filter(Boolean), otherRules: include.filter((r) => !emailOf(r)).length, shared: !!policy.reusable, apps: Number(policy.app_count) || 1 };
}

// Keeps the sign-in lists in step with a person: adds the address where no domain rule already lets it in, or removes the explicit entry.
// Returns a short German note when something could not be done, otherwise ''.
export async function syncSignIn(fetcher, token, account, email, add, actor, protectedEmails) {
  const mail = String(email || '').trim().toLowerCase();
  if (!validEmail(mail)) return '';
  const done = new Set(), problems = [];
  try {
    for (const app of await listAccess(fetcher, token, account)) {
      for (const p of app.policies) {
        if (p.decision !== 'allow' || done.has(p.id)) continue;
        done.add(p.id);
        const listed = p.emails.includes(mail), covered = p.domains.includes(mail.split('@')[1]);
        if (add ? listed || covered : !listed) continue;
        try { await changeEmail(fetcher, token, { account, appId: app.id, policyId: p.id, email: mail, add, actor, protectedEmails }); }
        catch (e) { problems.push(e.message); }
      }
    }
  } catch (e) { problems.push(e.message); }
  return problems.length ? 'Cloudflare-Anmeldeliste nicht angepasst: ' + problems[0] : '';
}
