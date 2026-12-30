import {closingPdf,overviewPdf,invoiceCsv,invoicePdf,invoiceXlsx,splitPdf,stampExpired} from '../calc/documents.mjs';
import {bundleIssue,reportSelectionBundle} from '../../../aufmass/lib/linked-extras.ts';
import {COMPANY_ID,defaultCompany} from '../../../aufmass/lib/company.ts';
import {accessEmail,allowed} from './auth.mjs';
import {addressList,aggregate,clientLines,creditLines,customerEmailBody,isCreditPosition,downloadName,euro,imapMailbox,invoiceLines,invoiceSpan,measurementFilename,measurementSubject,rangeFor,safeFilename,sum,today,validAddress,weekLabel,weekOf,weekStart} from '../calc/model.mjs';
import {positionsFor,displayReport,filesFor,projectsFor,reportsFor,reportsThrough,similarSheets,sources} from './source.mjs';
import {entryLabels,euroCents,invoiceAccount} from '../calc/invoice-account.mjs';
import {dunningFresh,dunningRules,dunningTexts,fillText,letterDeadline,stageLabels} from '../calc/dunning.mjs';
import {buildOpenItems} from '../calc/open-items.mjs';
import {addWorkdays,fillTemplate,invoiceText,onWorkday,overdueReviews,reviewRules,reviewTexts} from '../calc/review.mjs';
import {openSocket} from '../mail/sockets.mjs';
import {checkSmtp} from '../mail/smtp.mjs';
import {openImap} from '../mail/imap.mjs';
import {isSignatureFile,readReplies,sendAndFile} from '../mail/mailbox.mjs';
import {open as unseal,seal} from '../mail/secret.mjs';
import {PROVIDERS,askModel,listModels,readCredit as readCreditDocument,readDocument} from '../mail/vision.mjs';

const byteLimit=24_000_000;
// Pay and cost figures the PDF export never prints; Büro staff must not receive them.
const internal=new Set(['employeePrice','employeeFactor','factor','hourlyRate','contractorRate','costHourly','allowanceCost','travelCost','overnightCost','basePrice','revenueAllocation']);
const withoutCosts=data=>JSON.parse(JSON.stringify(data,(key,value)=>internal.has(key)?undefined:value));
const t=(value,max=500)=>String(value??'').trim().slice(0,max);
const stamp=()=>new Date().toISOString();
const deDate=day=>day.slice(0,10).split('-').reverse().join('.');
const reviewTemplates=env=>cfg(env,'reviewText').then(reviewTexts);
const cfg=(env,key)=>env.DB.prepare('SELECT data FROM configuration WHERE key=?').bind(key).first().then(row=>row?JSON.parse(row.data):{});
const setCfg=(env,key,data)=>env.DB.prepare('INSERT INTO configuration VALUES(?,?) ON CONFLICT(key) DO UPDATE SET data=excluded.data').bind(key,JSON.stringify(data)).run();
const parse=row=>row&&({...JSON.parse(row.data),id:row.id,projectId:row.project_id,status:row.state,createdAt:row.created_at,revision:row.revision});
const record=(env,id)=>env.DB.prepare('SELECT * FROM batches WHERE id=?').bind(id).first().then(parse);
const all=(env,sql,...vals)=>env.DB.prepare(sql).bind(...vals).all().then(r=>r.results);
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
class UserError extends Error {constructor(message,status=400){super(message);this.status=status;}}
const requireThat=(condition,message,status)=>{if(!condition)throw new UserError(message,status);};
function optionalDate(value, label) {
  const day=t(value);
  if(day) requireThat(/^\d{4}-\d{2}-\d{2}$/.test(day)&&Number.isFinite(Date.parse(day))&&new Date(day).toISOString().slice(0,10)===day,label+' ist ungültig.');
  return day;
}
function optionalAmount(value) {
  if(!t(value)) return null;
  const amount=euroCents(value);
  requireThat(amount!==null,'Bitte einen gültigen Rechnungsbetrag in Euro mit bis zu zwei Nachkommastellen eingeben.');
  return amount;
}
const safeId=id=>typeof id==='string' && id.length>0 && id.length<150 && /^[\w.:~-]+$/.test(id);
const shortId=id=>id.replace(/-/g,'').slice(0,12).toUpperCase();
const typeOk=f=>/\.(pdf|jpe?g|png|webp)$/i.test(f.name)||['application/pdf','image/jpeg','image/png','image/webp'].includes(f.type);
const validUpload=f=>f instanceof File && f.size>0 && f.size<=byteLimit && typeOk(f);
const fileType=f=>{
  const ext=f.name.toLowerCase().split('.').pop();
  return ({pdf:'application/pdf',jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp'})[ext]
    ?? (['application/pdf','image/jpeg','image/png','image/webp'].includes(f.type)?f.type:'application/octet-stream');
};
const validPdf=f=>validUpload(f) && (/\.pdf$/i.test(f.name)||f.type==='application/pdf');
const megabytes=bytes=>(Math.ceil(bytes/1e5)/10).toLocaleString('de-DE',{minimumFractionDigits:1});
// Names the file that does not fit, so a large scan is not reported as a generic upload error.
function checkUploads(files,{max=12,total=40_000_000,images=true}={}) {
  requireThat(files.length>0&&files.every(f=>f instanceof File),'Bitte mindestens eine Datei auswählen.');
  requireThat(files.length<=max,'Bitte höchstens '+max+' Dateien auf einmal senden.');
  for(const f of files) {
    requireThat(f.size>0,'„'+f.name+'“ ist leer.');
    const pdf=/\.pdf$/i.test(f.name)||f.type==='application/pdf';
    requireThat(typeOk(f),'„'+f.name+'“ ist kein PDF, JPG, PNG oder WEBP.');
    requireThat(images||pdf||/\.(jpe?g|png)$/i.test(f.name),'„'+f.name+'“ ist kein PDF, JPG oder PNG.');
    requireThat(f.size<=byteLimit,'„'+f.name+'“ hat '+megabytes(f.size)+' MB. Je Datei sind '+megabytes(byteLimit)+' MB möglich. Große PDFs teilt das Tool beim Hochladen selbst auf.');
  }
  requireThat(files.reduce((n,f)=>n+f.size,0)<=total,'Die Dateien sind zusammen größer als '+megabytes(total)+' MB. Bitte in mehreren Schritten hochladen.');
}

function validateAddresses(value,required=false) {
  const list=addressList(Array.isArray(value)?value.join(';'):value);
  requireThat((!required||list.length)&&list.length<=25&&list.every(validAddress),'Bitte die E-Mail-Adressen prüfen.');
  return list;
}
function documentResponse(body,name,type='application/pdf',download=false) {
  const unicode=downloadName(name);
  const ascii=unicode.normalize('NFKD').replace(/\p{M}/gu,'').replace(/[^\x20-\x7e]/g,'-');
  const encoded=encodeURIComponent(unicode).replace(/['()*]/g,char=>'%'+char.charCodeAt(0).toString(16).toUpperCase());
  const disposition=(download?'attachment':'inline')+'; filename="'+ascii+'"; filename*=UTF-8\'\''+encoded;
  return new Response(body,{headers:{'Content-Type':type,'Content-Disposition':disposition,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
}
// Keeps the stored index so download links still point at the right file.
const realFiles=files=>(files??[]).map((file,index)=>({...file,index})).filter(file=>!isSignatureFile(file));
const partName=(packet,index)=>measurementFilename(packet,index,packet.parts.length);
const subjectName=packet=>measurementSubject(packet);
function publicPacket(packet,texts) {
  const {delivery,parts,replies,signedSheets,unstampedParts,...rest}=packet;
  if(unstampedParts)rest.expired=true;
  if(packet.status==='draft'){
    rest.subject=subjectName(packet);
    rest.message=customerEmailBody(packet,texts?.send);
  }
  const names=files=>(files??[]).map(({name,size})=>({name,size}));
  if(rest.invoice) rest.invoice={...rest.invoice,
    ...rest.invoice.credits?{credits:rest.invoice.credits.map(credit=>({...credit,files:names(credit.files)}))}:{},
    ...rest.invoice.files?{files:names(rest.invoice.files)}:{},
    ...rest.invoice.correction?{correction:{...rest.invoice.correction,files:names(rest.invoice.correction.files)}}:{}};
  return {...rest,signedSheets:(signedSheets??[]).map(({reportId,name})=>({reportId,name})),parts:parts.map(({size},i)=>({name:partName(packet,i),size,index:i})),deliveries:delivery?.messageIds?.length??0,
    replies:(replies??[]).map(({attachments,...reply})=>({...reply,attachments:realFiles(attachments).map(({name,type,size,index})=>({name,type,size,index}))}))};
}
function updateBatch(env,packet,state=packet.status) {
  const {id,projectId,status,createdAt,revision,...data}=packet;
  return env.DB.prepare('UPDATE batches SET state=?, data=?, revision=revision+1 WHERE id=? AND state=? AND revision=?')
    .bind(state,JSON.stringify(data),id,status,revision).run().then(result=>{
      requireThat(result.meta.changes,'Der Status des Aufmaßes wurde inzwischen geändert.',409);
      return {...packet,status:state,revision:revision+1};
    });
}
// All records change together or not at all, so a merged invoice never ends up half updated.
async function updateBatches(env,items) {
  const unchanged=items.map(([p])=>env.DB.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM batches WHERE id=? AND state=? AND revision=?) THEN 1 ELSE json('stale') END").bind(p.id,p.status,p.revision));
  const writes=items.map(([{id,projectId,status,createdAt,revision,...data},state])=>env.DB.prepare('UPDATE batches SET state=?, data=?, revision=revision+1 WHERE id=?').bind(state,JSON.stringify(data),id));
  try {await env.DB.batch([...unchanged,...writes]);}
  catch(error) {requireThat(!/malformed JSON/i.test(String(error.message)),'Der Status des Aufmaßes wurde inzwischen geändert.',409);throw error;}
  return items.map(([p,state])=>({...p,status:state,revision:p.revision+1}));
}
const requestRange=input=>{try{return rangeFor(input.fromWeek,input.toWeek);}catch(e){throw new UserError(e.message);}};
async function sourceContext(env, range) {
  const [{projects},reportRows]=await Promise.all([projectsFor(env),reportsThrough(env,range.to)]);
  return {projects,reportRows};
}
function selectionIds(input) {
  requireThat(safeId(input.projectId)&&Array.isArray(input.reportIds)&&input.reportIds.length>0&&input.reportIds.length<=100&&input.reportIds.every(safeId),
    'Bitte zwischen 1 und 100 Aufmaße für ein Projekt auswählen.');
  return new Set(input.reportIds);
}
const sqlNames=ids=>ids.map(()=>'?').join(',');
// The period shown on the summary. By default it spans the chosen Aufmaße; the office may widen it but not shrink it.
function selectionPeriod(input,reports) {
  const first=reports.map(r=>r.date).sort()[0], last=reports.map(r=>r.endDate||r.date).sort().at(-1);
  const from=optionalDate(input.fromDate,'Zeitraum von')||first, to=optionalDate(input.toDate,'Zeitraum bis')||last;
  requireThat(from<=first&&to>=last,'Der Zeitraum muss alle ausgewählten Aufmaße umfassen.');
  requireThat((Date.parse(to)-Date.parse(from))/864e5<=366,'Bitte einen Zeitraum von höchstens einem Jahr wählen.');
  return {fromDate:from,toDate:to};
}
// Reports are picked up to the end of `toWeek`; older open ones may be carried over, so the start has no limit.
function selectionRange(input) {
  try {
    const from=weekStart(input.fromWeek), range=rangeFor(input.toWeek,input.toWeek);
    if(from>range.from) throw new Error('Die Kalenderwoche „von“ liegt nach „bis“.');
    return range;
  } catch(e){throw new UserError(e.message);}
}
async function makeSelection(env,input) {
  const range=selectionRange(input), picked=selectionIds(input);
  const {projects,reportRows}=await sourceContext(env,range);
  const project=projects.find(p=>p.id===input.projectId);
  const chosen=reportRows.filter(r=>r.projectId===input.projectId&&picked.has(r.id));
  requireThat(project && chosen.length===picked.size,'Aufmaße oder Projekt wurden inzwischen geändert.',409);
  // A Aufmaß always travels with its Mehraufwand reports, so everything ends up in one summary.
  const everything=await reportsFor(env,project.id);
  const reports=reportSelectionBundle(chosen,everything);
  const selected=new Set(reports.map(r=>r.id));
  const issue=bundleIssue(reports,everything);
  requireThat(!issue,issue,409);
  const ids=reports.map(r=>r.id);
  const [used, marked, billedRows, billedMarks]=await Promise.all([
    all(env,'SELECT report_id FROM batch_reports WHERE report_id IN ('+sqlNames(ids)+')',...ids),
    all(env,'SELECT report_id FROM report_marks WHERE report_id IN ('+sqlNames(ids)+')',...ids),
    all(env,"SELECT * FROM batches WHERE project_id=? AND state='billed' ORDER BY created_at",project.id),
    all(env,"SELECT lines FROM report_marks WHERE project_id=? AND state='billed'",project.id)
  ]);
  requireThat(!used.length&&!marked.length,'Mindestens ein Aufmaß ist schon zusammengefasst, versendet oder abgerechnet.',409);
  requireThat(selected.size<=100,'Bitte höchstens 100 Aufmaße in einer Zusammenfassung verwenden.');
  const lines=aggregate(reports.flatMap(clientLines));
  requireThat(lines.length,'In den ausgewählten Aufmaßen fehlen abrechenbare Positionen.');
  const prior=aggregate([...billedRows.map(parse).flatMap(b=>[...b.lines,...creditLines(b)]),...billedMarks.flatMap(b=>JSON.parse(b.lines))]);
  const period=selectionPeriod(input,reports);
  const signed=(await signedFor(env,project.id)).filter(item=>selected.has(item.reportId));
  return {project,fromWeek:weekOf(period.fromDate),toWeek:weekOf(period.toDate),...period,reportIds:ids,reports:reports.map(displayReport),lines,prior,historyCount:billedRows.length+billedMarks.length,
    signedSheets:signed.map(({reportId,name,type,size,key})=>({reportId,name,type,size,key}))};
}
async function markReports(env,input,actor) {
  const ids=[...selectionIds(input)];
  if(input.state==='open'){
    await env.DB.prepare('DELETE FROM report_marks WHERE report_id IN ('+sqlNames(ids)+') AND project_id=?').bind(...ids,input.projectId).run();
    return json({ok:true});
  }
  requireThat(['sent','billed'].includes(input.state),'Bitte „Versendet“ oder „Abgerechnet“ auswählen.');
  const reports=(await reportsThrough(env,requestRange(input).to)).filter(report=>report.projectId===input.projectId&&ids.includes(report.id));
  requireThat(reports.length===ids.length,'Die Aufmaße konnten nicht mehr gefunden werden.',409);
  const updatedAt=stamp();
  try {
    await env.DB.batch(reports.map(report=>env.DB.prepare(`INSERT INTO report_marks VALUES(?,?,?,?,?,?)
      ON CONFLICT(report_id) DO UPDATE SET state=excluded.state, lines=excluded.lines, actor=excluded.actor, updated_at=excluded.updated_at`)
      .bind(report.id,input.projectId,input.state,JSON.stringify(clientLines(report)),actor,updatedAt)));
  } catch(error) {
    if(error.message.includes('report_already_combined')) throw new UserError('Ein ausgewähltes Aufmaß wurde inzwischen zusammengefasst. Öffne das Aufmaß im Versand.',409);
    throw error;
  }
  return json({ok:true});
}
async function putFile(env,key,file) {
  await env.BUCKET.put(key,file.stream(),{httpMetadata:{contentType:fileType(file)}});
  return {key,name:file.name,size:file.size,type:fileType(file)};
}
// Sheets the customer already signed on site. They replace the generated pages of that Aufmaß in the summary.
const signedFor=async(env,projectId)=>(await all(env,"SELECT data FROM configuration WHERE key LIKE 'signed:%'")).map(row=>JSON.parse(row.data)).filter(item=>!projectId||item.projectId===projectId);
async function saveSigned(env,request,actor) {
  const form=await request.formData(), projectId=t(form.get('projectId'),150), reportId=t(form.get('reportId'),150), file=form.get('file');
  requireThat(safeId(projectId)&&safeId(reportId),'Aufmaß nicht gefunden.',404);
  checkUploads([file],{images:false});
  const report=(await reportsFor(env,projectId)).find(r=>r.id===reportId&&r.state!=='draft');
  requireThat(report,'Aufmaß nicht gefunden.',404);
  const [used,marked]=await Promise.all([
    all(env,'SELECT 1 FROM batch_reports WHERE report_id=?',reportId),all(env,'SELECT 1 FROM report_marks WHERE report_id=?',reportId)]);
  requireThat(!used.length&&!marked.length,'Dieses Aufmaß ist schon zusammengefasst, versendet oder abgerechnet.',409);
  const previous=await cfg(env,'signed:'+reportId), stored=await putFile(env,'unterschrieben/'+reportId+'/'+crypto.randomUUID(),file);
  await setCfg(env,'signed:'+reportId,{...stored,projectId,reportId,actor,at:stamp()});
  if(previous.key) await env.BUCKET.delete(previous.key).catch(()=>{});
  return json({reportId,name:stored.name,size:stored.size},201);
}
async function saveNewPacket(env,request,actor) {
  const form=await request.formData(), input=JSON.parse(String(form.get('selection')||'{}'));
  const packet=await makeSelection(env,input);
  const files=form.getAll('parts');
  requireThat(files.length && files.length<=20 && files.every(validPdf) && files.reduce((n,f)=>n+f.size,0)<=65_000_000,'Die PDF-Dateien sind zu groß. Maximal 65 MB pro zusammengefasstem Aufmaß.');
  const id=crypto.randomUUID(), parts=[];
  try {
    for (const [index,file] of files.entries()) parts.push(await putFile(env,'pakete/'+id+'/'+index,file));
    const data={...packet,parts,ref:'AV-'+shortId(id),createdBy:actor,to:addressList(packet.project.to),cc:addressList(packet.project.cc),
      subject:subjectName(packet),
      message:customerEmailBody(packet,(await reviewTemplates(env)).send),
      timeline:[{event:'Aufmaß zusammengefasst',at:stamp(),actor}]};
    const createdAt=stamp();
    await env.DB.batch([
      env.DB.prepare('INSERT INTO batches(id,project_id,state,created_at,data) VALUES(?,?,?,?,?)').bind(id,packet.project.id,'draft',createdAt,JSON.stringify(data)),
      ...packet.reportIds.map(rid=>env.DB.prepare('INSERT INTO batch_reports VALUES(?,?)').bind(rid,id))
    ]);
    return json(publicPacket({...data,id,status:'draft',createdAt}),201);
  } catch(error) {
    await Promise.allSettled(parts.map(part=>env.BUCKET.delete(part.key)));
    if (/UNIQUE constraint|report_already_marked/.test(error.message)) throw new UserError('Ein Aufmaß wurde inzwischen zusammengefasst oder markiert.',409);
    throw error;
  }
}
const nativeMail=mail=>!!(mail?.smtpHost&&mail.passwordSealed);
// Invoices and dunning letters use their own mailbox once one is entered.
const invoiceBox=async env=>{const own=await cfg(env,'invoiceMail');return own.sender?own:cfg(env,'mail');};
// The copy is evidence, so a failed filing has to show up in the history.
const noteUnfiled=(packet,result,actor)=>{if(result.filed===false)event(packet,'Versandkopie nicht im Postfach abgelegt',actor);};
const mailReady=(env,mail)=>nativeMail(mail)||!!(env.RESEND_API_KEY||(env.MAIL_BRIDGE_URL&&env.MAIL_BRIDGE_TOKEN));
const serviceError=error=>error instanceof UserError?error:new UserError(error.userMessage||'Der Mailserver ist nicht erreichbar.',502);
async function deliverSmtp(env,mail,{key,to,cc=[],subject,text,attachments,project,receipt}) {
  const ledger=await cfg(env,'send:'+key);
  if (ledger.status==='sent') return {messageId:ledger.messageId};
  requireThat(ledger.status!=='pending','Ein Versandversuch ist noch ungeklärt. Bitte im Postfach prüfen, ob die E-Mail angekommen ist.',409);
  const password=await unseal(env,mail.passwordSealed).catch(error=>{throw serviceError(error);});
  try {
    const result=await sendAndFile({open:openSocket,settings:mail,password,project,mail:{key,to,cc,subject,text,attachments,receipt,submitted:()=>setCfg(env,'send:'+key,{status:'pending'})}});
    await setCfg(env,'send:'+key,{status:'sent',messageId:result.messageId});
    return {messageId:result.messageId,filed:result.filed};
  } catch (error) {
    if (error.rejected) await setCfg(env,'send:'+key,{});
    throw serviceError(error);
  }
}
function bridgeReady(env,kind) {
  return kind==='OCR' ? !!(env.OCR_BRIDGE_URL && env.OCR_BRIDGE_TOKEN) : !!(env.MAIL_BRIDGE_URL && env.MAIL_BRIDGE_TOKEN);
}
async function bridge(env,kind,path,payload) {
  const configured=bridgeReady(env,kind);
  requireThat(configured,kind==='OCR'?'Der Lesedienst für Handschrift ist noch nicht verbunden.':'Die Verbindung zum SMTP-/IMAP-Dienst ist noch nicht eingerichtet.',409);
  const endpoint = new URL(env[kind+'_BRIDGE_URL']);
  requireThat(endpoint.protocol==='https:','Der Dienst benötigt eine HTTPS-Verbindung.',500);
  const response = await fetch(new URL(path,endpoint),{method:'POST',headers:{Authorization:'Bearer '+env[kind+'_BRIDGE_TOKEN'],'Content-Type':'application/json'},
    body:JSON.stringify(payload),redirect:'manual',signal:AbortSignal.timeout(45000)}).catch(()=>{throw new UserError('Zeitüberschreitung beim Dienst. Den Vorgang im Protokoll des Dienstes prüfen.',502);});
  const data=await response.json().catch(()=>({}));
  requireThat(response.ok,data.error||'Der Dienst meldet HTTP '+response.status+'.',502);
  return data;
}
function bytesFromBase64(value) {return Uint8Array.from(atob(value),ch=>ch.charCodeAt(0));}
function base64(bytes) {
  let output='';
  for (let i=0;i<bytes.length;i+=12288) output+=btoa(String.fromCharCode(...bytes.subarray(i,i+12288)));
  return output;
}
async function serializedFile(env,file) {
  const obj=await env.BUCKET.get(file.key);
  requireThat(obj,'Die gespeicherte Datei fehlt.',404);
  return {name:file.name,type:file.type||'application/pdf',content:base64(new Uint8Array(await obj.arrayBuffer()))};
}
// Mail goes through the saved SMTP login, else Resend (verified dasoluft.com sender; replies go to the same mailbox), else the bridge.
export async function deliver(env,mail,{key,to,cc,subject,text,attachments,receipt=true,...rest}) {
  if (nativeMail(mail)) return deliverSmtp(env,mail,{key,to,cc,subject,text,attachments,project:rest.project,receipt});
  if (!env.RESEND_API_KEY) return bridge(env,'MAIL','/project-send',{mail,key,to,cc,subject,text,attachments,receipt,...rest});
  requireThat(/@dasoluft\.com$/i.test(mail.sender||''),'Der Absender muss eine Adresse @dasoluft.com sein.',409);
  const from=(mail.senderName||'Daso Lüftungsbau GmbH').replace(/[<>"\r\n]/g,'')+' <'+mail.sender+'>';
  const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':key},
    body:JSON.stringify({from,to,...(cc?.length?{cc}:{}),reply_to:mail.sender,subject,text,attachments:attachments.map(({name,content})=>({filename:name,content})),...(receipt?{headers:{'Disposition-Notification-To':mail.sender}}:{})}),
    signal:AbortSignal.timeout(45000)}).catch(()=>{throw new UserError('Zeitüberschreitung beim Mailversand.',502);});
  const data=await response.json().catch(()=>({}));
  requireThat(response.ok&&data.id,data.message||'Der Mailversand meldet HTTP '+response.status+'.',502);
  return {messageId:data.id};
}
function event(packet,name,actor,detail='') {packet.timeline=[...(packet.timeline??[]),{event:name,at:stamp(),actor,detail}];}
async function sendPacket(env,packet,input,actor) {
  requireThat(['draft','sending'].includes(packet.status),'Dieses Aufmaß wurde bereits versendet.',409);
  const mail=await cfg(env,'mail');
  requireThat(mailReady(env,mail)&&mail.sender,'Bitte zuerst Absender und Versand in den Einstellungen einrichten.',409);
  mail.imapFolder=imapMailbox(mail.imapFolder);
  const to=validateAddresses(input.to,true),cc=validateAddresses(input.cc),message=t(input.message,12000);
  requireThat(message,'Bitte die Nachricht ergänzen.');
  const subject=packet.status==='sending'?packet.subject:subjectName(packet);
  const reviewDays=packet.status==='sending'?packet.reviewDays:input.reviewDays===undefined?reviewRules(await cfg(env,'review')).days:Number(input.reviewDays);
  requireThat(packet.status==='sending'||Number.isInteger(reviewDays)&&reviewDays>=1&&reviewDays<=60,'Bitte die Prüfzeit in Werktagen angeben (1 bis 60).');
  if (packet.status==='sending') {
    requireThat(JSON.stringify([to,cc,message])===JSON.stringify([packet.to,packet.cc,packet.message]),'Für eine Versandwiederholung bitte dieselben Versanddaten verwenden.',409);
  } else {
    Object.assign(packet,{to,cc,message,subject,reviewDays,reviewDue:addWorkdays(today(),reviewDays),delivery:{messageIds:[]}});
    await setCfg(env,'review',{...reviewRules(await cfg(env,'review')),days:reviewDays});
    event(packet,'Versand begonnen',actor);
    packet=await updateBatch(env,packet,'sending');
  }
  for (const [i,file] of packet.parts.entries()) {
    if (packet.delivery.messageIds[i]) continue;
    const legacyPart=packet.parts.length===1?'':' · Teil '+(i+1)+'/'+packet.parts.length;
    const partSubject=subject.includes('['+packet.ref+']')?subject+legacyPart:packet.parts.length>1?subject+' Teil '+(i+1)+'/'+packet.parts.length:subject;
    const result=await deliver(env,mail,{project:{id:packet.projectId,name:packet.project.name},key:packet.id+'-part-'+(i+1),to,cc,subject:partSubject,
      text:(packet.reviewDue?fillTemplate(packet.message,{frist:deDate(packet.reviewDue),tage:String(packet.reviewDays)}):packet.message)+'\n\nAufmaß-Referenz: ['+packet.ref+']',
      attachments:[await serializedFile(env,{...file,name:partName(packet,i)})]});
    requireThat(typeof result.messageId==='string','Der Maildienst hat keine Versandbestätigung geliefert.',502);
    packet.delivery.messageIds[i]=result.messageId;
    noteUnfiled(packet,result,actor);
    packet=await updateBatch(env,packet);
  }
  packet.sentAt=stamp();
  event(packet,'An Kunden versendet',actor,to.join(', '));
  return publicPacket(await updateBatch(env,packet,'sent'));
}
async function putReply(env,packet,input,actor) {
  const known=(packet.replies??[]).find(reply=>reply.id===input.id);
  if (known) return packet;
  const reply={id:input.id||crypto.randomUUID(),name:t(input.name,240),sender:t(input.sender,320),subject:t(input.subject,512),
    receivedAt:input.receivedAt||stamp(),text:t(input.text,12000),attachments:input.attachments??[]};
  const stored={...packet,replies:[...(packet.replies??[]),reply]};
  event(stored,'Rücklauf erfasst',actor,reply.name||reply.subject);
  return updateBatch(env,stored,packet.status==='sent'?'received':packet.status);
}
async function syncMailbox(env,actor) {
  const mail=await cfg(env,'mail'), invoices=await cfg(env,'invoiceMail');
  requireThat(mail.sender && mail.imapHost,'Bitte das IMAP-Postfach in den Einstellungen hinterlegen.',409);
  const pending=(await all(env,"SELECT * FROM batches WHERE state IN ('sending','sent','received','corrected','approved','billed')")).map(parse);
  const batches=pending.map(p=>({id:p.id,ref:p.ref,project:{id:p.projectId,name:p.project.name},receiptsOnly:p.status==='billed',
    messageIds:p.delivery?.messageIds?.filter(Boolean)??[],knownReplies:[...p.replies??[],...p.receipts??[]].map(reply=>reply.id)}));
  const read=async box=>{
    box.imapFolder=imapMailbox(box.imapFolder);
    return nativeMail(box)
      ?readReplies({open:openSocket,settings:box,password:await unseal(env,box.passwordSealed),batches}).catch(error=>{throw serviceError(error);})
      :bridge(env,'MAIL','/project-inbox',{mail:box,batches});
  };
  // One unreachable mailbox must not keep the other one from being read.
  const results=await Promise.allSettled([mail,...nativeMail(invoices)&&invoices.imapHost?[invoices]:[]].map(read));
  const done=results.filter(r=>r.status==='fulfilled').map(r=>r.value);
  if(!done.length) throw results[0].reason;
  const result={messages:done.flatMap(r=>(r.messages??[]).slice(0,40)),unmatched:done.reduce((n,r)=>n+(Number(r.unmatched)||0),0),
    failed:results.length-done.length};
  const allowed=new Set(batches.map(batch=>batch.id));
  let matched=0;
  for (const reply of result.messages) {
    if (!reply.id||!allowed.has(reply.packetId)) continue;
    const packet=await record(env,reply.packetId);
    if (!packet||packet.replies?.some(r=>r.id===reply.id)) continue;
    if (reply.receipt) {
      if (packet.receipts?.some(r=>r.id===reply.id)) continue;
      packet.receipts=[...packet.receipts??[],{id:reply.id,kind:reply.receipt,at:reply.receivedAt}];
      event(packet,{read:'Lesebestätigung erhalten',delivered:'Zustellung bestätigt',failed:'Zustellung fehlgeschlagen'}[reply.receipt]??'Bestätigung erhalten','Postfach',[reply.about,reply.sender].filter(Boolean).join(' · '));
      await updateBatch(env,packet);
      continue;
    }
    const attachments=[];
    for (const [i,file] of (reply.attachments??[]).slice(0,12).entries()) {
      if (typeof file.content!=='string'||file.content.length>13_500_000 || !/^\.(pdf|jpe?g|png|webp)$/i.test('.'+file.name.split('.').pop())) continue;
      const bytes=bytesFromBase64(file.content);
      const upload=new File([bytes],t(file.name,180),{type:file.type});
      if (validUpload(upload)) attachments.push(await putFile(env,'ruecklauf/'+packet.id+'/'+crypto.randomUUID()+'-'+i,upload));
    }
    await putReply(env,packet,{...reply,attachments},actor);
    matched++;
  }
  return {matched,unmatched:result.unmatched,failed:result.failed};
}
function editedLines(value, before) {
  requireThat(Array.isArray(value)&&value.length>0&&value.length<=2500,'Bitte die korrigierten Positionen prüfen.');
  return aggregate(value.map(line=>{
    requireThat(Number.isFinite(line.quantity)&&Math.abs(line.quantity)<=1e9&&Number.isSafeInteger(line.price)&&Math.abs(line.price)<=1e10,
      'Bitte Menge und Einzelpreis jeder Position prüfen.');
    const existing=before.find(r=>r.number===line.number&&r.unit===line.unit&&r.price===line.price&&r.quantity===line.quantity);
    const amount=existing?.value??Math.round(line.quantity*line.price);
    requireThat(Number.isSafeInteger(amount) && t(line.number,120) && t(line.description,1000),'Jede Position braucht Artikelnummer, Bezeichnung und einen gültigen Betrag.');
    return {number:t(line.number,120),description:t(line.description,1000),unit:t(line.unit,50),quantity:line.quantity,price:line.price,value:amount};
  }));
}
async function forwardReview(env,packet,input,actor) {
  const to=validateAddresses(input.foremanEmail||packet.project.foremanEmail,true);
  const mail=await cfg(env,'mail');
  requireThat(mail.sender,'Bitte zuerst das Versandpostfach hinterlegen.',409);
  const reply=packet.replies?.at(-1);
  const sendFiles=(reply?.attachments?.length?reply.attachments:packet.parts.map((file,i)=>({...file,name:partName(packet,i)}))).slice(0,15);
  const attachments=[];
  for (const file of sendFiles) attachments.push(await serializedFile(env,file));
  const message='Guten Tag,\n\nder Kunde hat für '+packet.project.name+' ein korrigiertes Aufmaß zurückgesendet. Bitte prüfen, ob die Korrektur freigegeben werden kann oder eine Nachbearbeitung nötig ist.\n\n'+(reply?.text??'')+'\n\nViele Grüße\nDaso Lüftungsbau';
  const sent=await deliver(env,mail,{project:{id:packet.projectId,name:packet.project.name},key:packet.id+'-review-'+(reply?.id??'manuell'),to,cc:validateAddresses(input.cc),
    subject:'Bitte um Freigabe · '+packet.project.name+' ['+packet.ref+']',text:message,attachments});
  requireThat(sent.messageId,'Der Maildienst hat keine Freigabe-Anfrage bestätigt.',502);
  packet.reviewForwardedAt=stamp();
  noteUnfiled(packet,sent,actor);
  event(packet,'Freigabe beim Obermonteur angefragt',actor,to.join(', '));
  return updateBatch(env,packet);
}
// The customer let both periods pass: the Aufmaß counts as accepted and every signature field says so.
async function expireReview(env,packet,actor,now=today()) {
  requireThat(packet.status==='sent'&&!packet.replies?.length,'Das geht nur, solange kein Rücklauf vorliegt.',409);
  if (packet.reviewDue) {
    requireThat(packet.reviewReminder,'Bitte zuerst die Erinnerung mit Nachfrist senden.',409);
    requireThat(packet.reviewReminder.until<now,'Die Nachfrist läuft noch bis '+deDate(packet.reviewReminder.until)+'.',409);
  }
  const originals=[];
  for (const file of packet.parts) {
    const object=await env.BUCKET.get(file.key);
    requireThat(object,'Eine Aufmaßdatei fehlt.',404);
    originals.push(new Uint8Array(await object.arrayBuffer()));
  }
  const parts=[];
  for (const [i,bytes] of (await stampExpired(originals)).entries()) {
    const key='pakete/'+packet.id+'/fristablauf-'+i;
    await env.BUCKET.put(key,bytes,{httpMetadata:{contentType:'application/pdf'}});
    parts.push({...packet.parts[i],key,size:bytes.length});
  }
  packet.unstampedParts=packet.parts;
  packet.parts=parts;
  event(packet,'Prüfzeit überschritten',actor);
  return updateBatch(env,packet,'approved');
}
async function mergeInvoice(env,packet,input,actor) {
  const ids=[...new Set(Array.isArray(input.ids)?input.ids:[])].filter(id=>id!==packet.id);
  requireThat(packet.status==='approved'&&!packet.mergedInto&&ids.length&&ids.length<=60,'Bitte freigegebene Aufmaße auswählen.',409);
  const members=[];
  for (const id of ids) {
    const member=await record(env,id);
    requireThat(member&&member.projectId===packet.projectId&&member.status==='approved'&&!member.mergedInto&&!member.includes,
      'Nur freigegebene Aufmaße derselben Baustelle lassen sich zusammenführen.',409);
    members.push(member);
  }
  packet.includes=[...packet.includes??[],...members.map(m=>({id:m.id,ref:m.ref,fromWeek:m.fromWeek,toWeek:m.toWeek,lines:m.lines}))];
  event(packet,'Zu einer Rechnung zusammengeführt',actor,members.map(m=>m.ref).join(', '));
  for (const member of members) {
    member.mergedInto=packet.id;
    event(member,'Mit '+packet.ref+' zu einer Rechnung zusammengeführt',actor);
  }
  return (await updateBatches(env,[packet,...members].map(p=>[p,p.status])))[0];
}
async function classify(env,packet,input,actor) {
  const action=input.action;
  if (action==='historical') {
    requireThat(packet.status==='draft','Das Aufmaß wurde bereits erfasst.',409);
    packet.sentAt=stamp();
    packet.manualDispatch=true;
    event(packet,'Versand manuell dokumentiert',actor,t(input.note));
    return updateBatch(env,packet,'sent');
  }
  if (action==='undo-historical') {
    requireThat(packet.status==='sent'&&packet.manualDispatch&&!packet.replies?.length,'Der Versand kann in diesem Status nicht zurückgesetzt werden.',409);
    packet.sentAt=null;
    packet.manualDispatch=false;
    event(packet,'Manuelle Versandmarkierung zurückgenommen',actor);
    return updateBatch(env,packet,'draft');
  }
  if (action==='expired') return expireReview(env,packet,actor);
  if (action==='undo-expired') {
    requireThat(packet.status==='approved'&&packet.unstampedParts&&!packet.includes&&!packet.mergedInto,'Der Fristablauf kann nicht zurückgenommen werden.',409);
    const stamped=packet.parts;
    packet.parts=packet.unstampedParts;
    delete packet.unstampedParts;
    event(packet,'Fristablauf zurückgenommen',actor);
    const saved=await updateBatch(env,packet,'sent');
    await Promise.allSettled(stamped.map(file=>env.BUCKET.delete(file.key)));
    return saved;
  }
  if (action==='merge') return mergeInvoice(env,packet,input,actor);
  if (action==='unmerge') {
    requireThat(packet.status==='approved'&&packet.includes,'Diese Zusammenführung kann nicht aufgehoben werden.',409);
    for (const item of packet.includes) {
      const member=await record(env,item.id);
      if (!member) continue;
      delete member.mergedInto;
      await updateBatch(env,member);
    }
    delete packet.includes;
    event(packet,'Zusammenführung aufgehoben',actor);
    return updateBatch(env,packet);
  }
  requireThat(!packet.mergedInto,'Dieses Aufmaß gehört zu einer gemeinsamen Rechnung. Bitte dort die Zusammenführung aufheben.',409);
  if (action==='reopen-correction') {
    requireThat(!packet.includes,'Bitte zuerst die Zusammenführung aufheben.',409);
    requireThat(packet.status==='approved','Bitte zuerst eine vorhandene Abrechnungsmarkierung zurücknehmen.',409);
    event(packet,'Korrektur erneut geöffnet',actor);
    return updateBatch(env,packet,'corrected');
  }
  if (action==='approved' || action==='corrected') {
    requireThat(['sent','received','corrected'].includes(packet.status),'Bitte zuerst den Kundenversand dokumentieren.',409);
    requireThat(packet.status!=='corrected' || action!=='approved','Bitte die bearbeiteten Positionen nach der Freigabe übernehmen.');
    event(packet,action==='approved'?'Ohne Korrektur bestätigt':'Mit Korrektur zurück',actor,t(input.note));
    if(action==='corrected' && packet.status!=='corrected') packet.reviewForwardedAt=null;
    const saved=await updateBatch(env,packet,action);
    if (action==='corrected'&&!saved.reviewForwardedAt&&mailReady(env,await cfg(env,'mail'))&&(input.foremanEmail||saved.project.foremanEmail)) {
      try {return await forwardReview(env,saved,input,actor);} catch (error) {return {...saved,forwardError:error.message};}
    }
    return saved;
  }
  if (action==='forward') {
    requireThat(packet.status==='corrected','Eine Freigabe-Anfrage ist bei einem korrigierten Rücklauf möglich.',409);
    return forwardReview(env,packet,input,actor);
  }
  if (action==='save-correction' || action==='accept-correction') {
    requireThat(packet.status==='corrected','Bitte den Rücklauf zuerst als korrigiert kennzeichnen.',409);
    packet.correctedLines=editedLines(input.lines,packet.correctedLines??packet.lines);
    if (action==='accept-correction') {
      requireThat(t(input.note),'Bitte vermerken, wer die Korrektur freigegeben hat.');
      packet.originalLines??=packet.lines;
      packet.lines=packet.correctedLines;
      event(packet,'Korrigierte Aufmaßwerte freigegeben',actor,t(input.note));
      return updateBatch(env,packet,'approved');
    }
    event(packet,'Korrekturpositionen gespeichert',actor);
    return updateBatch(env,packet);
  }
  if (action==='billed' || action==='unbill') {
    requireThat(packet.status===(action==='billed'?'approved':'billed'),'Der Status des Aufmaßes passt nicht zur Aktion.',409);
    const reference=t(input.note,150);
    requireThat(action==='unbill'||reference,'Bitte die Rechnungsnummer eintragen.');
    requireThat(action!=='unbill'||!packet.invoice?.entries?.some(entry=>!entry.voidedAt),'Bitte zuerst aktive Buchungen zu dieser Rechnung stornieren.',409);
    requireThat(action!=='unbill'||!(packet.invoice?.correction||packet.invoice?.credits?.some(row=>!row.voidedAt)),'Bitte zuerst die Gutschriften stornieren und die Rechnungskorrektur zurücknehmen.',409);
    packet.invoice=action==='billed'?{reference,at:stamp(),date:optionalDate(input.date,'Rechnungsdatum')||today(),amount:optionalAmount(input.amount)}:null;
    event(packet,action==='billed'?'Abrechnung dokumentiert':'Abrechnungsmarkierung zurückgenommen',actor,reference);
    const next=action==='billed'?'billed':'approved', changed=[[packet,next]];
    for (const item of packet.includes??[]) {
      const member=await record(env,item.id);
      if (!member) continue;
      event(member,action==='billed'?'Mit gemeinsamer Rechnung abgerechnet':'Abrechnungsmarkierung zurückgenommen',actor,reference);
      changed.push([member,next]);
    }
    return (await updateBatches(env,changed))[0];
  }
  throw new UserError('Die Aktion ist unbekannt.');
}
async function bookInvoice(env,packet,input,actor) {
  requireThat(packet.status==='billed'&&packet.invoice,'Bitte zuerst die ausgestellte Rechnung erfassen.',409);
  const invoice=packet.invoice, net=sum(invoiceLines(packet));
  const entries=invoice.entries??=[];
  if(input.action==='details') {
    const reference=t(input.reference,150), day=optionalDate(input.date,'Rechnungsdatum'), amount=optionalAmount(input.amount);
    requireThat(reference&&day,'Bitte Rechnungsnummer und Rechnungsdatum eingeben.');
    const next=invoiceAccount({...invoice,amount},net);
    requireThat(next.open>=0||!entries.some(entry=>!entry.voidedAt),'Der Rechnungsbetrag unterschreitet die vorhandenen Buchungen.',409);
    Object.assign(invoice,{reference,date:day,amount});
    event(packet,'Rechnungsdaten geändert',actor,reference);
  } else if(input.action==='void') {
    const entry=entries.find(row=>row.id===input.id&&!row.voidedAt);
    requireThat(entry,'Diese Buchung ist bereits storniert oder nicht vorhanden.',409);
    const next={...invoice,entries:entries.filter(row=>row!==entry)};
    requireThat(invoiceAccount(next,net).held>=0,'Bitte zuerst die zugehörige Auszahlung der Sicherheit stornieren.',409);
    Object.assign(entry,{voidedAt:stamp(),voidedBy:actor});
    event(packet,entryLabels[entry.type]+' storniert',actor,euro(entry.amount)+' · '+entry.date);
  } else {
    const type=input.type;
    requireThat(input.action==='book'&&Object.hasOwn(entryLabels,type),'Bitte eine Buchungsart auswählen.');
    requireThat(typeof input.id==='string'&&/^[a-f0-9-]{36}$/.test(input.id),'Ungültige Buchungskennung.');
    if(entries.some(row=>row.id===input.id)) return packet;
    const account=invoiceAccount(invoice,net), amount=euroCents(input.amount);
    const day=optionalDate(input.date,'Buchungsdatum'), note=t(input.note,500);
    requireThat(day&&day<=today(),'Bitte ein Buchungsdatum bis einschließlich heute eingeben.');
    requireThat(Number.isSafeInteger(amount)&&amount>0,'Bitte einen positiven Betrag eingeben.');
    requireThat(amount<=(type==='release'?account.held:account.open),
      type==='release'?'Der Betrag übersteigt die offene Sicherheit.':'Der Betrag übersteigt den offenen Rechnungsbetrag.');
    requireThat(type!=='shortfall'||note,'Bitte den Fehlbetrag kurz begründen.');
    entries.push({id:input.id,type,amount,date:day,note,actor,at:stamp()});
    event(packet,entryLabels[type]+' erfasst',actor,euro(amount)+' · '+day+(note?' · '+note:''));
  }
  return updateBatch(env,packet);
}
// Open invoices with their dunning stage, plus Aufmaße that went out but are not invoiced yet.
export async function openItems(env,now=today()) {
  const [rows,projects,saved]=await Promise.all([
    all(env,"SELECT * FROM batches WHERE state IN ('billed','sent','received','corrected','approved') ORDER BY created_at"),
    projectsFor(env).then(r=>new Map(r.projects.map(project=>[project.id,project]))).catch(()=>new Map()),
    cfg(env,'dunning')
  ]);
  const rules=dunningRules(saved);
  const packets=rows.map(parse), {items,pending}=buildOpenItems(packets,projects,rules,now);
  const reviews=overdueReviews(packets,now).map(item=>({...item,customer:projects.get(packets.find(r=>r.id===item.id).projectId)?.customer||''}));
  return {rules,today:now,labels:stageLabels,items,pending,reviews};
}
async function sendDunning(env,packet,input,actor) {
  requireThat(packet.status==='billed'&&packet.invoice,'Zu diesem Aufmaß gibt es keine Rechnung.',409);
  const item=(await openItems(env)).items.find(row=>row.id===packet.id);
  requireThat(item,'Diese Rechnung ist nicht offen.',409);
  requireThat(item.next&&item.next===input.stage,'Diese Stufe ist nicht fällig oder wurde bereits gesendet.',409);
  const mail=await invoiceBox(env);
  requireThat(mailReady(env,mail)&&mail.sender,'Bitte zuerst Absender und Versand in den Einstellungen einrichten.',409);
  const to=validateAddresses(input.to||item.invoiceTo,true);
  const subject='Daso Lüftungsbau GmbH - '+stageLabels[item.next]+' Rechnung '+(item.reference||item.project);
  const result=await deliver(env,mail,{project:{id:packet.projectId,name:packet.project.name},key:packet.id+'-dunning-'+item.next,to,cc:[],subject,text:fillText(dunningTexts(await cfg(env,'dunningText'))[item.next],{projekt:item.project,rechnung:item.reference||'',betrag:euro(item.open),faellig:item.dueDate,frist:deDate(letterDeadline(today()))}),attachments:[]});
  requireThat(typeof result.messageId==='string','Der Maildienst hat keine Versandbestätigung geliefert.',502);
  noteUnfiled(packet,result,actor);
  packet.invoice.dunning=[...(packet.invoice.dunning??[]),{stage:item.next,at:stamp(),actor,to}];
  event(packet,stageLabels[item.next]+' versendet',actor,to.join(', '));
  return updateBatch(env,packet);
}
// One reminder per Aufmaß: the customer gets a further period, after that the Aufmaß is billed without a signature.
async function sendReviewReminder(env,packet,actor,now=today()) {
  requireThat(overdueReviews([packet],now).length,'Für dieses Aufmaß ist keine Erinnerung fällig.',409);
  const mail=await cfg(env,'mail');
  requireThat(mailReady(env,mail)&&mail.sender,'Bitte zuerst Absender und Versand in den Einstellungen einrichten.',409);
  const rules=reviewRules(await cfg(env,'review')), until=addWorkdays(now,rules.extraDays);
  const short=week=>'KW'+week.slice(-2)+'/'+week.slice(2,4);
  const text=fillTemplate((await reviewTemplates(env)).reminder,{zeitraum:short(packet.fromWeek)+(packet.toWeek&&packet.toWeek!==packet.fromWeek?' bis '+short(packet.toWeek):''),
    projekt:packet.project.name,gesendet:deDate(packet.sentAt),frist:deDate(packet.reviewDue),neuefrist:deDate(until)});
  const base=packet.subject||subjectName(packet), subject='Erinnerung: '+base+(base.includes('['+packet.ref+']')?'':' ['+packet.ref+']');
  const attachments=[];
  for (const [i,file] of packet.parts.entries()) attachments.push(await serializedFile(env,{...file,name:partName(packet,i)}));
  const result=await deliver(env,mail,{project:{id:packet.projectId,name:packet.project.name},key:packet.id+'-review-reminder',to:packet.to,cc:packet.cc??[],subject,
    text:text+'\n\nAufmaß-Referenz: ['+packet.ref+']',attachments});
  requireThat(typeof result.messageId==='string','Der Maildienst hat keine Versandbestätigung geliefert.',502);
  noteUnfiled(packet,result,actor);
  packet.reviewReminder={at:stamp(),actor,to:packet.to,until};
  event(packet,'Erinnerung an Rücklauf versendet',actor,'weitere Frist bis '+deDate(until));
  return updateBatch(env,packet);
}
async function autoDunning(env,now=today()) {
  if (onWorkday(now)!==now) return;
  const {items,rules}=await openItems(env);
  for (const item of items.filter(row=>row.next&&rules.auto[row.next]&&row.invoiceTo&&dunningFresh(row,rules)).slice(0,20)) await sendDunning(env,await record(env,item.id),{stage:item.next},'Automatik').catch(()=>{});
}
async function autoReminders(env) {
  const rows=(await all(env,"SELECT * FROM batches WHERE state='sent'")).map(parse);
  for (const item of overdueReviews(rows,today())) await sendReviewReminder(env,await record(env,item.id),'Automatik').catch(()=>{});
}
async function closingData(env,projectId) {
  const [batches,marks,draft]=await Promise.all([
    all(env,'SELECT * FROM batches WHERE project_id=? ORDER BY created_at',projectId),
    all(env,"SELECT report_id,lines FROM report_marks WHERE project_id=? AND state='billed' ORDER BY updated_at",projectId),
    cfg(env,'schlussrechnung:'+projectId)
  ]);
  const packets=batches.map(parse), included=packets.filter(packet=>['approved','billed'].includes(packet.status));
  requireThat(included.length,'Für dieses Projekt liegt noch kein freigegebenes Aufmaß vor.',404);
  const lines=aggregate([...included.flatMap(packet=>[...packet.lines,...creditLines(packet)]),...marks.flatMap(row=>JSON.parse(row.lines))]);
  const batchesView=included.map(packet=>{
    const net=sum(packet.lines);
    const period=weekLabel(packet.fromWeek)+(packet.fromWeek===packet.toWeek?'':' bis '+weekLabel(packet.toWeek));
    const files=packet.parts.map((_,i)=>({name:partName(packet,i),path:'/api/packets/'+packet.id+'/parts/'+i}));
    const proofs=(packet.replies??[]).flatMap(reply=>realFiles(reply.attachments).map(attachment=>({name:attachment.name,path:'/api/packets/'+packet.id+'/replies/'+encodeURIComponent(reply.id)+'/'+attachment.index})));
    return {id:packet.id,period,net,ref:packet.ref,files,proofs,
      invoice:packet.invoice?{reference:packet.invoice.reference,date:packet.invoice.date??packet.invoice.at.slice(0,10),
        amountConfirmed:packet.invoice.amount!=null,...invoiceAccount(packet.invoice,sum(invoiceLines(packet)))}:null};
  });
  const totals={amount:0,paid:0,discount:0,credit:0,held:0,open:0};
  for(const batch of batchesView) if(batch.invoice) for(const key of Object.keys(totals)) totals[key]+=batch.invoice[key];
  const additions=new Set(String(draft.additions??'').split(/[\n;,]+/).map(value=>value.trim()).filter(Boolean));
  const order=new Map(String(draft.positionOrder??'').split(/[\n;,]+/).map(value=>value.trim()).filter(Boolean).map((value,i)=>[value,i]));
  lines.sort((a,b)=>(order.get(a.number)??Infinity)-(order.get(b.number)??Infinity));
  return {project:included.at(-1).project,draft,lines:lines.map(line=>({...line,addition:additions.has(line.number)})),net:sum(lines),
    totals,batches:batchesView,manualReports:marks.length,pending:packets.length-included.length};
}
function mailSettings(input) {
  const mail={};
  for(const key of ['sender','senderName','imapHost','imapUser','imapSecurity','imapFolder','smtpHost','smtpUser','smtpSecurity']) mail[key]=t(input[key],180);
  mail.imapFolder=imapMailbox(mail.imapFolder);
  const hostname=/^[a-z0-9][a-z0-9.-]*$/i;
  requireThat((!mail.sender||validAddress(mail.sender))&&[mail.imapHost,mail.smtpHost].filter(Boolean).every(v=>hostname.test(v)),'Bitte Postfach und Servernamen prüfen.');
  for (const field of ['imapPort']) {
    mail[field]=Number(input[field]);
    requireThat(Number.isInteger(mail[field])&&mail[field]>0&&mail[field]<=65535,'Bitte gültige Mailserver-Ports eingeben.');
  }
  requireThat(['tls','starttls'].includes(mail.imapSecurity),'Bitte eine TLS-Option auswählen.');
  if (mail.smtpHost) {
    mail.smtpPort=Number(input.smtpPort);
    requireThat(Number.isInteger(mail.smtpPort)&&mail.smtpPort>0&&mail.smtpPort<=65535&&['tls','starttls'].includes(mail.smtpSecurity),'Bitte den SMTP-Port und die Verschlüsselung prüfen.');
  }
  return mail;
}
async function fileObject(env,meta,download) {
  requireThat(meta,'Datei nicht gefunden.',404);
  const object=await env.BUCKET.get(meta.key);
  requireThat(object,'Datei ist nicht verfügbar.',404);
  return documentResponse(object.body,meta.name,meta.type||'application/pdf',download);
}
const ocrLimit=14_000_000;
// The sum of a position can be set by hand, for example when only part of its price was cut.
const rowValue=row=>Number.isSafeInteger(row.value)?row.value:Math.round(row.quantity*row.price);
const validRow=row=>Number.isFinite(row.quantity)&&row.quantity>=0&&Number.isSafeInteger(row.price)&&row.price>=0&&(row.value===undefined||Number.isSafeInteger(row.value)&&row.value>=0);
// A credit note is read by the AI, checked by a person and only then booked: it lowers the open amount and the cumulated quantities.
async function readCreditFiles(env,files) {
  const vision=await cfg(env,'vision'), key=vision.keys?.[vision.provider];
  requireThat(key,'Der Lesedienst ist noch nicht eingerichtet (Einstellungen).',409);
  const settings={provider:vision.provider,key:await unseal(env,key),model:vision.model,baseUrl:vision.baseUrl}, results=[];
  for (const file of files) {
    requireThat(file.size<=ocrLimit,'„'+file.name+'“ ist für den Lesedienst zu groß (höchstens 14 MB).');
    const attachment={name:file.name,type:fileType(file),content:base64(new Uint8Array(await file.arrayBuffer()))};
    results.push(await readCreditDocument(settings,{attachment}).catch(error=>{throw serviceError(error);}));
  }
  const first=results.find(row=>row.number)??results[0];
  const lines=results.flatMap(row=>row.lines??[]).filter(line=>Number.isFinite(line.quantity)&&Number.isSafeInteger(line.price)&&isCreditPosition(line)).slice(0,300)
    .map(line=>({number:t(line.number,40),description:t(line.description,300),unit:t(line.unit,20),quantity:Math.abs(line.quantity),price:Math.abs(line.price)}));
  return {number:t(first.number,60),date:/^\d{4}-\d{2}-\d{2}$/.test(first.date)?first.date:'',reference:t(first.reference,60).replace(/^(RE|Rechnung)\s+/i,''),
    total:Number.isSafeInteger(first.total)?Math.abs(first.total):null,lines,summary:t(results.map(row=>row.summary).filter(Boolean).join(' '),1500)};
}
async function saveCredit(env,request,actor) {
  const form=await request.formData(), packet=await record(env,t(form.get('packetId'),60));
  requireThat(packet?.status==='billed'&&packet.invoice&&!packet.mergedInto,'Bitte die Rechnung auswählen, zu der die Gutschrift gehört.',409);
  const credits=packet.invoice.credits??=[], replaceId=t(form.get('replaceId'),60);
  const replaced=replaceId?credits.find(row=>row.id===replaceId&&!row.voidedAt):null;
  requireThat(!replaceId||replaced,'Diese Gutschrift wurde inzwischen geändert.',409);
  const files=form.getAll('files');
  if(files.length||!replaced) checkUploads(files,{max:5});
  const number=t(form.get('number'),60), day=optionalDate(form.get('date'),'Gutschriftsdatum'), amount=euroCents(form.get('amount')), note=t(form.get('note'),500);
  requireThat(number&&day,'Bitte Gutschriftnummer und Datum eingeben.');
  requireThat(Number.isSafeInteger(amount)&&amount>0,'Bitte den Gutschriftsbetrag in Euro eingeben.');
  let lines;
  try {lines=JSON.parse(String(form.get('lines')||'[]'));} catch {lines=null;}
  requireThat(Array.isArray(lines)&&lines.length<=300,'Die Positionen sind ungültig.');
  lines=lines.map(line=>({number:t(line.number,40),description:t(line.description,300),unit:t(line.unit,20),quantity:Number(line.quantity),price:Number(line.price),value:line.value}));
  requireThat(lines.every(line=>line.number&&validRow(line)&&(line.quantity>0||line.value>0)),'Jede Position braucht Nummer, Menge und Einzelpreis.');
  // Unit and wording come from the invoiced position, so the cumulation nets against the same row.
  const invoiced=new Map(invoiceLines(packet).map(line=>[line.number,line]));
  lines=lines.map(line=>({...line,unit:invoiced.get(line.number)?.unit??line.unit,description:invoiced.get(line.number)?.description??line.description,value:rowValue(line)}));
  requireThat(!lines.length||Math.abs(sum(lines)-amount)<=lines.length,'Die Positionen ergeben '+euro(sum(lines))+', die Gutschrift lautet auf '+euro(amount)+'. Bitte angleichen.',409);
  requireThat(!credits.some(row=>!row.voidedAt&&row!==replaced&&row.number===number),'Diese Gutschrift ist zu dieser Rechnung schon erfasst.',409);
  const stored=files.length?[]:replaced.files;
  for (const file of files) stored.push(await putFile(env,'gutschriften/'+packet.id+'/'+crypto.randomUUID(),file));
  if(replaced) Object.assign(replaced,{voidedAt:stamp(),voidedBy:actor,replaced:true});
  credits.push({id:crypto.randomUUID(),number,date:day,amount,note,lines,files:stored,actor,at:stamp()});
  event(packet,replaced?'Gutschrift bearbeitet':'Gutschrift erfasst',actor,number+' · '+euro(amount)+(lines.length?' · '+lines.length+' Positionen':'')+(note?' · '+note:''));
  return updateBatch(env,packet);
}
// Our own corrected invoice is compared with the positions billed so far; the difference feeds the cumulation.
async function correctInvoice(env,packet,request,actor) {
  requireThat(packet.status==='billed'&&packet.invoice&&!packet.mergedInto,'Bitte zuerst die ausgestellte Rechnung erfassen.',409);
  const form=await request.formData(), files=form.getAll('files'), amount=euroCents(form.get('total'));
  if(files.length||!form.get('lines')) checkUploads(files,{max:1});
  requireThat(Number.isSafeInteger(amount)&&amount>0,'Bitte die neue Rechnungssumme netto in Euro eingeben.');
  const before=invoiceLines(packet);
  let after, summary='';
  if(form.get('lines')) {
    let rows;
    try {rows=JSON.parse(String(form.get('lines')));} catch {rows=null;}
    requireThat(Array.isArray(rows)&&rows.length>=before.length&&rows.length<=300&&rows.every(validRow),'Die Positionen sind ungültig.');
    // Rows past the invoiced ones are positions picked from the LV.
    after=rows.map((row,i)=>{
      const base=before[i]??{number:t(row.number,40),description:t(row.description,300),unit:t(row.unit,20)};
      requireThat(base.number,'Jede Position braucht eine Nummer.');
      const value=rowValue(row);
      return before[i]&&row.quantity===base.quantity&&row.price===base.price&&(row.value===undefined||value===base.value)?base:{...base,quantity:row.quantity,price:row.price,value};
    }).filter((line,i)=>i<before.length||line.value>0||line.quantity>0);
  } else {
    requireThat(files[0].size<=ocrLimit,'Der Scan ist für den Lesedienst zu groß (höchstens 14 MB).');
    const vision=await cfg(env,'vision'), key=vision.keys?.[vision.provider];
    requireThat(key,'Der Lesedienst ist noch nicht eingerichtet (Einstellungen).',409);
    const attachment={name:files[0].name,type:fileType(files[0]),content:base64(new Uint8Array(await files[0].arrayBuffer()))};
    const read=await readDocument({provider:vision.provider,key:await unseal(env,key),model:vision.model,baseUrl:vision.baseUrl},
      {attachment,positions:before.map((line,index)=>({index,number:line.number,description:line.description,unit:line.unit,quantity:line.quantity,price:line.price}))}).catch(error=>{throw serviceError(error);});
    const found=new Map((read.proposals??[]).map(row=>[row.index,row]));
    after=before.map((line,i)=>({...line,quantity:Number.isFinite(found.get(i)?.quantity)?found.get(i).quantity:line.quantity,price:Number.isSafeInteger(found.get(i)?.price)?found.get(i).price:line.price}));
    summary=t(read.summary,1500);
  }
  // A scan is only a proposal; nothing is booked before someone has checked the positions.
  if(!form.get('lines')) return {applied:false,summary,total:amount,lines:after.map((line,i)=>line.quantity===before[i].quantity&&line.price===before[i].price?line:{...line,value:rowValue({quantity:line.quantity,price:line.price})})};
  const changed=after.map((line,i)=>line!==before[i]);
  requireThat(Math.abs(sum(after)-amount)<=after.length,'Die Positionen ergeben '+euro(sum(after))+', eingegeben ist '+euro(amount)+'. Bitte angleichen.',409);
  const old=packet.invoice.correction, stored=files.length?[await putFile(env,'korrekturen/'+packet.id+'/'+crypto.randomUUID(),files[0])]:old?.files??[];
  const previousAmount=old?old.previousAmount:packet.invoice.amount;
  packet.invoice.correction={at:stamp(),actor,previousAmount,removed:before.filter((_,i)=>changed[i]),added:after.filter((_,i)=>changed[i]),lines:after,files:stored};
  packet.invoice.amount=amount;
  event(packet,'Rechnung korrigiert',actor,euro(amount)+' · '+changed.filter(Boolean).length+' Positionen geändert');
  return {applied:true,packet:publicPacket(await updateBatch(env,packet))};
}
function undoCorrection(env,packet,actor) {
  const correction=packet.invoice?.correction;
  requireThat(correction,'Zu dieser Rechnung gibt es keine Korrektur.',409);
  packet.invoice.amount=correction.previousAmount;
  delete packet.invoice.correction;
  event(packet,'Rechnungskorrektur zurückgenommen',actor);
  return updateBatch(env,packet);
}
// The invoice PDF comes from the accounting program; the tool only sends and keeps it.
async function sendInvoice(env,packet,request,actor) {
  requireThat(packet.status==='billed'&&packet.invoice&&!packet.mergedInto,'Bitte zuerst die ausgestellte Rechnung erfassen.',409);
  const form=await request.formData(), upload=form.get('file'), invoice=packet.invoice;
  const mail=await invoiceBox(env);
  requireThat(mailReady(env,mail)&&mail.sender,'Bitte zuerst Absender und Versand in den Einstellungen einrichten.',409);
  const to=validateAddresses(String(form.get('to')??''),true);
  let file=invoice.files?.at(-1);
  if(upload instanceof File&&upload.size) {
    checkUploads([upload],{images:false});
    file={...await putFile(env,'rechnungen/'+packet.id+'/'+crypto.randomUUID(),upload),id:crypto.randomUUID()};
    invoice.files=[...invoice.files??[],file];
  }
  requireThat(file,'Bitte die Rechnung als PDF auswählen.');
  const subject='Daso Lüftungsbau GmbH - Rechnung '+invoice.reference+' '+packet.project.name;
  const text=fillTemplate(t(form.get('message'),4000)||invoiceText(await cfg(env,'invoiceText')),{rechnung:invoice.reference,projekt:packet.project.name});
  const sent=invoice.sent??[];
  const result=await deliver(env,mail,{key:packet.id+'-invoice-'+file.id+'-'+sent.length,to,cc:[],subject,text,attachments:[await serializedFile(env,file)],project:{id:packet.projectId,name:packet.project.name}});
  requireThat(typeof result.messageId==='string','Der Maildienst hat keine Versandbestätigung geliefert.',502);
  noteUnfiled(packet,result,actor);
  invoice.sent=[...sent,{at:stamp(),actor,to,file:file.name}];
  event(packet,'Rechnung versendet',actor,to.join(', '));
  return updateBatch(env,packet);
}
function voidCredit(env,packet,input,actor) {
  const credit=packet.invoice?.credits?.find(row=>row.id===input.id&&!row.voidedAt);
  requireThat(credit,'Diese Gutschrift ist bereits storniert oder nicht vorhanden.',409);
  Object.assign(credit,{voidedAt:stamp(),voidedBy:actor});
  event(packet,'Gutschrift storniert',actor,credit.number);
  return updateBatch(env,packet);
}
async function ocrReply(env,packet,input) {
  const reply=packet.replies?.find(r=>r.id===input.replyId);
  const attachment=reply?.attachments?.[Number(input.index)];
  requireThat(attachment,'Bitte eine Datei im Rücklauf auswählen.');
  const pdf=attachment.type==='application/pdf'||/\.pdf$/i.test(attachment.name||'');
  requireThat(attachment.size<=(pdf?30_000_000:ocrLimit),'Bitte für die Texterkennung eine Datei bis '+(pdf?30:14)+' MB verwenden.');
  const rows=packet.correctedLines??packet.lines;
  const vision=await cfg(env,'vision'), key=vision.keys?.[vision.provider];
  const positions=rows.map((row,index)=>({index,number:row.number,description:row.description,unit:row.unit,quantity:row.quantity,price:row.price}));
  const read=async file=>{
    const request={attachment:file,positions};
    return key
      ?readDocument({provider:vision.provider,key:await unseal(env,key),model:vision.model,baseUrl:vision.baseUrl},request).catch(error=>{throw serviceError(error);})
      :bridge(env,'OCR','/read',request);
  };
  // A big scan goes to the reader in PDF parts that stay under its size limit; the first suggestion per position wins.
  const whole=await serializedFile(env,attachment);
  const files=attachment.size<=ocrLimit?[whole]:(await splitPdf(bytesFromBase64(whole.content),ocrLimit-500_000)).map((bytes,i)=>({name:'teil-'+(i+1)+'.pdf',type:'application/pdf',content:base64(bytes)}));
  const results=[];
  for (const file of files) results.push(await read(file));
  const proposals=new Map();
  for (const item of results.flatMap(result=>Array.isArray(result.proposals)?result.proposals:[])) if(!proposals.has(item.index)||(proposals.get(item.index).quantity==null&&item.quantity!=null)) proposals.set(item.index,item);
  return {summary:t(results.map(result=>result.summary).filter(Boolean).join(' '),2500),proposals:[...proposals.values()].slice(0,300).filter(p=>
    Number.isInteger(p.index)&&p.index>=0&&p.index<rows.length).map(p=>({index:p.index,quantity:Number.isFinite(p.quantity)?p.quantity:null,
      price:Number.isSafeInteger(p.price)?p.price:null,evidence:t(p.evidence,600),confidence:t(p.confidence,30)}))};
}
async function saveMail(env,input,name='mail') {
  // An emptied invoice mailbox falls back to the one for Aufmaße.
  if (name==='invoiceMail'&&!t(input.sender)) return setCfg(env,name,{});
  const previous=await cfg(env,name), next=mailSettings(input), password=String(input.password??'');
  if (password) next.passwordSealed=await seal(env,password).catch(error=>{throw serviceError(error);});
  else if (previous.passwordSealed) next.passwordSealed=previous.passwordSealed;
  // A half-filled invoice mailbox would block every invoice and dunning letter.
  requireThat(name!=='invoiceMail'||nativeMail(next),'Bitte SMTP-Server und Passwort für das Rechnungspostfach eingeben.');
  await setCfg(env,name,next);
}
async function saveVision(env,input) {
  const previous=await cfg(env,'vision'), keys={...previous.keys};
  requireThat(input.provider in PROVIDERS,'Bitte einen Anbieter auswählen.');
  for (const name of Object.keys(PROVIDERS)) {
    const value=String(input.keys?.[name]??'').trim();
    if (input.remove?.includes(name)) delete keys[name];
    else if (value) keys[name]=await seal(env,value).catch(error=>{throw serviceError(error);});
  }
  const baseUrl=t(input.baseUrl,300);
  requireThat(!baseUrl||/^https:\/\/[^\s]+$/.test(baseUrl),'Die Adresse des Anbieters muss mit https:// beginnen.');
  await setCfg(env,'vision',{provider:input.provider,model:t(input.model,80),baseUrl,keys});
}
const visionView=vision=>({provider:vision.provider||'anthropic',model:vision.model||'',baseUrl:vision.baseUrl||'',keysSet:Object.fromEntries(Object.keys(PROVIDERS).map(id=>[id,!!vision.keys?.[id]]))});
async function visionModels(env,input) {
  const vision=await cfg(env,'vision');
  requireThat(input.provider in PROVIDERS,'Bitte einen Anbieter auswählen.');
  const typed=String(input.key??'').trim(), stored=vision.keys?.[input.provider];
  const key=typed||(stored?await unseal(env,stored).catch(error=>{throw serviceError(error);}):'');
  return {models:await listModels({provider:input.provider,key,baseUrl:t(input.baseUrl,300)}).catch(error=>{throw serviceError(error);})};
}
// The other tools use the AI access stored here, over a service binding. Errors travel as data.
export function documentAi(env) {
  const answer=async work=>{try{return {data:await work()};}catch(error){return {error:error.userMessage||(error instanceof UserError?error.message:'Der Lesedienst ist gerade nicht erreichbar.')};}};
  const view=async()=>({providers:PROVIDERS,vision:visionView(await cfg(env,'vision'))});
  return {
    settings:()=>answer(view),
    save:input=>answer(async()=>{await saveVision(env,input);return view();}),
    models:input=>answer(()=>visionModels(env,input)),
    read:request=>answer(async()=>{
      const vision=await cfg(env,'vision'), stored=vision.keys?.[vision.provider];
      requireThat(stored,'Der Lesedienst ist noch nicht eingerichtet (Einstellungen, KI).');
      return askModel({provider:vision.provider,key:await unseal(env,stored),model:vision.model,baseUrl:vision.baseUrl},request);
    })
  };
}
async function settingsView(env) {
  const {passwordSealed,...mail}=await cfg(env,'mail'), vision=await cfg(env,'vision'), full={...mail,passwordSealed};
  const {passwordSealed:invoiceSealed,...invoiceMail}=await cfg(env,'invoiceMail');
  return {review:reviewRules(await cfg(env,'review')),reviewTexts:reviewTexts(await cfg(env,'reviewText')),dunning:dunningRules(await cfg(env,'dunning')),dunningTexts:dunningTexts(await cfg(env,'dunningText')),mail:{...mail,passwordSet:!!passwordSealed},mailer:mailReady(env,full),
    invoiceMail:{...invoiceMail,passwordSet:!!invoiceSealed},invoiceMailer:mailReady(env,{...invoiceMail,passwordSealed:invoiceSealed}),invoiceText:invoiceText(await cfg(env,'invoiceText')),
    ocr:!!vision.keys?.[vision.provider]||bridgeReady(env,'OCR'),providers:PROVIDERS,
    vision:visionView(vision)};
}
// Logs in to SMTP and IMAP with the saved settings without sending anything.
async function testMailbox(env,name) {
  const mail=await cfg(env,name);
  requireThat(mail.passwordSealed,'Bitte zuerst das Postfach-Passwort speichern.',409);
  const password=await unseal(env,mail.passwordSealed).catch(error=>{throw serviceError(error);}), result={};
  const step=async(name,run)=>{try{await run();result[name]='ok';}catch(error){result[name]=error.userMessage||'Verbindung nicht möglich.';}};
  if (mail.smtpHost) await step('smtp',async()=>checkSmtp(await openSocket({host:mail.smtpHost,port:mail.smtpPort,security:mail.smtpSecurity}),{security:mail.smtpSecurity,user:mail.smtpUser||mail.sender,password}));
  if (mail.imapHost) await step('imap',async()=>{
    const imap=await openImap(await openSocket({host:mail.imapHost,port:mail.imapPort,security:mail.imapSecurity}),{security:mail.imapSecurity,user:mail.imapUser||mail.sender,password});
    try {await imap.select(imapMailbox(mail.imapFolder),true);} finally {await imap.logout();}
  });
  return result;
}
async function api(request,env,actor) {
  const url=new URL(request.url), p=url.pathname, method=request.method;
  const body=()=>request.json();
  const download=url.searchParams.get('download')==='1';
  if (p==='/api/open-items'&&method==='GET') return json(await openItems(env));
  if (p==='/api/settings'&&method==='GET') return json(await settingsView(env));
  if (p==='/api/settings/test'&&method==='POST') return json(await testMailbox(env,url.searchParams.get('box')==='invoiceMail'?'invoiceMail':'mail'));
  if (p==='/api/settings/models'&&method==='POST') return json(await visionModels(env,await body()));
  if (p==='/api/settings'&&method==='PUT') {
    const input=await body();
    requireThat(['mail','invoiceMail','invoiceText','dunning','dunningText','review','reviewText','vision'].includes(input.kind),'Diese Einstellung ist unbekannt.');
    if(input.kind==='dunning') await setCfg(env,'dunning',dunningRules({...Object.fromEntries(Object.entries(input.dunning??{}).map(([key,value])=>[key,Number(value)])),auto:Object.fromEntries(['reminder','first','second'].map(stage=>[stage,input.dunning?.['auto_'+stage]==='on'||input.dunning?.['auto_'+stage]===true]))}));
    else if(input.kind==='review') await setCfg(env,'review',reviewRules({...input.review,auto:input.review?.auto===true||input.review?.auto==='on'}));
    else if(input.kind==='reviewText') await setCfg(env,'reviewText',reviewTexts(input.texts??{}));
    else if(input.kind==='dunningText') await setCfg(env,'dunningText',dunningTexts(input.texts??{}));
    else if(input.kind==='vision') await saveVision(env,input.vision??{});
    else if(input.kind==='invoiceText') await setCfg(env,'invoiceText',{invoice:invoiceText(input.texts)});
    else await saveMail(env,input.mail??{},input.kind);
    return json({ok:true});
  }
  if (p==='/api/measurements'&&method==='GET') {
    const week=url.searchParams.get('week');
    const range=requestRange({fromWeek:week??url.searchParams.get('from'),toWeek:week??url.searchParams.get('to')});
    const {projects,reportRows}=await sourceContext(env,range);
    const [busy,marks]=await Promise.all([
      all(env,'SELECT br.report_id,br.batch_id,b.state FROM batch_reports br JOIN batches b ON b.id=br.batch_id'),
      all(env,'SELECT report_id,state FROM report_marks')
    ]);
    const taken=new Map(busy.map(row=>[row.report_id,row])), marked=new Map(marks.map(row=>[row.report_id,row.state]));
    const signed=new Map((await signedFor(env)).map(item=>[item.reportId,{name:item.name,size:item.size,type:item.type}]));
    const similar=similarSheets(reportRows);
    const reports=reportRows.map(report=>({...displayReport(report),similar:similar.get(report.id)??[],batchId:taken.get(report.id)?.batch_id??null,
      batchState:taken.get(report.id)?.state??null,mark:marked.get(report.id)??null,signed:signed.get(report.id)??null}));
    return json({projects,reports,range});
  }
  if (p==='/api/report-marks'&&method==='POST') return markReports(env,await body(),actor);
  if (p==='/api/selection'&&method==='POST') return json(await makeSelection(env,await body()));
  if (p==='/api/lv'&&method==='GET') return json(await positionsFor(env,t(url.searchParams.get('projectId'),60)));
  if (p==='/api/credits/read'&&method==='POST') {
    const files=(await request.formData()).getAll('files');
    checkUploads(files,{max:5});
    return json(await readCreditFiles(env,files));
  }
  if (p==='/api/credits'&&method==='POST') return json(publicPacket(await saveCredit(env,request,actor)),201);
  // Read live so an address added in the Einteilung also shows on older invoices.
  if (p==='/api/invoice-recipients'&&method==='GET') return json(Object.fromEntries((await projectsFor(env)).projects.map(item=>[item.id,addressList(item.invoiceTo).join(', ')])));
  if (p==='/api/packets'&&method==='GET') {
    const texts=await reviewTemplates(env);
    return json((await all(env,'SELECT * FROM batches ORDER BY created_at DESC LIMIT 500')).map(parse).map(packet=>publicPacket(packet,texts)));
  }
  if (p==='/api/packets'&&method==='POST') return saveNewPacket(env,request,actor);
  if (p==='/api/signed-reports'&&method==='POST') return saveSigned(env,request,actor);
  const signedMatch=p.match(/^\/api\/signed-reports\/([^/]+)$/);
  if (signedMatch) {
    const reportId=decodeURIComponent(signedMatch[1]);
    requireThat(safeId(reportId),'Datei nicht gefunden.',404);
    const item=await cfg(env,'signed:'+reportId);
    if (method==='GET') return fileObject(env,item.key&&item,download);
    if (method==='DELETE') {
      const used=await all(env,'SELECT 1 FROM batch_reports WHERE report_id=?',reportId);
      requireThat(!used.length,'Das Aufmaß ist schon in einer Zusammenfassung enthalten.',409);
      if(item.key) await env.BUCKET.delete(item.key).catch(()=>{});
      await env.DB.prepare('DELETE FROM configuration WHERE key=?').bind('signed:'+reportId).run();
      return json({ok:true});
    }
  }
  if (p==='/api/inbox'&&method==='POST') return json(await syncMailbox(env,actor));

  const overview=p.match(/^\/api\/projects\/([^/]+)\/overview\.pdf$/);
  if(overview&&method==='GET') {
    const projectId=decodeURIComponent(overview[1]);
    requireThat(safeId(projectId),'Projekt nicht gefunden.',404);
    const data=await closingData(env,projectId);
    return documentResponse(await overviewPdf(data),'Kumulierte-Uebersicht-'+safeFilename(data.project.name)+'.pdf','application/pdf',download);
  }
  const closing=p.match(/^\/api\/projects\/([^/]+)\/closing(\.pdf)?$/);
  if(closing) {
    const projectId=decodeURIComponent(closing[1]);
    requireThat(safeId(projectId),'Projekt nicht gefunden.',404);
    const data=await closingData(env,projectId);
    if(method==='GET') return closing[2]?documentResponse(await closingPdf(data),'Schlussrechnung-Entwurf-'+safeFilename(data.project.name)+'.pdf','application/pdf',download):json(data);
    if(method==='PUT'&&!closing[2]) {
      const input=await body(), draft={};
      for(const key of ['reference','customerName','customerAddress','issuerAddress','taxId','contract','taxNote','notes','additions','positionOrder'])
        draft[key]=t(input[key],key==='positionOrder'?12000:2000);
      for(const key of ['invoiceDate','periodFrom','periodTo','completionDate','acceptanceDate']) draft[key]=optionalDate(input[key],'Datum');
      requireThat(!draft.periodFrom||!draft.periodTo||draft.periodFrom<=draft.periodTo,'Das Ende des Leistungszeitraums liegt vor dem Beginn.');
      await setCfg(env,'schlussrechnung:'+projectId,draft);
      return json(await closingData(env,projectId));
    }
  }

  // The Aufmaß export runs in the browser and needs the same records and files that tool has.
  let match=p.match(/^\/api\/aufmass\/([^/]+)$/);
  if(match&&method==='GET') {
    const id=decodeURIComponent(match[1]);
    const {raw}=await projectsFor(env), project=raw.find(item=>item.id===id);
    requireThat(project,'Projekt nicht gefunden.',404);
    const {AUFMASS}=sources(env);
    const company=await AUFMASS.prepare('SELECT data FROM records WHERE id=?').bind(COMPANY_ID).first();
    return json(withoutCosts({project,reports:await reportsFor(env,id),files:await filesFor(env,id),company:company?JSON.parse(company.data):defaultCompany()}));
  }
  if(p==='/api/files'&&method==='GET') {
    const row=await sources(env).AUFMASS.prepare("SELECT data FROM records WHERE id=? AND kind='file'").bind(url.searchParams.get('id')??'').first();
    const file=row&&JSON.parse(row.data), object=file&&await env.AUF_BUCKET.get(file.key);
    requireThat(object,'Datei nicht verfügbar.',404);
    return documentResponse(object.body,file.name,file.mime||'application/octet-stream');
  }
  match=p.match(/^\/api\/packets\/([a-f0-9-]{36})(?:\/(.*))?$/);
  if(match) {
    const packet=await record(env,match[1]), action=match[2]??'';
    requireThat(packet,'Zusammengefasstes Aufmaß nicht gefunden.',404);
    if(method==='GET'&&!action) return json(publicPacket(packet,await reviewTemplates(env)));
    if(method==='POST'&&action==='send') return json(await sendPacket(env,packet,await body(),actor));
    if(method==='POST'&&action==='status') return json(publicPacket(await classify(env,packet,await body(),actor)));
    if(method==='POST'&&action==='review-reminder') return json(publicPacket(await sendReviewReminder(env,packet,actor)));
    if(method==='POST'&&action==='dunning') return json(publicPacket(await sendDunning(env,packet,await body(),actor)));
    if(method==='POST'&&action==='payments') return json(publicPacket(await bookInvoice(env,packet,await body(),actor)));
    if(method==='POST'&&action==='ocr') return json(await ocrReply(env,packet,await body()));
    if(method==='POST'&&action==='credits/void') return json(publicPacket(await voidCredit(env,packet,await body(),actor)));
    if(method==='POST'&&action==='correction') return json(await correctInvoice(env,packet,request,actor));
    if(method==='POST'&&action==='correction/undo') return json(publicPacket(await undoCorrection(env,packet,actor)));
    if(method==='POST'&&action==='invoice-send') return json(publicPacket(await sendInvoice(env,packet,request,actor)));
    const invoiceFile=action.match(/^(invoice|correction)-files\/(\d+)$/);
    if(method==='GET'&&invoiceFile) return fileObject(env,(invoiceFile[1]==='invoice'?packet.invoice?.files:packet.invoice?.correction?.files)?.[Number(invoiceFile[2])],download);
    const creditFile=action.match(/^credits\/([\w-]+)\/(\d+)$/);
    if(method==='GET'&&creditFile) return fileObject(env,packet.invoice?.credits?.find(row=>row.id===creditFile[1])?.files?.[Number(creditFile[2])],download);
    if(method==='DELETE'&&!action) {
      requireThat(packet.status==='draft','Nur Entwürfe können aufgelöst werden.',409);
      const result=await env.DB.prepare("DELETE FROM batches WHERE id=? AND state='draft' AND revision=?").bind(packet.id,packet.revision).run();
      requireThat(result.meta.changes,'Der Status des Aufmaßes wurde inzwischen geändert.',409);
      await Promise.allSettled(packet.parts.map(file=>env.BUCKET.delete(file.key)));
      return json({ok:true});
    }
    if(method==='POST'&&action==='replies'){
      requireThat(['sent','received','corrected','approved','billed'].includes(packet.status),'Bitte zuerst den Versand dokumentieren.',409);
      const form=await request.formData(), uploads=form.getAll('files'), notes=t(form.get('note'),12000), into=t(form.get('into'),150);
      checkUploads(uploads);
      const files=[];
      try {
        for (const file of uploads) files.push(await putFile(env,'ruecklauf/'+packet.id+'/'+crypto.randomUUID(),file));
        if (into) {
          // Large returns are cut into parts in the browser and sent in several requests; the parts belong to one reply.
          const target=(packet.replies??[]).find(reply=>reply.id===into&&reply.name==='Manueller Upload');
          requireThat(target&&target.attachments.length+files.length<=80,'Der Rücklauf konnte nicht ergänzt werden.',409);
          const stored={...packet,replies:packet.replies.map(reply=>reply===target?{...reply,attachments:[...reply.attachments,...files]}:reply)};
          event(stored,'Rücklauf ergänzt',actor,files.length+' Datei(en)');
          return json(publicPacket(await updateBatch(env,stored)),201);
        }
        return json(publicPacket(await putReply(env,packet,{name:'Manueller Upload',text:notes,attachments:files},actor)),201);
      } catch(error) {await Promise.allSettled(files.map(file=>env.BUCKET.delete(file.key)));throw error;}
    }
    if(method==='GET'&&/^parts\/\d+$/.test(action)) {
      const index=Number(action.split('/')[1]), file=packet.parts[index];
      return fileObject(env,file&&{...file,name:partName(packet,index)},download);
    }
    const filePath=action.match(/^replies\/([^/]+)\/(\d+)$/);
    if(method==='GET'&&filePath) return fileObject(env,packet.replies?.find(r=>r.id===decodeURIComponent(filePath[1]))?.attachments?.[+filePath[2]],download);
    if(method==='GET'&&/^invoice\.(pdf|csv|xlsx)$/.test(action)) {
      requireThat(['approved','billed'].includes(packet.status),'Bitte zuerst den Rücklauf freigeben.',409);
      requireThat(!packet.mergedInto,'Dieses Aufmaß gehört zu einer gemeinsamen Rechnung.',409);
      const merged={...packet,...invoiceSpan(packet),lines:invoiceLines(packet)};
      const name='Rechnungsvorbereitung-'+safeFilename(packet.project.name)+'-'+merged.fromWeek;
      if(action.endsWith('csv')) return documentResponse(invoiceCsv(merged),name+'.csv','text/csv; charset=utf-8',true);
      if(action.endsWith('xlsx')) return documentResponse(invoiceXlsx(merged),name+'.xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',true);
      return documentResponse(await invoicePdf(merged),name+'.pdf','application/pdf',download);
    }
  }
  throw new UserError('Die Funktion ist nicht verfügbar.',404);
}
const CSP="default-src 'self'; img-src 'self' blob: data:; font-src 'self' blob: data:; connect-src 'self' blob:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'wasm-unsafe-eval'; base-uri 'none'; frame-ancestors 'none'";
export default {
async scheduled(event,env,ctx){
  const mail=await cfg(env,'mail');
  ctx.waitUntil((async()=>{
    if (nativeMail(mail)&&mail.imapHost) await syncMailbox(env,'Automatik').catch(()=>{});
    if (reviewRules(await cfg(env,'review')).auto&&mailReady(env,mail)) await autoReminders(env).catch(()=>{});
    if (Object.values(dunningRules(await cfg(env,'dunning')).auto).some(Boolean)&&mailReady(env,mail)) await autoDunning(env).catch(()=>{});
  })());
},
async fetch(request,env){
  const url=new URL(request.url);
  try {
    const actor=await accessEmail(request,env);
    if(!actor) return json({error:'Bitte anmelden.'},401);
    if(!await allowed(env,actor)) return json({error:'Kein Zugriff auf das Rechnungstool.'},403);
    if(request.method!=='GET') {
      const origin=request.headers.get('origin'), site=request.headers.get('sec-fetch-site');
      if(origin&&origin!==url.origin||site&&site!=='same-origin') return json({error:'Ungültiger Ursprung.'},403);
    }
    if(url.pathname.startsWith('/api/')) return await api(request,env,actor);
    const asset=await env.ASSETS.fetch(request), headers=new Headers(asset.headers);
    headers.set('Cache-Control','private, no-store');
    headers.set('X-Content-Type-Options','nosniff');
    headers.set('Content-Security-Policy',CSP);
    return new Response(asset.body,{status:asset.status,headers});
  } catch (error) {
    if (error instanceof UserError) return json({error:error.message},error.status);
    if (error instanceof SyntaxError) return json({error:'Datei oder Eingabe konnten nicht gelesen werden.'},400);
    console.error(error.message);
    return json({error:'Der Vorgang konnte nicht ausgeführt werden. Bitte erneut versuchen.'},500);
  }
}};
