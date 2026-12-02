import assert from 'node:assert/strict';
import {linkPlan} from './plan-seed.mjs';

// Linking a manual project to Einteilung, merging duplicates, and the archive -> delete -> "wieder zulassen" path.
export async function checkProjectMerge({call,state,upload,mf,db,plan,headers,setProjectId}){
 const all=async()=>(await(await mf.dispatchFetch('http://test/api/data',{headers})).json()).projects;
 const base=(await state()).projects[0],now=new Date().toISOString();
 const manual=async(id,name,number,extra={})=>{
  const p={...base,id,name,number,teams:[],planId:undefined,archivedAt:undefined,archivedByPlan:undefined,updatedAt:now,...extra};
  await db.batch([db.prepare('INSERT INTO project_revisions (id,version,token) VALUES (?,0,?)').bind(id,crypto.randomUUID()),db.prepare("INSERT INTO records (id,kind,project_id,data,updated_at) VALUES (?,'project',?,?,?)").bind(id,id,JSON.stringify(p),now)]);
  return p;
 };
 const report=async(projectId,note)=>{
  await call('importLV',{projectId,positions:[{number:'1.1',description:'Spiralrohr',unit:'m',price:2383}]});
  const s=await(await mf.dispatchFetch('http://test/api/data?project='+projectId,{headers})).json(),members=s.employeeDirectory.employees.slice(0,1).map(e=>({employeeId:e.id,name:'x',code:e.code,trial:false}));
  return (await call('saveReport',{projectId,report:{date:'2026-10-12',endDate:'2026-10-12',team:'client-code',employeeMembers:members,area:'EG',note,lines:[{id:'new',positionId:s.positions[0].id,quantity:3,price:1,employeePrice:1,remark:'Montage'}]}})).id;
 };
 const reportsOf=async id=>(await(await mf.dispatchFetch('http://test/api/data?project='+id,{headers})).json());

 // 1. Link a manual project that matches an Einteilung project by number (so the sync leaves it alone).
 await manual('manual-link','Messe Düsseldorf','MD-2026');
 const planA=await linkPlan(plan,{name:'Messe Düsseldorf Halle 3',number:'MD-2026',customer:'Messe GmbH',address:'Stockumer Kirchstr.'});
 const rid=await report('manual-link','bleibt erhalten');
 assert(!(await all()).some(p=>p.planId===planA),'the sync does not create a copy next to an unlinked project with the same number');
 await call('linkProject',{projectId:'manual-link',planId:'missing'},400);
 await call('linkProject',{projectId:'manual-link',planId:planA},400,'foreman');
 await call('linkProject',{projectId:'manual-link',planId:planA});
 {const p=(await all()).find(x=>x.id==='manual-link');assert.equal(p.planId,planA);assert.equal(p.name,'Messe Düsseldorf Halle 3','master data comes from Einteilung');assert.equal(p.customer,'Messe GmbH');}
 assert((await reportsOf('manual-link')).reports.some(r=>r.id===rid),'all reports stay after linking');
 assert.equal((await all()).filter(p=>p.planId===planA).length,1,'the sync does not fight the link');
 await manual('manual-other','Anderes Projekt','OTH-1');
 await call('linkProject',{projectId:'manual-other',planId:planA},400);
 await call('linkProject',{projectId:'manual-link',planId:planA},400);
 await call('unlinkProject',{projectId:'manual-link'},400,'foreman');
 await call('unlinkProject',{projectId:'manual-link'});
 await call('unlinkProject',{projectId:'manual-link'},400);
 assert.equal((await all()).filter(p=>p.planId===planA).length,0,'after unlinking, the sync does not create a second project for it');
 assert((await reportsOf('manual-link')).reports.some(r=>r.id===rid),'all reports stay after unlinking');

 // 2. Merge the auto-created copy (plan-<id>) into the manual project; the link moves to the target.
 const planB=await linkPlan(plan,{name:'Dubletten Plan',number:'DUP-1',customer:'Kunde'});
 await all();const dupId='plan-'+planB;assert((await all()).some(p=>p.id===dupId&&p.planId===planB),'the sync created the copy');
 await manual('manual-target','Händisch angelegt','MAN-2');
 const dupReport=await report(dupId,'aus der Kopie');setProjectId(dupId);
 const file=await upload('Anlage.txt','Inhalt','attachment',dupReport,'text/plain');
 const impact=await call('mergeImpact',{projectId:dupId,targetId:'manual-target'});
 assert.equal(impact.impact.reports,1);assert.equal(impact.impact.files,1);assert.equal(impact.planAction,'adopt');
 await call('mergeImpact',{projectId:dupId,targetId:dupId},400);
 await call('mergeProjects',{projectId:dupId,targetId:'manual-target'},400);
 await call('mergeProjects',{projectId:dupId,targetId:'manual-target',confirmNumber:'falsch'},400);
 await call('mergeProjects',{projectId:dupId,targetId:'manual-target',confirmNumber:'DUP-1'},400,'foreman');
 await call('mergeProjects',{projectId:dupId,targetId:'manual-target',confirmNumber:'DUP-1'});
 {
  const list=await all(),target=list.find(p=>p.id==='manual-target'),source=list.find(p=>p.id===dupId);
  assert.equal(target.planId,planB,'the Einteilung link moves to the target');assert.equal(target.name,'Dubletten Plan');
  assert(source.archivedAt&&!source.planId,'the source is archived and no longer linked');assert.equal(list.filter(p=>p.planId===planB).length,1,'one record per planId');
  const t=await reportsOf('manual-target'),s=await reportsOf(dupId);
  assert(t.reports.some(r=>r.id===dupReport)&&t.files.some(f=>f.id===file.id)&&t.positions.length>=1,'reports, files and positions moved');
  assert.equal(s.reports.length+s.files.length+s.positions.length,0,'nothing is left at the source');
  assert.equal(t.files.find(f=>f.id===file.id).projectId,'manual-target','stored project ids follow');
  assert(t.audit.some(a=>a.action==='Projekte zusammengeführt')&&s.audit.some(a=>a.action==='Projekte zusammengeführt'),'both projects get an audit entry');
 }
 await all();assert.equal((await all()).filter(p=>p.planId===planB).length,1,'the sync does not bring the copy back');

 // Two records with the same planId (a race can create them): the source loses the link, the target keeps it.
 await manual('twin','Zwilling','TWIN-1',{planId:planB});
 await report('twin','Zwilling-Aufmaß');
 await call('mergeProjects',{projectId:'twin',targetId:'manual-target',confirmNumber:'DUP-1'});
 assert.equal((await all()).filter(p=>p.planId===planB).length,1);assert((await reportsOf('manual-target')).reports.some(r=>r.note==='Zwilling-Aufmaß'));
 // Different Einteilung links are refused.
 const planC=await linkPlan(plan,{name:'Dritter Plan',number:'THR-1',customer:'K'});await all();
 await call('mergeImpact',{projectId:'plan-'+planC,targetId:'manual-target'},400);

 // 3. Archived projects restore and delete; a deleted Einteilung project can be allowed again.
 await call('archiveProject',{projectId:'plan-'+planC,archived:true});assert((await all()).find(p=>p.id==='plan-'+planC).archivedAt);
 await call('archiveProject',{projectId:'plan-'+planC,archived:false});assert(!(await all()).find(p=>p.id==='plan-'+planC).archivedAt,'restored');
 await call('deleteProject',{projectId:'plan-'+planC},400);
 await call('archiveProject',{projectId:'plan-'+planC,archived:true});
 await call('deleteProject',{projectId:'plan-'+planC});
 assert(!(await all()).some(p=>p.id==='plan-'+planC),'deleted after archiving');await all();assert(!(await all()).some(p=>p.planId===planC),'a deleted Einteilung project stays away');
 const listed=async who=>call('listPlanDeleted',{projectId:''},200,who);
 await call('listPlanDeleted',{projectId:''},400,'foreman');await call('allowPlanProject',{projectId:'',planId:planC},400,'foreman');
 assert(((await listed('test-user')).items).some(i=>i.planId===planC&&i.name==='Dritter Plan'),'the tombstone is listed');
 await call('allowPlanProject',{projectId:'',planId:planC});await call('allowPlanProject',{projectId:'',planId:planC},400);
 assert(!((await listed('test-user')).items).some(i=>i.planId===planC),'the tombstone is gone');
 await all();assert((await all()).some(p=>p.planId===planC),'after "wieder zulassen" the sync creates the project again');
 console.log('PASS: link/unlink manual project, merge with preview and confirmation, same-planId duplicate, archive/restore/delete, plandeleted list and release.');
}
