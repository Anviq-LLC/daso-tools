import {assignEmployeeCodes,TRIAL_EMPLOYEE_ID,findEmployee} from './employees';
import type {ProjectEmployee,Project,EmployeeDirectory} from './types';

export const EMPLOYEE_DIRECTORY_ID='daso:employee-directory';
const nameKey=(e:ProjectEmployee)=>[e.firstName,e.lastName].map(s=>s.trim().normalize('NFKC').toLocaleLowerCase('de-DE').replace(/\s+/g,' ')).join('|');

// The same full name entered once in several projects becomes one choice.
// Equal names already entered twice in one project retain distinct identities.
export function mergeProjectEmployees(projects:Pick<Project,'id'|'employees'|'updatedAt'>[]):ProjectEmployee[]{
 const ambiguous=new Set<string>(),byId=new Map<string,ProjectEmployee>();
 for(const p of projects){const seen=new Set<string>();for(const e of p.employees||[]){const key=nameKey(e);if(seen.has(key))ambiguous.add(key);seen.add(key);}}
 for(const p of [...projects].sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)||a.id.localeCompare(b.id)))for(const e of p.employees||[]){
  if(!e.id||e.id===TRIAL_EMPLOYEE_ID||!e.firstName.trim()||!e.lastName.trim())continue;
  if(!byId.has(e.id))byId.set(e.id,{...e,firstName:e.firstName.trim(),lastName:e.lastName.trim(),...(e.legacyIds?.length?{legacyIds:[...e.legacyIds]}:{})});
 }
 const employees:ProjectEmployee[]=[],byName=new Map<string,ProjectEmployee>();
 for(const e of byId.values()){
  const prior=findEmployee(employees,e.id)||(!ambiguous.has(nameKey(e))?byName.get(nameKey(e)):undefined);
  if(prior){prior.legacyIds=[...new Set([...(prior.legacyIds||[]),e.id,...(e.legacyIds||[])])].filter(id=>id!==prior.id);}
  else{employees.push(e);byName.set(nameKey(e),e);}
 }
 return assignEmployeeCodes(employees,employees);
}

export function addDirectoryEmployees(current:ProjectEmployee[],added:ProjectEmployee[]):ProjectEmployee[]{
 const additions=added.filter(e=>!findEmployee(current,e.id));
 return mergeProjectEmployees([{id:'directory',employees:current,updatedAt:'1'},{id:'new',employees:additions,updatedAt:'0'}]);
}

export async function employeeDirectory(projects:Project[],stored?:EmployeeDirectory):Promise<EmployeeDirectory>{
 if(stored)return stored;
 const employees=mergeProjectEmployees(projects),hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(employees)));
 return{id:EMPLOYEE_DIRECTORY_ID,employees,token:'legacy-'+Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join(''),updatedAt:''};
}

// The same person written differently ("Müller Jan", "jan  muller") gets the same key.
export const personKey=(name:string)=>name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).sort().join(' ');
// Makes the roster follow Montageplanung: links people by id or by (loosely compared) name, folds doubles into the linked entry
// (the old id stays as an alias so saved reports still resolve), and hides entries Montageplanung does not know.
export function reconcilePlanEmployees(current:ProjectEmployee[],people:{id:string;name:string}[]):{employees:ProjectEmployee[];incoming:ProjectEmployee[];changed:boolean}{
 const employees=current.map(e=>({...e})),incoming:ProjectEmployee[]=[];let changed=false;
 const full=(e:{firstName:string;lastName:string})=>personKey(e.firstName+' '+e.lastName);
 for(const person of people){
  const parts=person.name.trim().split(/\s+/);if(parts.length<2)continue;
  const firstName=parts.slice(0,-1).join(' '),lastName=parts[parts.length-1],key=personKey(person.name);
  const hit=employees.find(e=>e.planId===person.id)||employees.find(e=>!e.planId&&full(e)===key);
  if(hit){if(hit.planId!==person.id||hit.firstName!==firstName||hit.lastName!==lastName||hit.inactive){hit.planId=person.id;hit.firstName=firstName;hit.lastName=lastName;delete hit.inactive;changed=true;}}
  else incoming.push({id:crypto.randomUUID(),firstName,lastName,code:'',planId:person.id});
 }
 // Doubles: an unlinked entry with the same person as a linked one is folded into the linked entry.
 if(people.length){
  for(const linked of employees.filter(e=>e.planId)){
   for(let i=employees.length-1;i>=0;i--){const e=employees[i];if(e.planId||full(e)!==full(linked))continue;linked.legacyIds=[...new Set([...(linked.legacyIds||[]),e.id,...(e.legacyIds||[])])];employees.splice(i,1);changed=true;}
  }
  const known=new Set(people.map(x=>x.id));
  for(const e of employees)if(e.planId&&!known.has(e.planId)&&!e.inactive){e.inactive=true;changed=true;}
  // Entries Montageplanung does not know stay for old reports but are no longer offered.
  for(const e of employees)if(!e.planId&&!e.inactive){e.inactive=true;changed=true;}
 }
 return{employees,incoming,changed};
}
