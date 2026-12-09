// The Lohntool's month figures for one person, read-only: the released snapshot when there is one, otherwise the live calculation.
import { liveMonth } from '../../../lohn/src/worker/month.ts';
import { HttpError, readOnly, type Env } from './auth.ts';

const RELEASED = ['freigegeben', 'abgeschlossen'];

export async function employeeMonth(env: Env, month: string, id: string) {
  if (!env.LOHN_DB) throw new HttpError(503, 'Lohndaten nicht verfügbar.');
  const lohn = readOnly(env.LOHN_DB);
  const saved = await lohn.prepare('SELECT status, snapshot FROM months WHERE month = ?').bind(month).first<{ status: string; snapshot: string | null }>();
  let rows: any[], status = saved?.status ?? 'in Berechnung';
  if (saved?.snapshot && RELEASED.includes(saved.status)) rows = JSON.parse(saved.snapshot).result?.rows ?? [];
  else {
    const live = await liveMonth({ DB: lohn, PLAN: env.PLAN, AUFMASS: env.AUFMASS, MA_DB: env.MA_DB } as never, month);
    rows = live.result.rows;
  }
  const row = rows.find((r) => r.resourceId === id);
  if (!row) throw new HttpError(404, 'Für diese Person gibt es in diesem Monat keine Lohndaten.');
  return { month, status, name: row.name, lines: row.lines, calendar: row.calendar ?? [], revenueBonus: row.revenueBonus ?? null, metrics: row.metrics, warnings: row.warnings };
}
