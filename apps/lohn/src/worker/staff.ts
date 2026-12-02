import { isOfficeRole } from '../import/plan.ts';
import { readOnly, type Env } from './auth.ts';
import type { Employee } from './sources.ts';

// Same normalisation as the name key of payroll_employees.
export const nameKey = (s: string) => s.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('de-DE');

export type MaPerson = { id: string; name: string; role: string; email: string | null; archived_at: string | null };
// A payroll person (own row in payroll_employees, or an MA-only row) together with the Mitarbeiter id its time data is keyed by.
export type OfficeLink = { id: string; role: string; maId: string };
export type MaStaff = { extras: (Employee & { name_key: string; from_month: string; removed_from_month: string | null })[]; links: OfficeLink[] };
export const NO_STAFF: MaStaff = { extras: [], links: [] };

// Office and management staff from the Mitarbeiter tool. Counts only once its switch is on; any failure means "no data".
export async function readMaOffice(ma: D1Database | undefined): Promise<MaPerson[]> {
  if (!ma) return [];
  try {
    const db = readOnly(ma);
    const flag = await db.prepare("SELECT value FROM settings WHERE key = 'master'").first<{ value: string }>();
    if (flag?.value !== '1') return [];
    const rows = (await db.prepare('SELECT id, name, role, email, archived_at FROM employees').all<MaPerson>()).results;
    return rows.filter(p => isOfficeRole(p.role));
  } catch {
    return [];
  }
}

// Merges the Mitarbeiter office staff into payroll without losing anything:
// - already in the planning (same id or name): the planning keeps them;
// - same name as a payroll_employees row: that row (and its id, salary, inputs, history) stays, the MA id only links time data to it;
// - otherwise: a new entry under the MA id, listed while the person is not archived there.
export function mergeMaStaff(
  ma: MaPerson[], planned: Employee[], local: { id: string; name_key: string; role: string }[],
): MaStaff {
  const plannedIds = new Set(planned.map(p => p.id));
  const plannedNames = new Set(planned.map(p => nameKey(p.name)));
  const localByName = new Map(local.map(p => [p.name_key, p]));
  const out: MaStaff = { extras: [], links: [] };
  for (const person of ma) {
    const key = nameKey(person.name);
    if (plannedIds.has(person.id) || plannedNames.has(key)) continue;
    const own = localByName.get(key);
    if (own) { out.links.push({ id: own.id, role: own.role, maId: person.id }); continue; }
    if (person.archived_at) continue;
    out.extras.push({ id: person.id, name: person.name.replace(/\s+/g, ' ').trim(), role: person.role, name_key: key, from_month: '0000-00', removed_from_month: null });
    out.links.push({ id: person.id, role: person.role, maId: person.id });
  }
  return out;
}

export async function maStaff(env: Env, planned: Employee[], local: { id: string; name_key: string; role: string }[]): Promise<MaStaff> {
  const ma = await readMaOffice(env.MA_DB);
  return ma.length ? mergeMaStaff(ma, planned, local) : NO_STAFF;
}
