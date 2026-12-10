import test from 'node:test';
import assert from 'node:assert/strict';
import { changeEmail, listAccess } from '../src/cf-access.js';

function cloudflare(policy) {
  const calls = [];
  const fetcher = (async (url, init) => {
    const path = url.replace('https://api.cloudflare.com/client/v4', '');
    calls.push({ url: path, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const result = path.includes('/policies/') ? policy
      : path.endsWith('/policies') ? [policy]
      : [{ id: 'app1', name: 'Daso Tools', self_hosted_domains: ['rechnung.dasoluft.com'] }];
    if (init?.method === 'PUT') Object.assign(policy, JSON.parse(String(init.body)));
    return new Response(JSON.stringify({ success: true, result }), { status: 200 });
  });
  return { fetcher, calls };
}
const base = () => ({ id: 'p1', name: 'Team', decision: 'allow', created_at: 'x', updated_at: 'y',
  include: [{ email: { email: 'a@dasoluft.com' } }, { email: { email: 'b@dasoluft.com' } }, { email_domain: { domain: 'example.de' } }] });
const change = (over) => ({ account: 'acc', appId: 'app1', policyId: 'p1', email: 'c@dasoluft.com', add: true, actor: 'a@dasoluft.com', protectedEmails: ['owner@dasoluft.com'], ...over });

test('lists apps with their policy e-mails and counts other rules', async () => {
  const { fetcher } = cloudflare(base());
  const apps = await listAccess(fetcher, 't', 'acc');
  assert.deepEqual(apps[0].domains, ['rechnung.dasoluft.com']);
  assert.deepEqual(apps[0].policies[0].emails, ['a@dasoluft.com', 'b@dasoluft.com']);
  assert.equal(apps[0].policies[0].otherRules, 1);
});

test('adding an e-mail keeps every other rule and sends no read-only fields', async () => {
  const { fetcher, calls } = cloudflare(base());
  const result = await changeEmail(fetcher, 't', change({ email: ' C@Dasoluft.com ' }));
  const put = calls.find((c) => c.method === 'PUT');
  assert.equal(put.body.include.length, 4);
  assert.deepEqual(put.body.include.at(-1), { email: { email: 'c@dasoluft.com' } });
  assert.ok(put.body.include.some((r) => r.email_domain));
  assert.equal(put.body.id, undefined);
  assert.equal(put.body.created_at, undefined);
  assert.ok(result.emails.includes('c@dasoluft.com'));
});

test('removing works, but not for yourself, an owner, or the last entry', async () => {
  const one = cloudflare(base());
  await changeEmail(one.fetcher, 't', change({ email: 'b@dasoluft.com', add: false }));
  assert.equal(one.calls.find((c) => c.method === 'PUT').body.include.length, 2);
  await assert.rejects(changeEmail(cloudflare(base()).fetcher, 't', change({ email: 'A@dasoluft.com', add: false })), /eigenen Zugang/);
  const withOwner = base();
  withOwner.include.push({ email: { email: 'owner@dasoluft.com' } });
  await assert.rejects(changeEmail(cloudflare(withOwner).fetcher, 't', change({ email: 'owner@dasoluft.com', add: false })), /geschützt/);
  const single = { ...base(), include: [{ email: { email: 'b@dasoluft.com' } }] };
  await assert.rejects(changeEmail(cloudflare(single).fetcher, 't', change({ email: 'b@dasoluft.com', add: false })), /mindestens/);
});

test('a shared policy is written through the account-level route', async () => {
  const { fetcher, calls } = cloudflare({ ...base(), reusable: true, app_count: 3 });
  const result = await changeEmail(fetcher, 't', change({}));
  assert.equal(calls.find((c) => c.method === 'PUT').url, '/accounts/acc/access/policies/p1');
  assert.equal(calls.find((c) => c.method === 'PUT').body.reusable, undefined);
  assert.deepEqual([result.shared, result.apps], [true, 3]);
});

test('rejects bad addresses and block policies without calling Cloudflare to write', async () => {
  const { fetcher, calls } = cloudflare(base());
  await assert.rejects(changeEmail(fetcher, 't', change({ email: 'kein-mail' })), /gültige/);
  const block = cloudflare({ ...base(), decision: 'deny' });
  await assert.rejects(changeEmail(block.fetcher, 't', change({})), /Zulassen/);
  assert.equal(calls.filter((c) => c.method === 'PUT').length + block.calls.filter((c) => c.method === 'PUT').length, 0);
});

import { syncSignIn } from '../src/cf-access.js';
test('sign-in sync adds outside addresses once per shared policy and skips domain-covered ones', async () => {
  const policy = { ...base(), reusable: true, app_count: 2, include: [{ email: { email: 'a@dasoluft.com' } }, { email_domain: { domain: 'dasoluft.com' } }] };
  const { fetcher, calls } = cloudflare(policy);
  assert.equal(await syncSignIn(fetcher, 't', 'acc', 'new@dasoluft.com', true, 'a@dasoluft.com', []), '');
  assert.equal(calls.filter((c) => c.method === 'PUT').length, 0, 'covered by the domain rule');
  assert.equal(await syncSignIn(fetcher, 't', 'acc', 'ext@gmail.com', true, 'a@dasoluft.com', []), '');
  assert.equal(calls.filter((c) => c.method === 'PUT').length, 1);
  assert.equal(await syncSignIn(fetcher, 't', 'acc', 'ext@gmail.com', false, 'a@dasoluft.com', []), '');
  assert.equal(calls.filter((c) => c.method === 'PUT').length, 2);
  assert.equal(await syncSignIn(fetcher, 't', 'acc', 'nobody@gmail.com', false, 'a@dasoluft.com', []), '', 'nothing to remove');
  assert.equal(calls.filter((c) => c.method === 'PUT').length, 2);
});
