import {env} from 'cloudflare:workers';
import {db} from '@/db/raw';
import type {Identity} from '@/lib/auth';
import type {Data} from '@/lib/types';

const DENIED='Dieses Projekt ist dir in der Einteilung nicht als Obermonteur zugeordnet.';
export type Scope={plan:Set<string>;projects:Set<string>};

// An Obermonteur reaches the projects they lead or are scheduled on in Montageplanung. Everyone else keeps their role's full view.
export async function projectScope(user:Identity):Promise<Scope|null>{
 if(user.role!=='Obermonteur')return null;
 const plan=(env as unknown as {PLAN_DB?:D1Database}).PLAN_DB;if(!plan)return null;
 const me=await plan.prepare('SELECT resource_id FROM users WHERE email = ?').bind(user.email).first<{resource_id:string|null}>();
 const rid=me?.resource_id;if(!rid)return{plan:new Set(),projects:new Set()};
 const rows=await plan.prepare("SELECT id FROM projects WHERE foreman_id = ? UNION SELECT project_id FROM assignments WHERE resource_id = ? AND project_id IS NOT NULL").bind(rid,rid).all<{id:string}>();
 const ids=rows.results.map(r=>r.id);if(!ids.length)return{plan:new Set(),projects:new Set()};
 const linked=await db().prepare(`SELECT id FROM records WHERE kind = 'project' AND json_extract(data,'$.planId') IN (${ids.map(()=>'?').join(',')})`).bind(...ids).all<{id:string}>();
 return{plan:new Set(ids),projects:new Set(linked.results.map(r=>r.id))};
}
export async function requireProject(user:Identity,projectId:string){const scope=await projectScope(user);if(scope&&!scope.projects.has(projectId))throw Error(DENIED);}
export function scopeData(data:Data,scope:Scope|null):Data{
 if(!scope)return data;const ok=(id:string)=>scope.projects.has(id);
 return{...data,projects:data.projects.filter(p=>ok(p.id)),positions:data.positions.filter(p=>ok(p.projectId)),reports:data.reports.filter(r=>ok(r.projectId)),files:data.files.filter(f=>ok(f.projectId))};
}
type Body={projectId?:string;project?:{id?:string;planId?:string};report?:{id?:string;projectId?:string};id?:string;fileId?:string;closureId?:string;reportIds?:string[]};
// Every project a request touches, named directly or through the reports and files it refers to, must be in scope.
export async function guardProjects(user:Identity,b:Body){
 const scope=await projectScope(user);if(!scope)return;
 const direct=[b.projectId,b.project?.id,b.report?.projectId].filter((x):x is string=>!!x);
 const refs=[b.id,b.fileId,b.closureId,b.report?.id,...(Array.isArray(b.reportIds)?b.reportIds:[])].filter((x):x is string=>typeof x==='string'&&!!x).slice(0,200);
 const found=refs.length?(await db().prepare(`SELECT DISTINCT project_id FROM records WHERE id IN (${refs.map(()=>'?').join(',')}) AND project_id IS NOT NULL`).bind(...refs).all<{project_id:string}>()).results.map(r=>r.project_id):[];
 if([...direct,...found].some(id=>!scope.projects.has(id)))throw Error(DENIED);
 if(!b.projectId&&b.project?.planId&&!scope.plan.has(b.project.planId))throw Error(DENIED);
}
