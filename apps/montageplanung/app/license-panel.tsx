'use client';
import { useRef, useState } from 'react';
import { Loader2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { LICENSE_LABEL, LICENSE_MAX_FILES, type LicenseStatus } from '@/lib/license';

export type LicensePerson = { resourceId: string; name: string; status: LicenseStatus | 'missing'; at: string; files: { id: string; name: string; type: string }[] };

const reasons: { value: Exclude<LicenseStatus, 'scanned'>; label: string }[] = [
  { value: 'surrendered', label: 'Führerschein abgegeben' },
  { value: 'none', label: 'Ich besitze keinen Führerschein' },
  { value: 'lost', label: 'Führerschein verloren' },
];

// Shown instead of the app until a Monteur has handed in the licence or given a reason.
export function LicenseGate({ onDone }: { onDone: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function send(init: RequestInit) {
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/license', { method: 'POST', ...init });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || 'Speichern fehlgeschlagen.');
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const upload = () => { const form = new FormData(); files.forEach(f => form.append('file', f)); return send({ body: form }); };
  const saveReason = () => send({ headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: reason }) });

  return (
    <main className="content" style={{ maxWidth: 560, margin: '3rem auto', padding: '0 1rem' }}>
      <section className="panel" style={{ padding: '1.5rem', display: 'grid', gap: '1.25rem' }}>
        <div>
          <h1>Führerschein hinterlegen</h1>
          <p>Bitte fotografiere deinen Führerschein (Vorder- und Rückseite) oder lade eine Datei hoch. Danach kannst du die App wie gewohnt nutzen.</p>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="form-field">
          <input ref={input} type="file" accept="image/*,application/pdf" multiple hidden onChange={e => setFiles(Array.from(e.target.files ?? []).slice(0, LICENSE_MAX_FILES))} />
          <Button type="button" variant="outline" disabled={busy} onClick={() => input.current?.click()}><Upload />Foto oder Datei wählen</Button>
          {files.length > 0 && <small>{files.map(f => f.name).join(', ')}</small>}
          <Button type="button" disabled={busy || !files.length} onClick={upload}>{busy ? <Loader2 className="spin" /> : <Upload />}Hochladen</Button>
        </div>
        <div className="form-field">
          <b>Kein Führerschein zum Hochladen?</b>
          {reasons.map(r => (
            <label key={r.value} className="resource-option"><input type="radio" name="license-reason" checked={reason === r.value} onChange={() => setReason(r.value)} /><span>{r.label}</span></label>
          ))}
          <Button type="button" variant="outline" disabled={busy || !reason} onClick={saveReason}>Angabe speichern</Button>
          <small>Die Geschäftsführung wird darüber informiert.</small>
        </div>
      </section>
    </main>
  );
}

const when = (iso: string) => (iso ? new Date(iso).toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin' }) : '');

// For Planer and Buchhaltung: who handed in what, with the documents.
export function LicenseOverview({ people }: { people: LicensePerson[] }) {
  return (
    <section className="panel resource-panel">
      <div className="section-heading">
        <div>
          <h2>Führerscheine</h2>
          <p>Monteure und Obermonteure laden ihren Führerschein selbst hoch. Wer keinen hochladen kann, gibt einen Grund an.</p>
        </div>
      </div>
      <Table>
        <TableHeader><TableRow><TableHead>Mitarbeiter</TableHead><TableHead>Stand</TableHead><TableHead>Am</TableHead><TableHead>Dateien</TableHead></TableRow></TableHeader>
        <TableBody>
          {people.map(p => (
            <TableRow key={p.resourceId}>
              <TableCell><b>{p.name}</b></TableCell>
              <TableCell style={p.status !== 'scanned' ? { color: '#a65a00' } : undefined}>{LICENSE_LABEL[p.status]}</TableCell>
              <TableCell>{when(p.at)}</TableCell>
              <TableCell>{p.files.map((f, i) => <a key={f.id} href={'/api/license?file=' + f.id} target="_blank" rel="noreferrer" style={{ marginRight: '.75rem' }}>{p.files.length > 1 ? `Datei ${i + 1}` : 'Ansehen'}</a>)}</TableCell>
            </TableRow>
          ))}
          {!people.length && <TableRow><TableCell colSpan={4}>Noch keine Einträge.</TableCell></TableRow>}
        </TableBody>
      </Table>
    </section>
  );
}
