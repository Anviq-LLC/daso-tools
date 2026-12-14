// Turns Aufmass records into revenue facts per service day. Revenue is counted once per report slice;
// the 90 percent employee value is only a second view of the same customer revenue, never added on top.
import { crewReports, employeeShares, normalizeFinancialData, reportCost, reportTotals } from '../../../aufmass/lib/business.ts';
import { isTimeReport, reportDays, timePricingComplete, timeWorkers, workMinutes } from '../../../aufmass/lib/time-reports.ts';
import type { Data, Line, Project, Report } from '../../../aufmass/lib/types.ts';
import { nuFirmName, type NuFirm } from '../../../montageplanung/lib/nu-firms.ts';
import { allocate, employeeDayRevenue, isBinding, serviceDays, type ApprovalMode } from './rules.ts';

export type SourceRecord = { id: string; kind: string; data: string };
export type EmpFact = {
  day: string; resourceId: string; name: string; code: string; projectId: string; label: string; reportId: string;
  customer: number; employee: number; binding: boolean; estimated: boolean;
};
export type SubFact = {
  day: string; projectId: string; label: string; firm: string; team: string; reportId: string; customer: number;
  cost: number | null; heads: number | null; minutes: number | null; binding: boolean; estimated: boolean;
  basis?: 'performance' | 'hourly';
  value?: number;
};
// unknownFirms are report firm names no directory knows; they are judged again at read time, so they are not stored as warnings.
export type Extract = { emp: EmpFact[]; sub: SubFact[]; warnings: string[]; unknownFirms: string[] };
export const UNLINKED_NOTE = ' ist im Aufmaßtool nicht mit der Montageplanung verknüpft.';

export function parseRecords(rows: SourceRecord[]): Data {
  const data = { projects: [], positions: [], reports: [], files: [], audit: [] } as unknown as Data;
  for (const r of rows) {
    try {
      if (r.kind === 'project') data.projects.push(JSON.parse(r.data));
      else if (r.kind === 'report') data.reports.push(JSON.parse(r.data));
    } catch { /* a broken record is skipped */ }
  }
  return normalizeFinancialData(data);
}

// Lines with their own service date become single-day reports, the rest keeps the report range.
function dayReports(r: Report): Report[] {
  if (isTimeReport(r)) return reportDays(r);
  if (!r.lines.some((l) => l.serviceDate)) return [r];
  const groups = new Map<string, Line[]>();
  for (const l of r.lines) {
    const d = (l.serviceDate || '').slice(0, 10);
    (groups.get(d) || groups.set(d, []).get(d)!).push(l);
  }
  return [...groups].map(([d, lines]) => (d ? { ...r, date: d, endDate: d, lines } : { ...r, lines }));
}

const norm = (s: string) => s.trim().normalize('NFKC').toLowerCase().replace(/\s+/g, ' ');

function distance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

// Canonical firm name: manual alias first, then the planning tool's contractor list, then the firm names and
// aliases of the Nachunternehmer tool (exact), finally one unambiguous near match in the contractor list.
export function resolveFirm(raw: string, contractors: string[] = [], aliases: Record<string, string> = {}, nuFirms: NuFirm[] = []): string | null {
  const key = norm(raw);
  if (aliases[key]) return aliases[key];
  const exact = contractors.find((c) => norm(c) === key);
  if (exact) return exact;
  const nu = nuFirmName(nuFirms, raw);
  if (nu) return contractors.find((c) => norm(c) === norm(nu)) ?? nu;
  const near = contractors.filter((c) => distance(key, norm(c)) <= (key.length >= 10 ? 3 : 1));
  return near.length === 1 ? near[0] : null;
}

// Contractor hours of one crew on one day, from the time sheet or the entered crew hours.
function crewHours(slice: Report, dayCount: number) {
  const sheet = isTimeReport(slice) ? slice.timeSheet : undefined;
  const contractorIds = new Set(sheet ? timeWorkers(slice).map((worker) => worker.id) : []);
  const timeEntries = (day: string) => sheet?.entries.filter((entry) => entry.date === day && contractorIds.has(entry.workerId)) ?? [];
  const hoursOn = (d: string) => sheet
    ? timeEntries(d).reduce((sum, entry) => sum + (workMinutes(entry) ?? 0), 0) / 60
    : slice.teamWork!.workers.reduce((s, w) => s + (dayCount > 1 ? (w.dailyHours?.[d] ?? 0) : (w.hours ?? w.dailyHours?.[d] ?? 0)), 0);
  return { hoursOn, timeEntries };
}

export function extract(
  data: Data, month: string | null, opts: { mode?: ApprovalMode; aliases?: Record<string, string>; contractors?: string[]; nuFirms?: NuFirm[] } = {},
): Extract {
  const out: Extract = { emp: [], sub: [], warnings: [], unknownFirms: [] };
  const mode = opts.mode ?? 'saved';
  const projects = new Map<string, Project>(data.projects.map((p) => [p.id, p]));
  const planOf = new Map<string, string>();
  for (const p of data.projects) for (const e of p.employees || []) {
    if (!e.planId) continue;
    planOf.set(e.id, e.planId);
    for (const old of e.legacyIds || []) planOf.set(old, e.planId);
  }
  const unknownFirms = new Set<string>();
  const firmName = (raw: string) => {
    const hit = resolveFirm(raw, opts.contractors, opts.aliases, opts.nuFirms);
    if (hit) return hit;
    if (opts.contractors) unknownFirms.add(raw.trim());
    return raw.trim();
  };
  const unlinked = new Set<string>();
  const reportsById = new Map(data.reports.map((r) => [r.id, r]));
  function workedOnParent(report: Report, team: string, firm: string, day: string) {
    const parent = report.parentReportId ? reportsById.get(report.parentReportId) : undefined;
    if (!parent) return false;
    const days = serviceDays((parent.date || '').slice(0, 10), (parent.endDate || parent.date || '').slice(0, 10));
    if (!isTimeReport(parent) && !days.includes(day)) return false;
    return crewReports(parent, 0.9).some((slice) => slice.teamWork?.code === team && firmName(slice.teamWork.company) === firm && crewHours(slice, days.length).hoursOn(day) > 0);
  }

  for (const report of data.reports) {
    const proj = projects.get(report.projectId);
    if (!proj) continue;
    const factor = proj.factor ?? 0.9;
    const label = `${proj.number} ${proj.name}`.trim();
    const projectId = proj.planId || proj.id;
    const binding = isBinding({ state: report.state, review: (report as never as { review?: string }).review, stage: (report as never as { stage?: string }).stage }, mode);

    for (const dr of dayReports(report)) {
      const days = isTimeReport(report) ? [(dr.date || '').slice(0, 10)] : serviceDays((dr.date || '').slice(0, 10), (dr.endDate || dr.date || '').slice(0, 10));
      if (month!==null&&!days.some(d=>d.startsWith(month))) continue;
      const estimated = days.length > 1;

      for (const slice of crewReports(dr, factor)) {
        const totals = reportTotals([slice], factor);
        const work = slice.teamWork;
        if (work) {
          const rate = work.hourlyRate ?? 0;
          const sheet=isTimeReport(slice)?slice.timeSheet:undefined;
          const { hoursOn, timeEntries } = crewHours(slice, days.length);
          const weights = days.length > 1 ? days.map((d) => hoursOn(d) * rate) : [1];
          const cost = reportCost(slice);
          const customer = allocate(totals.customer, weights);
          const costs = cost === null ? null : allocate(cost, weights);
          const values = allocate(totals.employee, weights);
          days.forEach((d, i) => {
            if (month!==null&&!d.startsWith(month)) return;
            const heads = sheet
              ? new Set(timeEntries(d).filter(entry=>(workMinutes(entry)??0)>0).map(entry=>entry.workerId)).size
              : work.workers.filter((w) => (days.length > 1 ? (w.dailyHours?.[d] ?? 0) : (w.hours ?? 1)) > 0).length;
            out.sub.push({
              day: d, projectId, label, firm: firmName(work.company), team: work.code, reportId: report.id,
              customer: customer[i], value: values[i], cost: costs ? costs[i] : null, heads: heads || null,
              // hours of a linked Mehraufwand are already in the Aufmaß it belongs to
              minutes: workedOnParent(report, work.code, firmName(work.company), d) ? 0 : Math.round(hoursOn(d) * 60) || null, binding, estimated,
              basis:report.kind==='timesheet'&&!report.parentReportId?'hourly':'performance',
            });
          });
          continue;
        }
        const members = slice.employeeMembers || [];
        if (!members.length) { out.warnings.push(`${label} ${days[0]}: Aufmaß ohne Mitarbeiter, kein Umsatz zugeordnet.`); continue; }
        if (!timePricingComplete(slice)) { out.warnings.push(`${label} ${days[0]}: Preise unvollständig.`); continue; }
        const shares = employeeShares(slice, factor);
        const customer = allocate(totals.customer, shares.map((s) => s.employee));
        shares.forEach((s, i) => {
          const rid = planOf.get(s.employeeId);
          if (!rid) unlinked.add(s.name);
          const emp = employeeDayRevenue(s.employee, days.length), cus = employeeDayRevenue(customer[i], days.length);
          days.forEach((d, k) => {
            if (month!==null&&!d.startsWith(month)) return;
            out.emp.push({
              day: d, resourceId: rid || `aufmass:${s.employeeId}`, name: s.name, code: s.code, projectId, label, reportId: report.id,
              customer: cus[k], employee: emp[k], binding, estimated,
            });
          });
        });
      }
    }
  }
  out.unknownFirms = [...unknownFirms];
  for (const n of unlinked) out.warnings.push(`${n}${UNLINKED_NOTE}`);
  return out;
}
