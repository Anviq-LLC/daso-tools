import { useEffect, useState } from 'react';
import { api } from '../api.ts';

type Policy = { id: string; name: string; decision: string; emails: string[]; otherRules: number; shared: boolean; apps: number };
type App = { id: string; name: string; domains: string[]; policies: Policy[] };
type Data = { configured: boolean; you?: string; protectedEmails?: string[]; apps?: App[] };

export function Access() {
  const [d, setD] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [token, setToken] = useState('');
  const [fresh, setFresh] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const load = () => api<Data>('/api/access').then((r) => { setD(r); setError(''); }).catch((e) => setError(e.message));
  useEffect(() => { void load(); }, []);

  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true); setNote(''); setError('');
    try { await work(); setNote(done); await load(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const change = (app: App, policy: Policy, email: string, add: boolean) =>
    run(() => api('/api/access/email', { method: 'POST', json: { appId: app.id, policyId: policy.id, email, add } }), add ? 'Zugang hinzugefügt.' : 'Zugang entfernt.');

  if (!d) return <section className="card"><p role={error ? 'alert' : 'status'} className={error ? 'err' : ''}>{error || 'Zugriffe werden geladen …'}</p></section>;

  if (!d.configured) {
    return <section className="card">
      <h2>Cloudflare verbinden</h2>
      <p className="muted">Damit du hier festlegen kannst, wer sich an den Tools anmelden darf, braucht diese Seite einen Cloudflare-Token. Erstellen: Cloudflare, Konto verwalten, API-Token, eigenen Token anlegen, Berechtigung "Konto · Access: Apps und Richtlinien · Bearbeiten". Der Token wird verschlüsselt gespeichert und nie wieder angezeigt.</p>
      <form onSubmit={(e) => { e.preventDefault(); void run(() => api('/api/access/token', { method: 'PUT', json: { token } }).then(() => setToken('')), 'Token gespeichert.'); }}>
        <label>API-Token<input type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} /></label>
        <button disabled={busy || !token}>Speichern und prüfen</button>
      </form>
      {error && <p className="err" role="alert">{error}</p>}
    </section>;
  }

  return <>
    <section className="card">
      <h2>Zugriff auf die Tools</h2>
      <p className="muted">Wer in einer Richtlinie steht, darf sich bei den zugehörigen Tools anmelden. Zusätzlich braucht die Person im jeweiligen Tool eine Rolle (zum Beispiel Büro oder Buchhaltung in der Einteilung). Eigene und geschützte Adressen lassen sich nicht entfernen. Jede Änderung wird protokolliert.</p>
      {note && <p role="status">{note}</p>}
      {error && <p className="err" role="alert">{error}</p>}
    </section>
    {d.apps?.map((app) => <section className="card" key={app.id}>
      <h2>{app.name}</h2>
      <p className="muted">{app.domains.join(', ') || 'Keine Adresse hinterlegt'}</p>
      {app.policies.map((policy) => {
        const editable = policy.decision === 'allow';
        return <div key={policy.id}>
          <h3>{policy.name} <small className="muted">({policy.decision === 'allow' ? 'Zulassen' : policy.decision})</small></h3>
          <ul>
            {policy.emails.map((email) => <li key={email}>{email}{' '}
              {editable && email !== d.you && !d.protectedEmails?.includes(email) &&
                <button disabled={busy} onClick={() => confirm(`${email} den Zugang entziehen?`) && void change(app, policy, email, false)}>Entfernen</button>}
            </li>)}
          </ul>
          {policy.shared && <p className="muted">Geteilte Richtlinie: gilt für {policy.apps} App(s) gleichzeitig.</p>}
          {policy.otherRules > 0 && <p className="muted">Dazu {policy.otherRules} weitere Regel(n), die hier nicht geändert werden.</p>}
          {editable && <form onSubmit={(e) => { e.preventDefault(); const v = fresh[policy.id]; if (v) void change(app, policy, v, true).then(() => setFresh({ ...fresh, [policy.id]: '' })); }}>
            <label>E-Mail hinzufügen<input type="email" value={fresh[policy.id] ?? ''} onChange={(e) => setFresh({ ...fresh, [policy.id]: e.target.value })} /></label>
            <button disabled={busy || !fresh[policy.id]}>Hinzufügen</button>
          </form>}
        </div>;
      })}
    </section>)}
    <section className="card">
      <button disabled={busy} onClick={() => confirm('Cloudflare-Token entfernen?') && void run(() => api('/api/access/token', { method: 'DELETE' }), 'Token entfernt.')}>Cloudflare-Token entfernen</button>
    </section>
  </>;
}
