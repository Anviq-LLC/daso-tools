import {env} from 'cloudflare:workers';
import type {NuDirectory} from './nu-team';
type Row=Record<string,string|null>;
export type PlanDay={employees:string[];contractors:{name:string;count:number}[]};
export type PlanProject={id:string;name:string;address:string;email:string;measurementEmail:string;invoiceEmail:string;orderNumber:string;number:string;customer:string;foreman:string;contacts:{name:string;role:string;email:string;phone:string}[]};
// Read-only view of the Montageplanung database. Nothing here writes to it.
export async function readPlan(){
 const plan=(env as unknown as {PLAN_DB?:D1Database}).PLAN_DB;
 if(!plan)return{projects:[] as PlanProject[],employees:[] as {id:string;name:string;role:string}[],contractors:[] as {id:string;name:string}[],assigned:[] as {projectId:string;contractorId:string;name:string;max:number}[]};
 const [projects,contacts,resources,assigned]=await plan.batch<Row>([
  plan.prepare('SELECT p.id,p.name,p.address,p.project_email AS email,p.measurement_email AS measurementEmail,p.invoice_email AS invoiceEmail,p.order_number AS orderNumber,p.project_number AS number,p.customer_id AS customerId,c.name AS customer,r.name AS foreman FROM projects p LEFT JOIN customers c ON c.id = p.customer_id LEFT JOIN resources r ON r.id = p.foreman_id WHERE p.archived_at IS NULL ORDER BY p.sort_order, p.name'),
  plan.prepare('SELECT customer_id AS customerId,name,role,email,phone,mobile FROM contacts ORDER BY name'),
  plan.prepare('SELECT id,name,kind,role FROM resources WHERE archived_at IS NULL ORDER BY sort_order, name'),
  plan.prepare("SELECT a.project_id AS projectId,r.id AS contractorId,r.name AS name,MAX(a.count) AS max FROM assignments a JOIN resources r ON r.id = a.resource_id WHERE r.kind = 'contractor' AND r.archived_at IS NULL AND a.assignment_type = 'project' AND a.project_id IS NOT NULL GROUP BY a.project_id,r.id"),
 ]);
 return{
  assigned:assigned.results.map(a=>({projectId:String(a.projectId||''),contractorId:String(a.contractorId||''),name:String(a.name||''),max:Number(a.max)||1})),
  employees:resources.results.filter(r=>r.kind==='employee').map(r=>({id:r.id||'',name:r.name||'',role:r.role||''})),
  contractors:resources.results.filter(r=>r.kind==='contractor').map(r=>({id:r.id||'',name:r.name||''})),
  projects:projects.results.map(p=>({id:p.id||'',name:p.name||'',address:p.address||'',email:p.email||'',measurementEmail:p.measurementEmail||'',invoiceEmail:p.invoiceEmail||'',orderNumber:p.orderNumber||'',number:p.number||'',customer:p.customer||'',foreman:p.foreman||'',contacts:contacts.results.filter(c=>c.customerId===p.customerId).map(c=>({name:c.name||'',role:c.role||'',email:c.email||'',phone:c.phone||c.mobile||''}))})) as PlanProject[],
 };
}

// Who Montageplanung has assigned to a project on one day.
export async function readPlanDay(projectId:string,day:string):Promise<PlanDay>{
 const plan=(env as unknown as {PLAN_DB?:D1Database}).PLAN_DB;if(!plan||!/^\d{4}-\d{2}-\d{2}$/.test(day))return{employees:[],contractors:[]};
 const rows=await plan.prepare("SELECT r.name AS name,r.kind AS kind,a.count AS count FROM assignments a JOIN resources r ON r.id = a.resource_id WHERE a.project_id = ? AND a.day = ? AND a.assignment_type = 'project' AND r.archived_at IS NULL ORDER BY r.name").bind(projectId,day).all<Row>();
 return{employees:rows.results.filter(r=>r.kind==='employee').map(r=>r.name||''),contractors:rows.results.filter(r=>r.kind==='contractor').map(r=>({name:r.name||'',count:Math.max(1,Number(r.count)||1)}))};
}

// Employees Montageplanung has assigned to a project on any day.
export async function readPlanPeople(projectId:string):Promise<string[]>{
 const plan=(env as unknown as {PLAN_DB?:D1Database}).PLAN_DB;if(!plan)return[];
 const rows=await plan.prepare("SELECT DISTINCT r.name AS name FROM assignments a JOIN resources r ON r.id = a.resource_id WHERE a.project_id = ? AND r.kind = 'employee' AND r.archived_at IS NULL AND a.assignment_type = 'project' ORDER BY r.name").bind(projectId).all<Row>();
 return rows.results.map(r=>r.name||'');
}

// Read-only view of the Nachunternehmer tool. It counts only once its switch is on; any failure means "not available".
export async function readNuDirectory():Promise<NuDirectory|null>{
 try{
  const nu=(env as unknown as {NU_DB?:D1Database}).NU_DB;if(!nu)return null;
  try{
   const flag=await nu.prepare("SELECT value FROM nu_settings WHERE key = 'nuMaster'").first<{value:string}>();
   if(flag){
    if(flag.value!=='1')return null;
    const [c,w,tm,a]=await Promise.all([nu.prepare('SELECT id, name, aliases, archived FROM nu_firms').all<{id:string;name:string;aliases:string;archived:number}>(),nu.prepare('SELECT company_id, team_id, name, role, archived FROM nu_workers').all<{company_id:string;team_id:string|null;name:string;role:string;archived:number}>(),nu.prepare('SELECT id, company_id, name FROM nu_teams').all<{id:string;company_id:string;name:string}>(),nu.prepare('SELECT company_id, project_id, all_projects, fitter_rate_cents, foreman_rate_cents FROM nu_agreements').all<{company_id:string;project_id:string|null;all_projects:number;fitter_rate_cents:number|null;foreman_rate_cents:number|null}>()]);
    // Worker and firm rates only live in the saved state, not in the master tables.
    const rates=await nu.prepare("SELECT json_extract(w.value,'$.companyId') AS company_id, json_extract(w.value,'$.name') AS name, json_extract(w.value,'$.rate') AS rate FROM state s, json_each(s.data,'$.workers') w WHERE s.id = 'main'").all<{company_id:string|null;name:string|null;rate:number|null}>().catch(()=>({results:[]})),firmRates=await nu.prepare("SELECT json_extract(c.value,'$.id') AS id, json_extract(c.value,'$.rate') AS rate FROM state s, json_each(s.data,'$.companies') c WHERE s.id = 'main'").all<{id:string|null;rate:number|null}>().catch(()=>({results:[]}));
    const workerRate=new Map(rates.results.map(r=>[(r.company_id||'')+'|'+(r.name||'').trim(),r.rate])),firmRate=new Map(firmRates.results.map(r=>[r.id||'',r.rate]));
    return{companies:c.results.map(r=>({id:r.id,name:r.name,aliases:JSON.parse(r.aliases||'[]'),archived:!!r.archived,rate:firmRate.get(r.id)??null})),teams:tm.results.map(r=>({id:r.id,companyId:r.company_id,name:r.name})),workers:w.results.map(r=>({companyId:r.company_id,teamId:r.team_id,name:r.name,role:r.role,archived:!!r.archived,rate:workerRate.get(r.company_id+'|'+r.name.trim())??null})),projectAgreements:a.results.map(r=>({companyId:r.company_id,projectId:r.project_id,allProjects:!!r.all_projects,fitterRateCents:r.fitter_rate_cents,foremanRateCents:r.foreman_rate_cents}))};
   }
  }catch{/* tables not created yet: read the saved state instead */}
  const row=await nu.prepare("SELECT data FROM state WHERE id = 'main'").first<{data:string}>();if(!row)return null;
  const s=JSON.parse(row.data) as {settings?:{nuMaster?:boolean};companies?:NuDirectory['companies'];teams?:NuDirectory['teams'];workers?:NuDirectory['workers'];projectAgreements?:NuDirectory['projectAgreements']};
  return s.settings?.nuMaster?{companies:s.companies||[],teams:s.teams||[],workers:s.workers||[],projectAgreements:s.projectAgreements||[]}:null;
 }catch{return null;}
}
