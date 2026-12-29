import {addressList,clientLines,sum,weekOf} from '../calc/model.mjs';
import {readOnly} from '../../../lohn/src/worker/auth.ts';

export const sources=env=>({PLAN:readOnly(env.PLAN),AUFMASS:readOnly(env.AUFMASS)});
const parsed=result=>result.results.map(row=>JSON.parse(row.data));
const ofProject=async(env,kind,projectId)=>parsed(await sources(env).AUFMASS.prepare('SELECT data FROM records WHERE kind=? AND project_id=?').bind(kind,projectId).all());

// Reports marked 0 € Umsatz are internal notes and never reach the Rechnungstool.
export const reportsFor=async(env,projectId)=>(await ofProject(env,'report',projectId)).filter(report=>!report.noRevenue);
export const positionsFor=async(env,projectId)=>(await ofProject(env,'position',projectId))
  .map(row=>({number:String(row.number??''),description:String(row.description??''),unit:String(row.unit??''),price:row.price}))
  .sort((a,b)=>a.number.localeCompare(b.number,'de',{numeric:true}));
export const filesFor=(env,projectId)=>ofProject(env,'file',projectId);

export async function reportsThrough(env,end) {
  return parsed(await sources(env).AUFMASS.prepare("SELECT data FROM records WHERE kind='report'").all())
    .filter(report=>report.state!=='draft' && !report.noRevenue && report.id && report.date && (report.endDate || report.date)<=end)
    .sort((a,b)=>(a.endDate||a.date).localeCompare(b.endDate||b.date)||a.id.localeCompare(b.id));
}

export async function projectsFor(env) {
  const {PLAN,AUFMASS}=sources(env);
  const [records,planning,pickedRows]=await Promise.all([
    AUFMASS.prepare("SELECT data FROM records WHERE kind='project'").all(),
    PLAN.prepare(`SELECT p.id,p.project_number,p.order_number,p.project_email,p.measurement_email,p.invoice_email,r.name AS foreman_name,u.email AS foreman_email
      FROM projects p LEFT JOIN resources r ON r.id=p.foreman_id LEFT JOIN users u ON u.resource_id=p.foreman_id`).all(),
    PLAN.prepare(`SELECT p.id AS project_id,c.email FROM projects p JOIN json_each(p.measurement_contact_ids) j JOIN contacts c ON c.id=j.value AND c.customer_id=p.customer_id
      WHERE c.email<>'' ORDER BY c.name`).all().catch(()=>({results:[]}))
  ]);
  const raw=parsed(records);
  const rows=planning.results.map(row=>({...row,contact_emails:pickedRows.results.filter(item=>item.project_id===row.id).map(item=>item.email)}));
  return {raw,projects:raw.map(project=>displayProject(project,rows))};
}

// Contacts ticked for Aufmaß in the Einteilung are the recipients; the project mail and the foreman get a copy.
function recipients(project,p) {
  const picked=addressList(p?.contact_emails?.join(';'));
  if (!picked.length) return {to:p?.measurement_email || project.measurementEmail || p?.project_email || '', cc:project.cc || ''};
  const seen=new Set(picked.map(mail=>mail.toLowerCase()));
  const cc=addressList([project.cc,p?.project_email,p?.foreman_email].filter(Boolean).join(';')).filter(mail=>!seen.has(mail.toLowerCase()) && seen.add(mail.toLowerCase()));
  return {to:picked.join(', '), cc:cc.join(', ')};
}

// Recipients and the foreman come from the Einteilung; the Aufmaß record is only the fallback.
export function displayProject(project,planning) {
  const p=planning.find(item=>item.id===project.planId);
  return {
    id:project.id, planId:project.planId ?? '', name:project.name || 'Projekt',
    number:project.number || p?.project_number || '', customer:project.customer || '',
    orderNumber:project.orderNumber || p?.order_number || '',
    ...recipients(project,p),
    invoiceTo:p?.invoice_email || '',
    contact:project.contact || '',
    foremanEmail:p?.foreman_email || '', foremanName:p?.foreman_name || project.foremanName || ''
  };
}

// Time sheets that look like the same day entered twice: same day and nearly the same hours, with the same team, the same people or the same work text.
export function similarSheets(rows) {
  const clock=text=>/^([01]\d|2[0-3]):[0-5]\d$/.test(text)?Number(text.slice(0,2))*60+Number(text.slice(3)):null;
  const days=report=>{
    const map=new Map();
    for(const entry of report.timeSheet?.entries??[]) {
      const start=clock(entry.start), end=clock(entry.end);
      if(start===null||end===null||end<=start) continue;
      const day=map.get(entry.date)??{minutes:0,names:new Set(),tasks:new Set()};
      day.minutes+=end-start-(Number(entry.pauseMinutes)||0);day.names.add(String(entry.name).toLowerCase());day.tasks.add(String(entry.task||'').trim().toLowerCase());
      map.set(entry.date,day);
    }
    return map;
  };
  const sheets=rows.filter(row=>row.timeSheet?.entries?.length&&!row.parentReportId).map(row=>({row,days:days(row)}));
  const result=new Map();
  for(let i=0;i<sheets.length;i++) for(let j=i+1;j<sheets.length;j++) {
    const a=sheets[i], b=sheets[j];
    if(a.row.projectId!==b.row.projectId) continue;
    for(const [date,x] of a.days) {
      const y=b.days.get(date);
      if(!y||Math.abs(x.minutes-y.minutes)>Math.max(x.minutes,y.minutes)*.1) continue;
      const same=a.row.team&&a.row.team===b.row.team||[...x.names].every(name=>y.names.has(name))&&x.names.size===y.names.size||[...x.tasks].some(task=>task&&y.tasks.has(task));
      if(!same) continue;
      for(const [one,other] of [[a,b],[b,a]]) result.set(one.row.id,[...(result.get(one.row.id)??[]),{id:other.row.id,date,team:other.row.team||''}]);
    }
  }
  return result;
}
export function displayReport(report) {
  const lines=clientLines(report);
  return {id:report.id,projectId:report.projectId,date:report.date,endDate:report.endDate || report.date,
    week:weekOf(report.endDate || report.date), team:[...new Set([report.team,...(report.crews??[]).map(crew=>crew.team)].filter(Boolean))].join(' · '),
    area:report.area || '', kind:report.kind || 'measurement', parentId:report.parentReportId || '', cents:sum(lines), lineCount:lines.length};
}
