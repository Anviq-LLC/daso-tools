'use client';
import {useEffect,useState} from 'react';
import {Button} from '@/components/ui/button';
type Item={planId:string;name:string;number:string;customer:string;inPlan:boolean;at:string};
// Einteilungs-Projekte, die hier gelöscht wurden, bleiben gesperrt, damit der Abgleich sie nicht neu anlegt.
// Ein Planer kann die Sperre aufheben; das Projekt erscheint dann beim nächsten Abgleich wieder.
export function PlanDeleted({busy,onChange}:{busy:boolean;onChange:()=>void}){
 const [items,setItems]=useState<Item[]>([]),[open,setOpen]=useState(false),[error,setError]=useState(''),[working,setWorking]=useState(false);
 async function call(action:string,payload:Record<string,unknown>={}){
  const r=await fetch('/api/data',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...payload})}),j=await r.json() as {items?:Item[];error?:string};
  if(!r.ok)throw Error(j.error||'Aktion fehlgeschlagen.');return j;
 }
 async function refresh(){try{setItems((await call('listPlanDeleted')).items||[]);setError('');}catch(e){setError(e instanceof Error?e.message:'Liste konnte nicht geladen werden.');}}
 useEffect(()=>{void refresh();},[]);
 async function allow(i:Item){
  setWorking(true);
  try{await call('allowPlanProject',{planId:i.planId});await refresh();onChange();}
  catch(e){setError(e instanceof Error?e.message:'Aktion fehlgeschlagen.');}
  finally{setWorking(false);}
 }
 if(!items.length&&!error)return null;
 return <div className="plan-import plan-deleted">
  <h3><button type="button" className="link-button" aria-expanded={open} onClick={()=>setOpen(!open)}>Gelöschte Einteilungs-Projekte ({items.length})</button></h3>
  {error&&<p role="alert" className="error">{error}</p>}
  {open&&<>
   <p className="muted">Diese Projekte wurden hier gelöscht und werden deshalb nicht mehr aus der Einteilung angelegt. „Wieder zulassen“ hebt die Sperre auf.</p>
   {items.map(i=><div key={i.planId} className="project-card">
    <span><strong>{i.name||'Nicht mehr in der Einteilung'}</strong><small>{[i.number,i.customer].filter(Boolean).join(' · ')||i.planId}</small></span>
    <Button variant="outline" disabled={busy||working} onClick={()=>void allow(i)}>Wieder zulassen</Button>
   </div>)}
  </>}
 </div>;
}
