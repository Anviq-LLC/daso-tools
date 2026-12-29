import {identity,canPurge} from '@/lib/auth';
import {requireProject} from '@/lib/project-access';
import {db,bucket,commit} from '@/db/raw';
import type {Report,StoredFile} from '@/lib/types';

type Archived={report:Report;files:StoredFile[];reason:string;user:string;at:string;withParent?:string};
type Row={id:string;data:string};
const fail=(e:unknown,status=400)=>Response.json({error:e instanceof Error?e.message:'Aktion fehlgeschlagen.'},{status});
const entries=async(project:string)=>((await db().prepare("SELECT id,data FROM records WHERE project_id = ? AND kind = 'deletedreport'").bind(project).all<Row>()).results).map(r=>({id:r.id,value:JSON.parse(r.data) as Archived}));

// Deleted Aufmaße stay here with their reason. They can be restored, or removed for good by a Planer or a person on the purge list.
export async function GET(request:Request){
 try{
  const viewer=await identity(request);
  const project=new URL(request.url).searchParams.get('project')||'';
  if(!project)throw Error('Bitte ein Projekt auswählen.');
  await requireProject(viewer,project);
  const archive=(await entries(project)).map(({id,value:v})=>({id,date:v.report.date,endDate:v.report.endDate,team:v.report.team,kind:v.report.kind||'measurement',area:v.report.area||'',state:v.report.state,reason:v.reason,user:v.user,at:v.at,files:v.files.length,withParent:v.withParent||''})).sort((a,b)=>b.at.localeCompare(a.at));
  return Response.json({archive},{headers:{'Cache-Control':'no-store'}});
 }catch(e){return fail(e);}
}

export async function POST(request:Request){
 try{
  const user=await identity(request);
  const b=await request.json() as {projectId?:string;id?:string;action?:string};
  if(!b.projectId||!b.id?.startsWith('deleted:'))throw Error('Eintrag nicht gefunden.');
  await requireProject(user,b.projectId);
  const all=await entries(b.projectId),entry=all.find(e=>e.id===b.id);
  if(!entry)throw Error('Eintrag nicht gefunden.');
  const v=entry.value,family=all.filter(e=>e.id===entry.id||e.value.withParent===v.report.id);
  const now=new Date().toISOString(),label=`${v.report.date} · ${v.report.team}`;
  if(b.action==='restore'){
   if(user.role==='Buchhaltung')return fail(Error('Buchhaltung darf nur lesen.'),403);
   if(v.report.state==='ready'&&user.role!=='Planer')return fail(Error('Abgeschlossene Aufmaße darf nur ein Planer wiederherstellen.'),403);
   if(v.withParent&&!await db().prepare("SELECT 1 AS n FROM records WHERE id = ? AND kind = 'report' AND project_id = ?").bind(v.withParent,b.projectId).first())throw Error('Bitte zuerst das zugehörige Aufmaß wiederherstellen.');
   const restored=v.withParent?[entry]:family;
   for(const e of restored)if(await db().prepare("SELECT 1 AS n FROM records WHERE id = ? AND kind = 'report'").bind(e.value.report.id).first())throw Error('Dieses Aufmaß ist bereits vorhanden.');
   // Restored drafts get a fresh timestamp, otherwise the 24-hour clean-up would archive them again at once.
   const puts=restored.flatMap(e=>[{kind:'report',value:{...e.value.report,projectId:b.projectId,updatedAt:now}},...e.value.files.map(f=>({kind:'file',value:{...f,projectId:b.projectId}}))]);
   await commit(b.projectId,'restoreReport',user.email||user.name,puts,restored.map(e=>e.id),`${label} · wiederhergestellt`);
   return Response.json({ok:true,restored:restored.length});
  }
  if(!canPurge(user))return fail(Error('Endgültig löschen dürfen nur Planer und freigeschaltete Personen.'),403);
  // The Mehraufwand reports that were deleted with a Aufmaß are removed with it.
  const keys=family.flatMap(e=>e.value.files.flatMap(f=>[f.key,f.original?.key])).filter((k):k is string=>!!k);
  await db().batch([
   db().prepare(`DELETE FROM records WHERE project_id = ? AND kind = 'deletedreport' AND id IN (${family.map(()=>'?').join(',')})`).bind(b.projectId,...family.map(e=>e.id)),
   db().prepare('INSERT INTO audit (id,project_id,action,user,detail,at) VALUES (?,?,?,?,?,?)').bind(crypto.randomUUID(),b.projectId,'purgeReport',user.email||user.name,`${label} · endgültig gelöscht (Grund: ${v.reason})${family.length>1?` · mit ${family.length-1} verknüpftem Bericht`:''}`,now),
  ]);
  await Promise.all(keys.map(k=>bucket().delete(k).catch(()=>{})));
  return Response.json({ok:true});
 }catch(e){return fail(e);}
}
