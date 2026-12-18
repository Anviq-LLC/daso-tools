import { env } from 'cloudflare:workers';
import { z } from 'zod';
import { db, bucket, currentUser, type CurrentUser } from '@/db/raw';
import { LICENSE_MAX_BYTES, LICENSE_MAX_FILES, LICENSE_TYPES, licenseDue, mustHaveLicense } from '@/lib/license';

type Row = { resource_id: string; status: string; files: string; at: string; name?: string };
type Stored = { id: string; name: string; type: string };

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });
const filesOf = (row: Row): Stored[] => { try { return JSON.parse(row.files); } catch { return []; } };
const office = (user: CurrentUser) => user.accessRole === 'planer' || user.accessRole === 'buchhaltung';
const view = (row: Row) => ({ resourceId: row.resource_id, name: row.name ?? '', status: row.status, at: row.at, files: filesOf(row) });

// Everyone who has to hand in a licence, with what they handed in so far.
async function overview() {
  const d = db();
  const [rows, users, grants] = await Promise.all([
    d.prepare('SELECT l.*,r.name FROM licenses l LEFT JOIN resources r ON r.id=l.resource_id').all<Row>(),
    d.prepare('SELECT email,name,resource_id FROM users WHERE resource_id IS NOT NULL').all<{ email: string; name: string; resource_id: string }>(),
    env.MA_DB?.prepare("SELECT email,role FROM app_access WHERE app='einteilung'").all<{ email: string; role: string }>().catch(() => null),
  ]);
  const required = new Map(users.results.filter(u => grants?.results.some(g => g.email.toLowerCase() === u.email.toLowerCase() && mustHaveLicense(g.role, u.resource_id))).map(u => [u.resource_id, u.name]));
  const handed = new Map(rows.results.map(r => [r.resource_id, r]));
  const people = [
    ...rows.results.map(view),
    ...[...required].filter(([id]) => !handed.has(id)).map(([resourceId, name]) => ({ resourceId, name, status: 'missing', at: '', files: [] as Stored[] })),
  ];
  return people.sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

async function download(user: CurrentUser, id: string) {
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response('Datei nicht gefunden', { status: 404 });
  const row = await db().prepare('SELECT * FROM licenses WHERE files LIKE ?').bind('%"' + id + '"%').first<Row>();
  const file = row && filesOf(row).find(f => f.id === id);
  if (!row || !file || !(office(user) || row.resource_id === user.resourceId)) return new Response('Datei nicht gefunden', { status: 404 });
  const object = await bucket().get('license/' + id);
  if (!object) return new Response('Datei nicht verfügbar', { status: 404 });
  return new Response(object.body, { headers: { 'Content-Type': file.type, 'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(file.name)}`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });
}

export async function GET(r: Request) {
  const user = await currentUser(r);
  if (!user) return json({ error: 'Bitte anmelden.' }, 401);
  try {
    const file = new URL(r.url).searchParams.get('file');
    if (file) return await download(user, file);
    if (office(user)) return json({ due: licenseDue(), people: await overview() });
    const row = user.resourceId ? await db().prepare('SELECT * FROM licenses WHERE resource_id=?').bind(user.resourceId).first<Row>() : null;
    return json({ due: licenseDue(), mine: row ? view(row) : null });
  } catch (e) {
    console.error(e);
    return json({ error: 'Die Angaben konnten nicht geladen werden.' }, 503);
  }
}

async function save(resourceId: string, status: string, files: Stored[]) {
  const d = db();
  const old = await d.prepare('SELECT * FROM licenses WHERE resource_id=?').bind(resourceId).first<Row>();
  await d.prepare('INSERT INTO licenses(resource_id,status,files,at) VALUES(?,?,?,?) ON CONFLICT(resource_id) DO UPDATE SET status=excluded.status,files=excluded.files,at=excluded.at')
    .bind(resourceId, status, JSON.stringify(files), new Date().toISOString()).run();
  if (old) await Promise.all(filesOf(old).map(f => bucket().delete('license/' + f.id)));
}

export async function POST(r: Request) {
  const user = await currentUser(r);
  if (!user) return json({ error: 'Bitte anmelden.' }, 401);
  if (r.headers.get('origin') && r.headers.get('origin') !== new URL(r.url).origin) return json({ error: 'Anfrage abgelehnt.' }, 403);
  if (!mustHaveLicense(user.accessRole, user.resourceId)) return json({ error: 'Keine Berechtigung.' }, 403);
  const written: string[] = [];
  try {
    if (r.headers.get('content-type')?.includes('application/json')) {
      const { status } = z.object({ status: z.enum(['surrendered', 'none', 'lost']) }).parse(await r.json());
      await save(user.resourceId!, status, []);
      return json({ ok: true });
    }
    const files = (await r.formData()).getAll('file').filter((f): f is File => f instanceof File);
    if (!files.length || files.length > LICENSE_MAX_FILES) return json({ error: `Bitte 1 bis ${LICENSE_MAX_FILES} Dateien auswählen.` }, 400);
    if (files.some(f => !f.size || f.size > LICENSE_MAX_BYTES || !LICENSE_TYPES.includes(f.type))) return json({ error: 'Erlaubt sind Fotos und PDF-Dateien bis 10 MB.' }, 400);
    const stored: Stored[] = [];
    for (const file of files) {
      const id = crypto.randomUUID();
      await bucket().put('license/' + id, file.stream(), { httpMetadata: { contentType: file.type } });
      written.push(id);
      stored.push({ id, name: file.name.slice(0, 120) || 'Fuehrerschein', type: file.type });
    }
    await save(user.resourceId!, 'scanned', stored);
    return json({ ok: true });
  } catch (e) {
    console.error(e);
    await Promise.all(written.map(id => bucket().delete('license/' + id).catch(() => {})));
    return json({ error: 'Speichern fehlgeschlagen. Bitte erneut versuchen.' }, 503);
  }
}
