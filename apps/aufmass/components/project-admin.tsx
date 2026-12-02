'use client';
import {useState} from 'react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {money} from '@/lib/business';
import type {Project} from '@/lib/types';
type Impact={reports:number;packages:number;sentPackages:number;closures:number;invoices:{week:string;number:string;amount:number|null}[];payments:number;paidAmount:number;files:number};
type Merge={target:{id:string;name:string;number:string};impact:{reports:number;files:number;positions:number;deletedReports:number;other:number};duplicatePositions:number;teamsAdded:string[];teamConflicts:string[];planAction:'none'|'adopt'|'drop'};
export type PlanChoice={id:string;name:string;number:string;customer:string};
type Props={project:Project;projects:Project[];plans:PlanChoice[];busy:boolean;perform:(action:string,payload?:Record<string,unknown>)=>Promise<unknown>;onMerged:(targetId:string)=>void};
// Archiving hides a project but keeps everything. Deleting is a second step on archived projects; the server
// reports what it would remove and asks for the project number when invoices, payments or sent packages exist.
export function ProjectAdmin({project,projects,plans,busy,perform,onMerged}:Props){
 const [check,setCheck]=useState<{impact:Impact;sensitive:boolean}|null>(null),[typed,setTyped]=useState(''),[error,setError]=useState('');
 async function inspect(){
  setError('');
  try{const r=await fetch('/api/data',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'projectImpact',projectId:project.id})}),j=await r.json() as {impact?:Impact;sensitive?:boolean;error?:string};if(!r.ok||!j.impact)throw Error(j.error||'Prüfung fehlgeschlagen.');setCheck({impact:j.impact,sensitive:!!j.sensitive});}
  catch(e){setError(e instanceof Error?e.message:'Prüfung fehlgeschlagen.');}
 }
 const impact=check?.impact;
 const [planId,setPlanId]=useState(''),[targetId,setTargetId]=useState(''),[merge,setMerge]=useState<Merge|null>(null),[mergeTyped,setMergeTyped]=useState('');
 const freePlans=plans.filter(m=>!projects.some(p=>p.planId===m.id)),targets=projects.filter(p=>p.id!==project.id&&!p.archivedAt);
 async function previewMerge(){
  setError('');setMerge(null);setMergeTyped('');
  try{const r=await fetch('/api/data',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'mergeImpact',projectId:project.id,targetId})}),j=await r.json() as Merge&{error?:string};if(!r.ok)throw Error(j.error||'Prüfung fehlgeschlagen.');setMerge(j);}
  catch(e){setError(e instanceof Error?e.message:'Prüfung fehlgeschlagen.');}
 }
 async function doMerge(){
  const j=await perform('mergeProjects',{targetId,confirmNumber:mergeTyped.trim()}) as {id?:string}|null;
  if(j?.id){setMerge(null);setMergeTyped('');setTargetId('');onMerged(j.id);}
 }
 return <div className="project-admin">
  <div className="actions">
   {!project.archivedAt&&<Button variant="outline" disabled={busy} onClick={()=>void perform('archiveProject',{archived:true})}>Archivieren</Button>}
   {project.archivedAt&&<Button variant="outline" disabled={busy} onClick={()=>void perform('archiveProject',{archived:false})}>Wiederherstellen</Button>}
   {project.archivedAt&&!check&&<Button variant="ghost" disabled={busy} onClick={()=>void inspect()}>Löschen</Button>}
  </div>
  {!project.archivedAt&&<div className="project-link">
   {project.planId?<>
    <p className="muted">Mit der Einteilung verknüpft. Stammdaten kommen aus der Einteilung.</p>
    <Button variant="outline" disabled={busy} onClick={()=>{if(window.confirm('Verknüpfung mit der Einteilung lösen? Das Projekt und alle Aufmaße bleiben erhalten, die Stammdaten werden aber nicht mehr aus der Einteilung übernommen.'))void perform('unlinkProject');}}>Verknüpfung lösen</Button>
   </>:<>
    <p className="muted">Nicht mit der Einteilung verknüpft. Alle Aufmaße bleiben beim Verknüpfen erhalten; Name, Nummer, Kunde und Adresse werden aus der Einteilung übernommen.</p>
    {freePlans.length>0?<div className="actions">
     <select aria-label="Einteilungs-Projekt" value={planId} onChange={e=>setPlanId(e.target.value)}><option value="">Einteilungs-Projekt wählen …</option>{freePlans.map(m=><option key={m.id} value={m.id}>{[m.number,m.name,m.customer].filter(Boolean).join(' · ')}</option>)}</select>
     <Button variant="outline" disabled={busy||!planId} onClick={()=>void perform('linkProject',{planId}).then(()=>setPlanId(''))}>Mit Einteilung verknüpfen</Button>
    </div>:<p className="muted">Alle Einteilungs-Projekte sind bereits verknüpft.</p>}
   </>}
  </div>}
  {targets.length>0&&<div className="project-merge">
   <p className="muted">Doppeltes Projekt? Alle Aufmaße, Dateien und Positionen dieses Projekts in ein anderes Projekt übernehmen. Dieses Projekt wird danach archiviert.</p>
   <div className="actions">
    <select aria-label="Zielprojekt" value={targetId} onChange={e=>{setTargetId(e.target.value);setMerge(null);setMergeTyped('');}}><option value="">Zielprojekt wählen …</option>{targets.map(p=><option key={p.id} value={p.id}>{p.number} · {p.name}</option>)}</select>
    <Button variant="outline" disabled={busy||!targetId} onClick={()=>void previewMerge()}>Zusammenführen prüfen</Button>
   </div>
  </div>}
  {merge&&<div className="message error" role="alert">
   <strong>„{project.name}“ ({project.number}) wird in „{merge.target.name}“ ({merge.target.number}) übernommen.</strong>
   <p>Verschoben werden: {merge.impact.reports} Aufmaße, {merge.impact.files} Dateien, {merge.impact.positions} Positionen, {merge.impact.deletedReports} gelöschte Aufmaße im Archiv{merge.impact.other>0?`, ${merge.impact.other} weitere Einträge`:''}.</p>
   {merge.duplicatePositions>0&&<p>{merge.duplicatePositions} Positionsnummern gibt es in beiden Projekten. Sie bleiben beide erhalten.</p>}
   {merge.teamsAdded.length>0&&<p>Teams, die im Zielprojekt fehlen, werden übernommen: {merge.teamsAdded.join(', ')}.</p>}
   {merge.teamConflicts.length>0&&<p>Achtung: Diese Team-Codes gehören im Zielprojekt zu einer anderen Firma: {merge.teamConflicts.join(', ')}.</p>}
   {merge.planAction==='adopt'&&<p>Die Einteilungs-Verknüpfung dieses Projekts geht auf das Zielprojekt über.</p>}
   {merge.planAction==='drop'&&<p>Die Einteilungs-Verknüpfung dieses Projekts wird gelöst.</p>}
   <p>Das lässt sich nicht automatisch rückgängig machen. Zur Bestätigung bitte die Nummer des Quellprojekts <strong>{project.number}</strong> eintragen.</p>
   <Input aria-label="Projektnummer zur Bestätigung der Zusammenführung" value={mergeTyped} onChange={e=>setMergeTyped(e.target.value)} placeholder={project.number}/>
   <div className="actions">
    <Button variant="outline" disabled={busy||mergeTyped.trim()!==project.number} onClick={()=>void doMerge()}>Jetzt zusammenführen</Button>
    <Button variant="ghost" onClick={()=>{setMerge(null);setMergeTyped('');}}>Abbrechen</Button>
   </div>
  </div>}
  {error&&<p role="alert" className="error">{error}</p>}
  {impact&&check&&<div className={'message '+(check.sensitive?'error':'info-note')} role="alert">
   <strong>{check.sensitive?'Achtung: Dieses Projekt enthält Rechnungs- oder Versanddaten.':'Dieses Projekt wird gelöscht.'}</strong>
   <p>Entfernt werden: {impact.reports} Aufmaße, {impact.packages} Versandpakete ({impact.sentPackages} davon versandt), {impact.files} Dateien, {impact.closures} abgeschlossene Wochen.</p>
   {impact.invoices.length>0&&<p>Rechnungen betroffen: {impact.invoices.map(i=>`${i.number||'ohne Nummer'} (${i.week}${i.amount!==null?', '+money(i.amount):''})`).join('; ')}.</p>}
   {impact.payments>0&&<p>Zahlungen betroffen: {impact.payments} im Gesamtwert von {money(impact.paidAmount)}.</p>}
   {check.sensitive&&<><p>Das lässt sich nicht rückgängig machen. Zur Bestätigung bitte die Projektnummer <strong>{project.number}</strong> eintragen.</p><Input aria-label="Projektnummer zur Bestätigung" value={typed} onChange={e=>setTyped(e.target.value)} placeholder={project.number}/></>}
   <div className="actions">
    <Button variant="outline" disabled={busy||(check.sensitive&&typed.trim()!==project.number)} onClick={()=>void perform('deleteProject',{confirmNumber:typed.trim()})}>Endgültig löschen</Button>
    <Button variant="ghost" onClick={()=>{setCheck(null);setTyped('');}}>Abbrechen</Button>
   </div>
  </div>}
 </div>;
}
