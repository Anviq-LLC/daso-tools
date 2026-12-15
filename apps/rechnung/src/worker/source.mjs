import {clientLines,sum,weekOf} from '../calc/model.mjs';
import {readOnly} from '../../../lohn/src/worker/auth.ts';

export const sources=env=>({PLAN:readOnly(env.PLAN),AUFMASS:readOnly(env.AUFMASS)});
const parsed=result=>result.results.map(row=>JSON.parse(row.data));
const ofProject=async(env,kind,projectId)=>parsed(await sources(env).AUFMASS.prepare('SELECT data FROM records WHERE kind=? AND project_id=?').bind(kind,projectId).all());

// Reports marked 0 € Umsatz are internal notes and never reach the Rechnungstool.
export const reportsFor=async(env,projectId)=>(await ofProject(env,'report',projectId)).filter(report=>!report.noRevenue);
export const filesFor=(env,projectId)=>ofProject(env,'file',projectId);

export async function reportsThrough(env,end) {
  return parsed(await sources(env).AUFMASS.prepare("SELECT data FROM records WHERE kind='report'").all())
    .filter(report=>report.state!=='draft' && !report.noRevenue && report.id && report.date && (report.endDate || report.date)<=end)
    .sort((a,b)=>(a.endDate||a.date).localeCompare(b.endDate||b.date)||a.id.localeCompare(b.id));
}

export async function projectsFor(env) {
  const {PLAN,AUFMASS}=sources(env);
  const [records,planning]=await Promise.all([
    AUFMASS.prepare("SELECT data FROM records WHERE kind='project'").all(),
    PLAN.prepare(`SELECT p.id,p.project_number,p.order_number,p.project_email,p.measurement_email,p.invoice_email,r.name AS foreman_name,u.email AS foreman_email
      FROM projects p LEFT JOIN resources r ON r.id=p.foreman_id LEFT JOIN users u ON u.resource_id=p.foreman_id`).all()
  ]);
  const raw=parsed(records);
  return {raw,projects:raw.map(project=>displayProject(project,planning.results))};
}

// Recipients and the foreman come from the Einteilung; the Aufmaß record is only the fallback.
export function displayProject(project,planning) {
  const p=planning.find(item=>item.id===project.planId);
  return {
    id:project.id, planId:project.planId ?? '', name:project.name || 'Projekt',
    number:project.number || p?.project_number || '', customer:project.customer || '',
    orderNumber:project.orderNumber || p?.order_number || '',
    to:p?.measurement_email || project.measurementEmail || p?.project_email || '',
    invoiceTo:p?.invoice_email || '',
    cc:project.cc || '', contact:project.contact || '',
    foremanEmail:p?.foreman_email || '', foremanName:p?.foreman_name || project.foremanName || ''
  };
}

export function displayReport(report) {
  const lines=clientLines(report);
  return {id:report.id,projectId:report.projectId,date:report.date,endDate:report.endDate || report.date,
    week:weekOf(report.endDate || report.date), team:[...new Set([report.team,...(report.crews??[]).map(crew=>crew.team)].filter(Boolean))].join(' · '),
    area:report.area || '', kind:report.kind || 'measurement', parentId:report.parentReportId || '', cents:sum(lines), lineCount:lines.length};
}
