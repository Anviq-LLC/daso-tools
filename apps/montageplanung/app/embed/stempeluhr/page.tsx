'use client';
import { useCallback, useEffect, useState } from 'react';

type Punch = { id: string; resource_id: string; project_id: string | null; started: string; ended: string | null };
type Project = { id: string; name: string; archived_at: string | null };
type Data = { me?: { resourceId: string | null; accessRole: string }; punches: Punch[]; projects: Project[] };

const time = (iso: string) => new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' });

// Compact clock for the portal. It writes through the same /api/data actions as the main screen, so the data lands in this app.
export default function Stempeluhr() {
  const [data, setData] = useState<Data | null>(null);
  const [project, setProject] = useState('travel');
  const [pause, setPause] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(() => fetch('/api/data').then((r) => r.json() as Promise<any>).then((d) => { if (d.error) throw Error(d.error); setData(d); }).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);

  const me = data?.me?.resourceId || '';
  const active = data?.punches.find((p) => p.resource_id === me && !p.ended);
  const projects = (data?.projects || []).filter((p) => !p.archived_at);

  async function stamp() {
    setBusy(true); setError('');
    try {
      if (!navigator.geolocation) throw Error('Dieser Browser unterstützt keine Standortabfrage.');
      const pos = await new Promise<GeolocationPosition>((ok, no) => navigator.geolocation.getCurrentPosition(ok, () => no(Error('Standort nicht verfügbar. Bitte Standortzugriff erlauben.')), { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }));
      const location = { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy };
      const body = active ? { action: 'clockOut', id: active.id, location, pause: pause === '' ? null : Number(pause) } : { action: 'clockIn', resourceId: me, projectId: project === 'travel' ? null : project, location };
      const r = await fetch('/api/data', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const d: any = await r.json();
      if (!r.ok) throw Error(d.error);
      setPause('');
      await load();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  const box = { font: '16px system-ui, sans-serif', padding: 16, color: '#17233a' } as const;
  const field = { width: '100%', minHeight: 44, padding: '0 10px', border: '1px solid #e0e6ee', borderRadius: 8, background: '#fff', font: 'inherit', marginBottom: 12 } as const;
  const button = { width: '100%', minHeight: 52, border: 0, borderRadius: 8, background: active ? '#bd3747' : '#492ade', color: '#fff', font: '600 16px system-ui', cursor: 'pointer' } as const;
  if (!data) return <div style={box}>{error || 'Lädt…'}</div>;
  if (!me) return <div style={box}>Kein eigener Mitarbeiterdatensatz hinterlegt.</div>;
  return (
    <div style={box}>
      <p style={{ margin: '0 0 12px' }}><b>{active ? `Eingestempelt seit ${time(active.started)} Uhr` : 'Nicht eingestempelt'}</b></p>
      {active ? (
        <>
          <label style={{ display: 'block', fontSize: 13, color: '#69778d', marginBottom: 4 }}>Pause in Minuten</label>
          <input style={field} type="number" min="0" inputMode="numeric" value={pause} onChange={(e) => setPause(e.target.value)} />
        </>
      ) : (
        <select style={field} value={project} onChange={(e) => setProject(e.target.value)} aria-label="Baustelle">
          <option value="travel">Anfahrt, keine Baustelle</option>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      )}
      <button style={button} onClick={stamp} disabled={busy}>{busy ? 'Bitte warten…' : active ? 'Ausstempeln' : 'Einstempeln'}</button>
      {error && <p role="alert" style={{ color: '#bd3747', margin: '12px 0 0' }}>{error}</p>}
    </div>
  );
}
