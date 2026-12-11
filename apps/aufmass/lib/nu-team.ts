import type {ProjectTeam,TeamMember} from './types';
export type NuDirectory={companies:{id:string;name:string;aliases?:string[];archived?:boolean;rate?:number|null}[];teams?:{id:string;companyId:string;name:string}[];workers:{companyId:string;teamId?:string|null;name:string;role?:string;archived?:boolean;rate?:number|null}[];projectAgreements:{companyId:string;projectId?:string|null;allProjects?:boolean;fitterRateCents?:number|null;foremanRateCents?:number|null}[]};
const key=(v:string)=>v.trim().normalize('NFKC').toLowerCase().replace(/\s+/g,' ');
// A firm's people and rates as the Nachunternehmer tool holds them. Cost rates come only from there: the worker's own rate, then the firm's standard rate (both stored in euros). Project agreements carry no cost rates.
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
 
 const members=dir.workers.filter(w=>w.companyId===company.id&&!w.archived&&w.name.trim()).map(w=>{const role=/ober|foreman/i.test(w.role||'')?'foreman' as const:'fitter' as const;return{name:w.name.trim(),role,hourlyRate:cents(w.rate)??cents(company.rate)};});
 return{companyId:company.id,name:company.name,members};
}
// Members and rates follow the Nachunternehmer tool; a rate it has not set yet keeps what the project already had.
export function applyNuTeam<T extends {members?:TeamMember[];employees?:[string,string];hourlyRate?:number|null;nuId?:string}>(team:T,nu:{companyId:string;members:TeamMember[]},current:TeamMember[]):T{
 if(!nu.members.length)return team;
 return{...team,nuId:nu.companyId,members:nu.members.map(m=>({...m,hourlyRate:m.hourlyRate??current.find(c=>c.name===m.name)?.hourlyRate??null}))};
}

// Every active firm with its teams, for the "Nachunternehmer hinzufügen" picker. No rates.
export function nuTeamChoices(dir:NuDirectory):{companyId:string;company:string;teams:{id:string;name:string;people:number}[]}[]{
 return dir.companies.filter(c=>!c.archived).map(c=>{const t=nuTeams(dir,c.name,'');return t?{companyId:t.companyId,company:t.name,teams:t.teams.map(g=>({id:g.id,name:g.name,people:g.members.length}))}:null;}).filter((x):x is NonNullable<typeof x>=>!!x&&x.teams.length>0).sort((a,b)=>a.company.localeCompare(b.company,'de'));
}
// Adds one Nachunternehmer team to a project: team name plus the firm's short tag, unique inside the project.
export function addNuTeam(teams:ProjectTeam[],dir:NuDirectory,nuTeamId:string,planProjectId:string):ProjectTeam[]{
 for(const c of dir.companies.filter(x=>!x.archived)){
  const firm=nuTeams(dir,c.name,planProjectId),g=firm?.teams.find(x=>x.id===nuTeamId);if(!firm||!g)continue;
  if(teams.some(t=>t.nuTeamId===nuTeamId))return teams;
  const mine=teams.filter(t=>t.nuId===firm.companyId||t.company===firm.name),legacy=(c:string)=>/^T\d+/.test(c)?c.replace(/^T\d+/,''):'',others=new Set(teams.filter(t=>!mine.includes(t)).map(t=>t.tag??legacy(t.code)).filter(Boolean)),letters=firm.name.replace(/[^\p{L}]/gu,'').toUpperCase()||'X';
  let tag=mine.map(t=>t.tag).find(Boolean)||'';if(!tag){let len=1;while(len<letters.length&&others.has(letters.slice(0,len)))len++;tag=letters.slice(0,len);}
  let code=g.name+' '+tag,n=2;while(teams.some(t=>t.code===code))code=g.name+' '+tag+' '+n++;
  const planId=mine.find(t=>t.planId)?.planId;
  return[...teams,applyNuTeam({code,company:firm.name,...(planId?{planId}:{}),nuTeamId,tag,members:[] as TeamMember[]},{companyId:firm.companyId,members:g.members},[])];
 }
 throw Error('Dieses Team gibt es im Nachunternehmer-Tool nicht.');
}

// Drops teams removed from the project by hand, teams whose firm is archived, and teams that were deleted or have nobody active left in the Nachunternehmer tool.
export function activeTeams(teams:ProjectTeam[],dir:NuDirectory|null,removed:string[]=[]):ProjectTeam[]{
 const archived=(t:ProjectTeam)=>{if(!dir)return false;const hits=dir.companies.filter(c=>t.nuId?c.id===t.nuId:[c.name,...(c.aliases||[])].some(n=>key(n)===key(t.company)));return hits.length>0&&hits.every(c=>c.archived);};
 // An empty team list is treated as missing data, not as every team deleted.
 const gone=(t:ProjectTeam)=>{const id=t.nuTeamId;if(!id||id==='none'||!dir?.teams?.length)return false;return !dir.teams.some(x=>x.id===id)||!dir.workers.some(w=>w.teamId===id&&!w.archived);};
 return teams.filter(t=>!removed.includes(t.nuTeamId||t.code)&&!archived(t)&&!gone(t));
}
