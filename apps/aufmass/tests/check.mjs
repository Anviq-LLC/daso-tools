import assert from 'node:assert/strict';
import {as,accessBindings} from './access.mjs';
import {readFile,mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {build} from '../node_modules/.pnpm/esbuild@0.28.0/node_modules/esbuild/lib/main.js';
import {Miniflare} from '../node_modules/.pnpm/miniflare@4.20260515.0_@types+node@22.19.19/node_modules/miniflare/dist/src/index.js';
import {checkLinkedExtras} from './linked-extras.mjs';
import {checkApprovedLVDescriptions} from './approved-lv-descriptions.mjs';
import {checkProjectContacts} from './project-contacts.mjs';
import {checkDraftPersistence} from './report-drafts.mjs';
import {checkNoRevenue} from './no-revenue.mjs';
import {checkTimeRevenueDays} from './time-revenue-days.mjs';
import {checkTimeReports} from './time-reports.mjs';
import {checkCompanyAdjustments} from './company-adjustments.mjs';
import {checkSharedEmployees} from './shared-employees.mjs';
import {checkAttachmentStorage} from './attachment-storage.mjs';
import {linkPlan,ensurePlanTables} from './plan-seed.mjs';
import {checkProjectMerge} from './project-merge.mjs';

const require=createRequire(import.meta.url),out='/tmp/aufmass-tests';
await mkdir(out,{recursive:true});
const banner={js:"import { createRequire as testCreateRequire } from 'node:module'; const require = testCreateRequire(import.meta.url);"};
await build({entryPoints:['tests/runtime-worker.ts'],outfile:out+'/worker.mjs',bundle:true,format:'esm',platform:'neutral',mainFields:['module','main'],external:['cloudflare:workers'],define:{'process.env.NODE_ENV':'"production"'}});
await build({entryPoints:['lib/ids.ts','lib/business.ts','lib/employees.ts','lib/import-lv.ts','lib/pdf.ts','lib/speech.ts','lib/plan-crew.ts','lib/manual-positions.ts','lib/employee-directory.ts','lib/time-reports.ts','lib/time-speech.ts','lib/report-drafts.ts','lib/company.ts','lib/line-adjustments.ts','lib/attachment-orientation.ts','lib/project-contacts.ts','lib/approved-lv-descriptions.ts','lib/report-crews.ts','lib/linked-extras.ts','lib/nu-team.ts'],outdir:out+'/modules',bundle:true,format:'esm',platform:'node',banner});
await build({entryPoints:['tests/crew-ui.tsx'],outfile:out+'/crew-ui.js',bundle:true,format:'esm',platform:'node',banner});
const nuTeamLib=await import(out+'/modules/nu-team.js'),business=await import(out+'/modules/business.js'),pdf=await import(out+'/modules/pdf.js'),ui=await import(out+'/crew-ui.js');
const {PDFDocument}=require('pdf-lib');
assert.deepEqual(nuTeamLib.activeTeams([{code:'A',company:'Alt'},{code:'B',company:'Neu',nuTeamId:'b'},{code:'C',company:'Neu',nuTeamId:'c'}],{companies:[{id:'1',name:'Alt',archived:true},{id:'2',name:'Neu'}],workers:[],projectAgreements:[]},['b']).map(t=>t.code),['C']);
assert.deepEqual(nuTeamLib.activeTeams(['live','empty','deleted','none'].map(id=>({code:id,company:'Neu',nuTeamId:id})),{companies:[{id:'2',name:'Neu'}],teams:[{id:'live',companyId:'2',name:'1'},{id:'empty',companyId:'2',name:'2'}],workers:[{companyId:'2',teamId:'live',name:'a'},{companyId:'2',teamId:'empty',name:'b',archived:true}],projectAgreements:[]}).map(t=>t.code),['live','none']);
const nativeFetch=globalThis.fetch;globalThis.fetch=async url=>typeof url==='string'&&url.startsWith('/')?new Response(await readFile('public'+url)):nativeFetch(url);

const script=await readFile(out+'/worker.mjs','utf8');
const mf=new Miniflare({modules:true,script,bindings:{DASO_PLAN_SYNC_SECONDS:'0',DASO_OWNER_EMAIL:'test-user@example.invalid',DASO_PURGE_EMAILS:'alex@example.invalid',...accessBindings,DASO_SETTINGS_KEY:Buffer.alloc(32,7).toString('base64')},d1Databases:['DB','PLAN_DB','NU_DB'],r2Buckets:['BUCKET'],compatibilityDate:'2026-05-15',compatibilityFlags:['nodejs_compat']});
const db=await mf.getD1Database('DB'),plan=await mf.getD1Database('PLAN_DB'),nu=await mf.getD1Database('NU_DB');
const sql=await readFile('drizzle/0000_hard_bill_hollister.sql','utf8');
await plan.prepare("CREATE TABLE users (id text primary key, email text not null, name text not null default '', access_role text not null default 'monteur', resource_id text)").run();
for(const s of sql.split('--> statement-breakpoint'))await db.prepare(s.trim()).run();
const headers={'Content-Type':'application/json',...await as('test-user@example.invalid')};
let projectId='';
async function state(){const r=await mf.dispatchFetch('http://test/api/data?project='+projectId,{headers});assert.equal(r.status,200);return r.json();}
async function call(action,payload={},expected=200,who='test-user'){
 if(action==='seedEmployees'){// the roster normally comes only from Montageplanung
  const employees=(await import(out+'/modules/employees.js')).assignEmployeeCodes(payload.employees.map(e=>({...e,code:''})),[]),at=new Date(Date.now()+1).toISOString();
  const rows=(await db.prepare("SELECT id,data FROM records WHERE kind = 'project'").all()).results;
  await db.batch([...rows.map(r=>db.prepare('UPDATE records SET data = ? WHERE id = ?').bind(JSON.stringify({...JSON.parse(r.data),employees,updatedAt:at}),r.id)),db.prepare("INSERT INTO records (id,kind,project_id,data,updated_at) VALUES ('daso:employee-directory','employee-directory','system',?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data, updated_at=excluded.updated_at").bind(JSON.stringify({employees,token:crypto.randomUUID(),updatedAt:at}),at)]);return{};}
 if(action==='seedTeams'){const id=payload.projectId??projectId,row=await db.prepare("SELECT data FROM records WHERE id = ? AND kind = 'project'").bind(id).first(),next={...JSON.parse(row.data),teams:payload.teams.map(t=>t.members?t:{code:t.code,company:t.company,members:t.employees.filter(Boolean).map(name=>({name,role:'fitter',hourlyRate:t.hourlyRate??null}))}),updatedAt:new Date(Date.now()+1).toISOString()};await db.prepare("UPDATE records SET data = ?, updated_at = ? WHERE id = ?").bind(JSON.stringify(next),next.updatedAt,id).run();return{};}// teams normally come only from Montageplanung and Nachunternehmer
 if(action==='saveProject'&&!(payload.projectId??projectId)&&payload.project&&!payload.project.planId&&expected===200)payload={...payload,project:{...payload.project,planId:await linkPlan(plan,payload.project)}};
 if(['saveProjectEmployees','saveProjectPeople'].includes(action)&&payload.employeeDirectoryToken===undefined)payload={...payload,employeeDirectoryToken:(await state()).employeeDirectory.token};
 const r=await mf.dispatchFetch('http://test/api/data',{method:'POST',headers:{'Content-Type':'application/json',...await as(who+'@example.invalid')},body:JSON.stringify({action,projectId,...payload})});
 const j=await r.json();assert.equal(r.status,expected,JSON.stringify(j));return j;
}
async function upload(name,bytes,kind,reportId='',type='application/pdf'){
 const f=new FormData();f.set('projectId',projectId);f.set('reportId',reportId);f.set('kind',kind);f.set('file',new File([bytes],name,{type}));
 const req=new Request('http://test/api/files',{method:'POST',headers:{...await as('test-user@example.invalid')},body:f});
 const r=await mf.dispatchFetch(req.url,{method:'POST',headers:Object.fromEntries(req.headers),body:await req.arrayBuffer()});
 const j=await r.json();assert.equal(r.status,200,JSON.stringify(j));return j;
}
const remove=async id=>mf.dispatchFetch('http://test/api/files?id='+id,{method:'DELETE',headers});

try{
 assert.equal((await mf.dispatchFetch('http://test/api/data')).status,400,'anonymous');
 for(const [uid,role] of [['foreman','Obermonteur'],['alex','Obermonteur'],['worker','Monteur']])await db.prepare('INSERT INTO records VALUES (?,?,?,?,?)').bind('access:'+uid+'@example.invalid','access','system',JSON.stringify({role,name:'Test'}),new Date().toISOString()).run();
 await plan.prepare('INSERT INTO users (id,email,name,access_role) VALUES (?,?,?,?)').bind('book','book@example.invalid','Buchhaltung','buchhaltung').run();
 await ensurePlanTables(plan);
 await plan.batch([['foreman','res-foreman'],['alex','res-alex'],['outsider','res-outsider']].map(([u,r])=>plan.prepare('INSERT INTO users (id,email,name,access_role,resource_id) VALUES (?,?,?,?,?)').bind(u,u+'@example.invalid',u,'obermonteur',r)));
 assert.equal((await mf.dispatchFetch('http://test/api/data',{headers:await as('worker@example.invalid')})).status,400,'Monteur has no access');
 assert.equal((await mf.dispatchFetch('http://test/api/data',{headers:await as('foreman@example.invalid')})).status,200,'Obermonteur reads');
 assert.equal((await mf.dispatchFetch('http://test/api/data',{headers:await as('book@example.invalid')})).status,200,'Buchhaltung reads');
 assert.equal((await mf.dispatchFetch('http://test/api/company',{method:'POST',headers:{'Content-Type':'application/json',...await as('foreman@example.invalid')},body:'{}'})).status,400,'only a Planer edits the company');

 const create=async project=>(await mf.dispatchFetch('http://test/api/data',{method:'POST',headers,body:JSON.stringify({action:'saveProject',projectId:'',project})})).status;
 assert.equal(await create({name:'Ohne Einteilung',number:'NOPLAN',factor:.9}),400,'a project needs an Einteilung link');
 assert.equal(await create({name:'Unbekannt',number:'NOPLAN',factor:.9,planId:'missing'}),400,'the link must exist in Einteilung');
 projectId=(await call('saveProject',{project:{name:'Prüfprojekt',number:'TEST-2026',customer:'Kunde',areas:['EG','OG'],factor:.9,measurementEmail:'kunde@example.invalid',contact:'Alexander Pankratz',foremanName:'Alexander Pankratz'}})).id;
 assert.equal(await create({name:'Doppelt',number:'TEST-2026',factor:.9,planId:(await state()).projects[0].planId}),400,'an Einteilung project is linked once');
 const roster=[{id:'regular-a',firstName:'Alexander',lastName:'Pankratz',code:'FAKE'},{id:'regular-b',firstName:'Jan',lastName:'Sommer',code:'FAKE'}];
 await call('seedEmployees',{employees:roster});
 {const before=(await state()),extra=[...roster,{id:'hand',firstName:'Von',lastName:'Hand',code:''}];await call('saveProjectPeople',{updatedAt:before.projects[0].updatedAt,employees:extra,teams:[]});assert.equal((await state()).employeeDirectory.employees.length,2,'employees cannot be added by hand');}
 {
  // Firms, workers and rates come from the Nachunternehmer tool once its switch is on.
  const planned=(await state()).projects[0].planId;
  await plan.batch([plan.prepare("INSERT INTO resources (id,name,kind) VALUES ('nu-res','Firma Eins GmbH','contractor')"),plan.prepare("INSERT INTO assignments (resource_id,project_id,day,assignment_type,count) VALUES ('nu-res',?,'2026-11-02','project',1)").bind(planned)]);
  const nuState=on=>({settings:{nuMaster:on},companies:[{id:'co1',name:'Firma Eins GmbH',aliases:[]}],workers:[{companyId:'co1',name:'Max Mustermann',role:'Monteur',rate:35},{companyId:'co1',name:'Olga Ober',role:'Obermonteur',rate:45}],projectAgreements:[{companyId:'co1',allProjects:true,fitterRateCents:9900,foremanRateCents:9900}]});
  await nu.prepare('CREATE TABLE state (id text primary key, data text not null)').run();
  await nu.prepare("INSERT INTO state VALUES ('main',?)").bind(JSON.stringify(nuState(false))).run();
  let team=(await state()).projects[0].teams.find(t=>t.company==='Firma Eins GmbH');
  assert(team&&!team.nuId,'without the switch the team keeps the planning placeholder');await call('seedTeams',{teams:[{...team,code:'T7F',members:[{name:'Max Mustermann',role:'fitter',hourlyRate:null}]}]});
  await nu.batch(['CREATE TABLE nu_settings (key text primary key, value text)','CREATE TABLE nu_firms (id text primary key, name text, aliases text, archived integer)','CREATE TABLE nu_teams (id text primary key, company_id text, name text)','CREATE TABLE nu_workers (id text primary key, company_id text, team_id text, name text, role text, archived integer)','CREATE TABLE nu_agreements (id text primary key, company_id text, project_id text, all_projects integer, fitter_rate_cents integer, foreman_rate_cents integer)'].map(q=>nu.prepare(q)));
  await nu.batch([nu.prepare("INSERT INTO nu_settings VALUES ('nuMaster','1')"),nu.prepare("INSERT INTO nu_firms VALUES ('co1','Firma Eins GmbH','[]',0)"),nu.prepare("INSERT INTO nu_teams VALUES ('t1','co1','Team 1')"),nu.prepare("INSERT INTO nu_teams VALUES ('t2','co1','Team 2')"),nu.prepare("INSERT INTO nu_workers VALUES ('w1','co1','t1','Max Mustermann','Monteur',0)"),nu.prepare("INSERT INTO nu_workers VALUES ('w2','co1','t2','Zweite Kraft','Monteur',0)"),nu.prepare("INSERT INTO nu_agreements VALUES ('a1','co1',NULL,1,3600,4600)")]);
  team=(await state()).projects[0].teams.find(t=>t.company==='Firma Eins GmbH');
  assert.deepEqual(team.members,[{name:'Max Mustermann',role:'fitter',hourlyRate:3500}],'members come from the master tables, rates from the workers; agreements carry no rates');
  {const mine=(await state()).projects[0].teams.filter(t=>t.company==='Firma Eins GmbH');assert.equal(mine.length,2,'one team per Nachunternehmer team');assert.deepEqual(mine.map(t=>t.members.map(m=>m.name)),[['Max Mustermann'],['Zweite Kraft']]);assert.equal(mine[1].code,'Team 2 F','team name plus the firm tag');assert(mine.every(t=>t.nuTeamId),'old placeholder teams are gone');assert.deepEqual(mine.map(t=>t.code),['Team 1 F','Team 2 F'],'an old-style code becomes team name plus firm tag');assert(!(await state()).projects[0].teams.some(t=>t.code==='T7F'));
  {
   // A team of a firm Einteilung did not assign can be added from the Nachunternehmer list only.
   await nu.batch([nu.prepare("INSERT INTO nu_firms VALUES ('co2','Zweitfirma','[]',0)"),nu.prepare("INSERT INTO nu_teams VALUES ('t9','co2','Team 9')"),nu.prepare("INSERT INTO nu_workers VALUES ('w9','co2','t9','Zora Neu','Monteur',0)")]);
   const listRes=await mf.dispatchFetch('http://test/api/nu-teams',{headers}),list=await listRes.json();assert.equal(listRes.status,200,JSON.stringify(list));
   assert(list.firms.some(f=>f.company==='Zweitfirma'&&f.teams[0].id==='t9'),JSON.stringify(list));assert(!JSON.stringify(list).includes('Rate'),'no rates in the picker list');
   await call('addNuTeam',{nuTeamId:'nope'},400);
   await call('addNuTeam',{nuTeamId:'t9'});await call('addNuTeam',{nuTeamId:'t9'});
   const added=(await state()).projects[0].teams.filter(t=>t.nuTeamId==='t9');assert.equal(added.length,1,'adding twice changes nothing');assert.equal(added[0].code,'Team 9 Z');assert.deepEqual(added[0].members.map(m=>m.name),['Zora Neu']);assert.equal(added[0].nuId,'co2');
  {
   // Old teams of a firm the Nachunternehmer tool does not hold are dropped once it leads.
   const cur=(await state()).projects[0],old={id:'old-x',code:'T9',company:'Altfirma',members:[{name:'Niemand',role:'fitter',hourlyRate:null}],planId:cur.planId};
   await call('seedTeams',{teams:[...cur.teams,old]});
   assert(!(await state()).projects[0].teams.some(t=>t.id==='old-x'),'legacy teams without a Nachunternehmer match are removed');
  }
  }assert.deepEqual(mine[0].legacyCodes,['T7F'],'the old code is remembered so saved reports show the new name');}
  await nu.batch(['nu_settings','nu_firms','nu_teams','nu_workers','nu_agreements'].map(t=>nu.prepare('DROP TABLE '+t)));
  await nu.prepare("UPDATE state SET data=? WHERE id='main'").bind(JSON.stringify(nuState(true))).run();
  team=(await state()).projects[0].teams.find(t=>t.company==='Firma Eins GmbH');
  assert.equal(team.nuId,'co1');assert.deepEqual(team.members,[{name:'Max Mustermann',role:'fitter',hourlyRate:3500},{name:'Olga Ober',role:'foreman',hourlyRate:4500}],'workers and rates follow Nachunternehmer');
  const before=(await state()).projects[0];
  await call('saveProjectTeams',{updatedAt:before.updatedAt,teams:[{...team,members:[{name:'Anderer',role:'fitter',hourlyRate:1}]}]});
  assert.deepEqual((await state()).projects[0].teams.find(t=>t.code===team.code).members,team.members,'a Nachunternehmer team cannot be edited here');
  await plan.batch([plan.prepare("DELETE FROM assignments WHERE resource_id='nu-res'"),plan.prepare("DELETE FROM resources WHERE id='nu-res'")]);await nu.prepare("UPDATE state SET data=? WHERE id='main'").bind(JSON.stringify(nuState(false))).run();
 }
 {const cur=(await state()).projects[0];await call('saveProjectTeams',{updatedAt:cur.updatedAt,teams:[...cur.teams,{code:'T9',company:'Von Hand',members:[{name:'X Y',role:'fitter',hourlyRate:1}]}]});assert(!(await state()).projects[0].teams.some(t=>t.code==='T9'),'teams cannot be added by hand');}
 {
  // Without a project agreement a worker's own rate (euros in the Nachunternehmer tool) applies, then the firm's standard rate.
  const dir={companies:[{id:'c',name:'F',rate:40}],teams:[],workers:[{companyId:'c',name:'Eigen',rate:35},{companyId:'c',name:'Standard'},{companyId:'c',name:'Mark',rate:35}],projectAgreements:[]};
  assert.deepEqual(nuTeamLib.nuTeam(dir,'F','p').members.map(m=>m.hourlyRate),[3500,4000,3500]);
  dir.projectAgreements=[{companyId:'c',allProjects:true,fitterRateCents:3000,foremanRateCents:null}];
  assert.deepEqual(nuTeamLib.nuTeam(dir,'F','p').members.map(m=>m.hourlyRate),[3500,4000,3500],'a project agreement never sets a cost rate');
 }
 {
  // The roster follows Einteilung: doubles fold into the linked entry, loose name matches link, unknown people are hidden.
  const {reconcilePlanEmployees}=await import(out+'/modules/employee-directory.js'),e=(id,first,last,extra={})=>({id,firstName:first,lastName:last,code:'',...extra});
  const r=reconcilePlanEmployees([e('u1','Jan','Müller'),e('l1','Jan','Muller',{planId:'p1'}),e('u2','Sommer','Karl'),e('u3','Karl','Alt')],[{id:'p1',name:'Jan Muller'},{id:'p2',name:'Karl Sommer'},{id:'p3',name:'Anna Neu'},{id:'p4',name:'Rafal'}]);
  assert.deepEqual(r.employees.map(x=>x.id).sort(),['l1','u2','u3']);
  const jan=r.employees.find(x=>x.id==='l1');assert(jan.legacyIds.includes('u1'),'the folded double stays resolvable');
  const karl=r.employees.find(x=>x.id==='u2');assert.equal(karl.planId,'p2');assert.equal(karl.firstName,'Karl','written the way Einteilung has it');assert(!karl.inactive);
  assert(r.employees.find(x=>x.id==='u3').inactive,'unknown unlinked people are hidden');
  assert.deepEqual(r.incoming.map(x=>x.firstName),['Anna'],'single-name entries are skipped');
  assert.equal(reconcilePlanEmployees([e('u3','Karl','Alt')],[]).employees[0].inactive,undefined,'an empty planning never hides anyone');
 }
 await call('importLV',{positions:[{number:'1.1',description:'Spiralrohr DN 200 bis 3,5m',unit:'m',price:2383},{number:'1.2',description:'Spiralrohr DN 200 bis 5,5m',unit:'m',price:2860}]});
 let s=await state();const position=s.positions.find(p=>p.number==='1.1');
 const members=[{employeeId:'regular-a',name:'x',code:'FAKE',trial:false},{employeeId:'regular-b',name:'x',code:'FAKE',trial:false}];
 const input={date:'2026-09-28',endDate:'2026-09-28',team:'client-code',employeeMembers:members,area:'EG',note:'Prüfung',lines:[{id:'new',positionId:position.id,quantity:10,price:1,employeePrice:1,remark:'Montage'}]};
 const id=(await call('saveReport',{report:input})).id;s=await state();let report=s.reports.find(r=>r.id===id);
 assert.equal(report.state,'draft');assert.equal(report.lines[0].price,2383,'server owns the price');assert.equal(report.lines[0].employeePrice,2145,'90% employee value');assert.equal(report.author,'Alexander Pankratz');
 const attachment=await upload('Test.txt','Originalanlage','attachment',id,'text/plain');
 await call('finalizeReport',{id});s=await state();report=s.reports.find(r=>r.id===id);assert.equal(report.state,'ready');
 for(const field of ['review','reviewNote','sentAt','deadline','stage'])assert(!(field in report),'no review fields on '+field);

 // a finished Aufmaß is not locked: it can be edited and saved again, even in an old week
 const edited=await call('saveReport',{report:{...report,date:'2026-09-29',endDate:'2026-09-29',lines:report.lines.map(l=>({...l,quantity:12}))}});
 assert.equal(edited.id,id);await call('finalizeReport',{id});
 await call('importLV',{positions:[{number:'1.1',description:'Neue Bezeichnung',unit:'m',price:9999}]});
 s=await state();report=s.reports.find(r=>r.id===id);
 assert.equal(report.state,'ready');assert.equal(report.date,'2026-09-29');assert.equal(report.lines[0].quantity,12);assert.equal(report.lines[0].price,2383,'historical price persists after a LV re-import');
 assert.equal((await remove(attachment.id)).status,200,'attachments of a finished Aufmaß can be removed');

 for(const action of ['reopenReport','markReview','setStage','closeWeek','preparePackage','createPortalLink','addPayment'])await call(action,{id},400);
 await call('saveReport',{report:{...report,lines:report.lines.map(l=>({...l,quantity:5}))}},400,'book');
 await call('deleteReport',{id,updatedAt:report.updatedAt},400);
 await call('deleteReport',{id,updatedAt:report.updatedAt,reason:'falsche Baustelle'});
 assert(!(await state()).reports.some(r=>r.id===id),'deleted report is gone');
 const archiveOf=async who=>(await(await mf.dispatchFetch('http://test/api/archive?project='+projectId,{headers:await as(who+'@example.invalid')})).json()).archive;
 const archived=await archiveOf('foreman');
 assert.equal(archived.length,1,'a deleted Aufmaß lands in the archive');assert.equal(archived[0].reason,'falsche Baustelle');
 const purge=async who=>mf.dispatchFetch('http://test/api/archive',{method:'POST',headers:{'Content-Type':'application/json',...await as(who+'@example.invalid')},body:JSON.stringify({projectId,id:archived[0].id})});
 assert.equal((await purge('foreman')).status,403,'an Obermonteur cannot delete for good');
 assert.equal((await archiveOf('foreman')).length,1,'refused purges keep the archive');
 // deleted by mistake: a finished Aufmaß comes back from the archive (only a Planer may restore it), then goes away again
 const restore=async(who,entry=archived[0].id)=>mf.dispatchFetch('http://test/api/archive',{method:'POST',headers:{'Content-Type':'application/json',...await as(who+'@example.invalid')},body:JSON.stringify({projectId,id:entry,action:'restore'})});
 assert.equal((await restore('foreman')).status,403,'an Obermonteur cannot restore a finished Aufmaß');
 assert.equal((await restore('test-user')).status,200,'a Planer restores it');
 assert.equal((await archiveOf('foreman')).length,0);
 report=(await state()).reports.find(r=>r.id===id);assert.equal(report.state,'ready','a restored finished Aufmaß keeps its state');
 await call('deleteReport',{id,updatedAt:report.updatedAt,reason:'doch falsch'});
 const second=(await archiveOf('foreman'))[0];
 const purgeEntry=async who=>mf.dispatchFetch('http://test/api/archive',{method:'POST',headers:{'Content-Type':'application/json',...await as(who+'@example.invalid')},body:JSON.stringify({projectId,id:second.id})});
 // the archive empties itself after seven days
 const copy=await db.prepare('SELECT data FROM records WHERE id = ?').bind(second.id).first(),old=new Date(Date.now()-8*864e5).toISOString();
 await db.prepare("INSERT INTO records (id,kind,project_id,data,updated_at) VALUES ('deleted:old','deletedreport',?,?,?)").bind(projectId,JSON.stringify({...JSON.parse(copy.data),at:old}),old).run();
 assert.equal((await archiveOf('alex')).length,2);
 await state();assert.deepEqual((await archiveOf('alex')).map(e=>e.id),[second.id],'entries older than seven days are removed');
 assert.equal((await purgeEntry('foreman')).status,403,'an Obermonteur cannot delete for good');
 assert.equal((await purgeEntry('test-user')).status,200,'a Planer can delete for good');
 assert.equal((await archiveOf('alex')).length,0);
 assert.equal((await mf.dispatchFetch('http://test/api/archive',{method:'POST',headers:{'Content-Type':'application/json',...await as('alex@example.invalid')},body:JSON.stringify({projectId,id:second.id})})).status,400,'a purged entry is gone');
 console.log('PASS: roles (Planer, Obermonteur, Buchhaltung read-only), server-owned prices, finished Aufmaße stay editable, removed review/billing/dispatch actions, deletion with reason, archive and permanent deletion only for the purge list.');

 assert.equal(business.weekOf('2027-01-01'),'2026-W53');assert.equal(business.parseDecimal('1.234,56'),1234.56);
 s=await state();const p=s.projects[0],again=(await call('saveReport',{report:{...input,date:'2026-10-05',endDate:'2026-10-05',lines:[{...input.lines[0],positionId:s.positions[0].id}]}})).id;await call('finalizeReport',{id:again});s=await state();
 const bytes=await pdf.makePacket(p,[s.reports.find(r=>r.id===again)],[]),doc=await PDFDocument.load(bytes);
 assert(doc.getPageCount()>=1);assert.equal(doc.getForm().getFields().length,0,'the PDF carries no return form fields');
 console.log('PASS: PDF without review form, business helpers.');

 const worker={Miniflare,script,sql};
 await checkDraftPersistence({call,state,business});
 await checkNoRevenue({call,state});
 await checkCompanyAdjustments({call,state,upload,mf,headers,business,pdf,ui,PDFDocument,setProjectId:x=>{projectId=x;}});
 await checkTimeReports({call,state,upload,mf,headers,business,pdf,ui,PDFDocument,setProjectId:x=>{projectId=x;}});
 await checkTimeRevenueDays({call,state,business,pdf,ui,PDFDocument,setProjectId:x=>{projectId=x;}});
 await checkProjectContacts({call,state,business,ui,setProjectId:x=>{projectId=x;}});
 await checkAttachmentStorage({call,state,mf,headers,pdf,PDFDocument,setProjectId:x=>{projectId=x;}});
 await checkObermonteurScope({mf,plan,projectId,as,db});
 const archiveApi={fetch:async()=>mf.dispatchFetch('http://test/api/archive?project='+projectId,{headers}),post:async(action,id)=>mf.dispatchFetch('http://test/api/archive',{method:'POST',headers,body:JSON.stringify({projectId,id,action})})};
 await checkLinkedExtras({call,state,upload,business,pdf,PDFDocument,ui,setProjectId:x=>{projectId=x;},archive:archiveApi});
 await checkApprovedLVDescriptions({Miniflare,script:worker.script,sql,headers,project:p});
 await checkSharedEmployees({Miniflare,script:worker.script,sql,headers,project:p,ui,assignEmployeeCodes:(await import(out+'/modules/employees.js')).assignEmployeeCodes});
 await checkProjectMerge({call,state,upload,mf,db,plan,headers,setProjectId:x=>{projectId=x;}});
}finally{await mf.dispose();}

// An Obermonteur reaches only projects they lead or are scheduled on in Einteilung.
async function checkObermonteurScope({mf,plan,projectId,as,db}){
 const get=async(who,path)=>mf.dispatchFetch('http://test/api/'+path,{headers:await as(who+'@example.invalid')});
 assert.equal((await get('foreman','data?project='+projectId)).status,200,'scheduled Obermonteur reads the project');
 assert.equal((await get('outsider','data?project='+projectId)).status,400,'Obermonteur outside the project is refused');
 const own=await(await get('foreman','data')).json(),other=await(await get('outsider','data')).json();
 assert.ok(own.projects.length>0&&own.reports.length>0,'scheduled Obermonteur sees projects and reports');
 assert.equal(other.projects.length+other.reports.length+other.files.length+other.positions.length,0,'outside Obermonteur sees none of them');
 assert.equal((await get('outsider','archive?project='+projectId)).status,400,'archive is closed to outsiders');
 const post=await mf.dispatchFetch('http://test/api/data',{method:'POST',headers:{'Content-Type':'application/json',...await as('outsider@example.invalid')},body:JSON.stringify({action:'saveReport',projectId})});
 assert.equal(post.status,400,'writing into a foreign project is refused');
 assert.match((await post.json()).error,/nicht als Obermonteur zugeordnet/);
 assert.equal((await(await get('outsider','plan')).json()).projects.length,0,'the plan list is filtered too');
}
