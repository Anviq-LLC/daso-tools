// Hours and absences from the Montageplanung tables, bucketed on Europe/Berlin days.
import { countFromEarliest } from './stamp.ts';
import { holidaysRP } from './holidays.ts';
export type Punch = { resource_id: string; project_id: string | null; started: string; ended: string | null; pause: number | null };
export type Assignment = { resource_id: string; project_id: string | null; day: string; assignment_type: string; count?: number | null };
export type HoursFact = { day: string; resourceId: string; projectId: string; minutes: number; travel: boolean; open: boolean };
export type AbsenceFact = { day: string; resourceId: string; kind: string; review: boolean };
export type PlanDayEntry = {resource_id:string;day:string;data:unknown};

export function readPlanDayEntry(entry:PlanDayEntry){
  let data=entry.data;
  try{if(typeof data==='string')data=JSON.parse(data);}catch{return null;}
  if(!data||typeof data!=='object')return null;
  const fields=data as {workHours?:unknown;projectId?:unknown};
  if(typeof fields.workHours!=='number'&&typeof fields.workHours!=='string')return null;
  const input=String(fields.workHours).trim().replace(',','.');
  const hours=Number(input);
  if(!input||!Number.isFinite(hours)||hours<0||hours>24)return null;
  return {minutes:Math.round(hours*60),projectId:typeof fields.projectId==='string'?fields.projectId:null};
}

const fmt = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' });
export const berlinDay = (iso: string) => fmt.format(new Date(iso));

// A shift over midnight is counted on its start day; the source has no split either.
export function hoursFacts(punches: Punch[], month: string|null): HoursFact[] {
  const out: HoursFact[] = [];
  for (const stamped of punches) {
    const p = stamped.project_id ? countFromEarliest(stamped) : stamped;
    const day = berlinDay(p.started);
    if (month!==null&&!day.startsWith(month)) continue;
    const open = !p.ended;
    const minutes = open ? 0 : Math.max(0, Math.round((Date.parse(p.ended!) - Date.parse(p.started)) / 60000 - (p.pause || 0)));
    out.push({ day, resourceId: p.resource_id, projectId: p.project_id || '', minutes, travel: !p.project_id, open });
  }
  return out;
}

export const ABSENCE_KINDS: Record<string, string> = { vacation: 'Urlaub', sick: 'Krank', unpaid: 'Unbezahlt' };

// A project booking on the same day as an absence cannot be valued without a half-day rule: it is flagged.
export function absenceFacts(rows: Assignment[], month: string|null): AbsenceFact[] {
  const byKey = new Map<string, Assignment[]>();
  for (const a of rows) if (month===null||a.day.startsWith(month)) (byKey.get(a.resource_id + '|' + a.day) || byKey.set(a.resource_id + '|' + a.day, []).get(a.resource_id + '|' + a.day)!).push(a);
  const out: AbsenceFact[] = [];
  for (const list of byKey.values()) {
    const away = list.find((a) => a.assignment_type in ABSENCE_KINDS);
    if (!away) continue;
    const weekday = new Date(away.day + 'T12:00:00Z').getUTCDay();
    if (weekday % 6 === 0 || holidaysRP(+away.day.slice(0, 4))[away.day]) continue;
    out.push({ day: away.day, resourceId: away.resource_id, kind: away.assignment_type, review: list.some((a) => a.project_id && a.assignment_type === 'project') });
  }
  return out;
}
