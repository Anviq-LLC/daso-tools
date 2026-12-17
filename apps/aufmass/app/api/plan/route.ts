import {actor,identity} from '@/lib/auth';
import {projectScope} from '@/lib/project-access';
import {readPlan,readPlanDay,readPlanPeople} from '@/lib/plan';
export async function GET(request:Request){try{
 await actor(request);
 const q=new URL(request.url).searchParams,project=q.get('project'),day=q.get('day');
 if(project&&q.get('people')==='1')return Response.json({employees:await readPlanPeople(project)},{headers:{'Cache-Control':'no-store'}});
 if(project&&day)return Response.json(await readPlanDay(project,day),{headers:{'Cache-Control':'no-store'}});
 const plan=await readPlan(),scope=await projectScope(await identity(request));return Response.json(scope?{...plan,projects:plan.projects.filter(p=>scope.plan.has(p.id)),assigned:plan.assigned.filter(a=>scope.plan.has(a.projectId))}:plan,{headers:{'Cache-Control':'no-store'}});
}catch(e){return Response.json({error:e instanceof Error?e.message:'Montageplanung nicht erreichbar.'},{status:400});}}
