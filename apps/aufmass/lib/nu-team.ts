import type {TeamMember} from './types';
export type NuDirectory={companies:{id:string;name:string;aliases?:string[];archived?:boolean;rate?:number|null}[];teams?:{id:string;companyId:string;name:string}[];workers:{companyId:string;teamId?:string|null;name:string;role?:string;archived?:boolean;rate?:number|null}[];projectAgreements:{companyId:string;projectId?:string|null;allProjects?:boolean;fitterRateCents?:number|null;foremanRateCents?:number|null}[]};
const key=(v:string)=>v.trim().normalize('NFKC').toLowerCase().replace(/\s+/g,' ');
// A firm's people and rates as the Nachunternehmer tool holds them. A project agreement wins over the all-projects rate; without one the worker's own rate, then the firm's standard rate (both stored in euros there) apply.
const cents=(euro?:number|null)=>typeof euro==='number'&&Number.isFinite(euro)&&euro>0?Math.round(euro*100):null;
// The firm's teams as the Nachunternehmer tool holds them; workers without a team form one team of their own.
export function nuTeams(dir:NuDirectory,firm:string,planProjectId:string):{companyId:string;name:string;teams:{id:string;name:string;members:TeamMember[]}[]}|null{
 const nu=nuTeam(dir,firm,planProjectId);if(!nu)return null;
 const own=(dir.teams||[]).filter(t=>t.companyId===nu.companyId),ids=new Set(own.map(t=>t.id)),workers=dir.workers.filter(w=>w.companyId===nu.companyId&&!w.archived&&w.name.trim());
 const byName=new Map(nu.members.map(m=>[m.name,m])),groups=own.map(t=>({id:t.id,name:t.name.trim()||'Team',members:workers.filter(w=>w.teamId===t.id).map(w=>byName.get(w.name.trim())).filter((m):m is TeamMember=>!!m)}));
 const loose=workers.filter(w=>!w.teamId||!ids.has(w.teamId)).map(w=>byName.get(w.name.trim())).filter((m):m is TeamMember=>!!m);
 if(loose.length)groups.push({id:'none',name:own.length?'Ohne Team':'Team 1',members:loose});
 return{companyId:nu.companyId,name:nu.name,teams:groups.filter(g=>g.members.length)};
}
export function nuTeam(dir:NuDirectory,firm:string,planProjectId:string):{companyId:string;name:string;members:TeamMember[]}|null{
 const company=dir.companies.find(c=>!c.archived&&[c.name,...(c.aliases||[])].some(n=>key(n)===key(firm)));if(!company)return null;
 const own=dir.projectAgreements.filter(a=>a.companyId===company.id),agreement=own.find(a=>!a.allProjects&&a.projectId===planProjectId)??own.find(a=>a.allProjects);
 const members=dir.workers.filter(w=>w.companyId===company.id&&!w.archived&&w.name.trim()).map(w=>{const role=/ober|foreman/i.test(w.role||'')?'foreman' as const:'fitter' as const,fromAgreement=role==='foreman'?agreement?.foremanRateCents:agreement?.fitterRateCents;return{name:w.name.trim(),role,hourlyRate:fromAgreement??cents(w.rate)??cents(company.rate)};});
 return{companyId:company.id,name:company.name,members};
}
// Members and rates follow the Nachunternehmer tool; a rate it has not set yet keeps what the project already had.
export function applyNuTeam<T extends {members?:TeamMember[];employees?:[string,string];hourlyRate?:number|null;nuId?:string}>(team:T,nu:{companyId:string;members:TeamMember[]},current:TeamMember[]):T{
 if(!nu.members.length)return team;
 return{...team,nuId:nu.companyId,members:nu.members.map(m=>({...m,hourlyRate:m.hourlyRate??current.find(c=>c.name===m.name)?.hourlyRate??null}))};
}
