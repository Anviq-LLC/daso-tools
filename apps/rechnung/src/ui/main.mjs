import '@fontsource/ibm-plex-sans/latin-400.css';
import '@fontsource/ibm-plex-sans/latin-500.css';
import '@fontsource/ibm-plex-sans/latin-600.css';
import '@fontsource/ibm-plex-sans/latin-700.css';
import './style.css';
import {assemble,cumulativePdf,pageCount,sheetLabel,signedSheetPdf,splitPdf} from '../calc/documents.mjs';
import {defaultMeasurementWeek,euro,imapMailbox,invoiceLines,invoiceSpan,measurementFilename,quantity,shiftDay,sum,today,weekLabel,weekOf,weekStart} from '../calc/model.mjs';
import {entryLabels,euroCents,invoiceAccount} from '../calc/invoice-account.mjs';
import {addWorkdays} from '../calc/review.mjs';
import {makeOverview,makePacket} from '../../../aufmass/lib/pdf.ts';
import {bundleFileName,reportBundle,reportSelectionBundle} from '../../../aufmass/lib/linked-extras.ts';

const initialWeek=defaultMeasurementWeek();
const app=document.querySelector('#app'), preview=document.querySelector('#preview');
const state={tab:'measurements',week:initialWeek,search:'',project:'',showHandled:false,loading:true,
  data:null,packets:[],invoiceTo:{},settings:null,selected:new Set(),limits:{},periods:{},focus:null,message:'',error:false,ocr:null,editRows:null,busy:false,closing:null,credit:null,creditFiles:[],correction:null};
const tabs=[['measurements','Aufmaße'],['dispatch','Versand Aufmaße'],['invoices','Rechnungsvorbereitung'],['send-invoices','Versand Rechnung'],['credits','Gutschrift'],['projects','Projekte'],['open','Offene Posten'],['settings','Einstellungen']];
const replyLimit=14_000_000;
const names={draft:'Entwurf',sending:'Versand läuft',sent:'Versendet',received:'Rücklauf prüfen',corrected:'Korrektur in Prüfung',approved:'Freigegeben',billed:'Abgerechnet'};
const typeLabel={measurement:'Aufmaß',extra:'Mehraufwand',timesheet:'Stundenaufmaß'};
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const date=v=>v?new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin'}).format(new Date(v.length===10?v+'T12:00:00Z':v)):'';
const mb=v=>(v/1e6).toLocaleString('de-DE',{maximumFractionDigits:2})+' MB';
const rangeLabel=p=>weekLabel(p.fromWeek)+(p.fromWeek===p.toWeek?'':' bis '+weekLabel(p.toWeek));
const periodLabel=p=>p.fromDate&&p.toDate?date(p.fromDate)+' bis '+date(p.toDate):rangeLabel(p);
const spanOf=list=>[list.map(r=>r.date).sort()[0]??'',list.map(r=>r.endDate).sort().at(-1)??''];
const pathFor=(p,path='')=>'/api/packets/'+p.id+(path?'/'+path:'');
const closingPath=id=>'/api/projects/'+encodeURIComponent(id)+'/closing';
const reportPath=(r,project=r.projectId)=>'/api/reports/'+encodeURIComponent(r.id)+'/pdf?project='+encodeURIComponent(project);
const canSelect=r=>!r.batchId&&!r.mark;
const btn=(label,action,classes='',extra='')=>'<button class="btn '+classes+'" type="button" data-action="'+action+'" '+extra+'>'+label+'</button>';
const link=(label,href,classes='',extra='')=>'<a class="btn '+classes+'" href="'+esc(href)+'" '+extra+'>'+label+'</a>';
const pill=(label,type='')=>'<span class="pill '+type+'">'+esc(label)+'</span>';
const empty=message=>'<div class="empty">'+esc(message)+'</div>';
const field=(label,name,value='',extra='')=>'<label>'+label+'<input name="'+name+'" value="'+esc(value)+'" '+extra+'></label>';
const fieldText=(label,name,value='',extra='')=>'<label>'+label+'<textarea name="'+name+'" '+extra+'>'+esc(value)+'</textarea></label>';
function shell(title,description,actions=''){
  return '<div class="heading"><div><h1>'+title+'</h1><p class="lead">'+description+'</p></div><div class="row">'+actions+'</div></div>';
}
function notify(message,error=false) {
  state.message=message;state.error=error;
  const box=document.querySelector('#message');
  if(box){box.className=message?'note space '+(error?'error':'success'):'hidden';box.textContent=message;}
}
async function api(path,method='GET',data) {
  const files=data instanceof FormData;
  const result=await fetch(path,{method,headers:data&&!files?{'Content-Type':'application/json'}:undefined,body:data?(files?data:JSON.stringify(data)):undefined,cache:'no-store'});
  if(!result.ok){const error=await result.json().catch(()=>({}));throw new Error(error.error||'Fehler '+result.status);}
  return result.json();
}
function showReviewDue(input) {
  const days=Number(input.value), out=input.form?.querySelector('[data-review-due]');
  if(out)out.textContent=Number.isInteger(days)&&days>=1&&days<=60?'Prüffrist bis '+date(addWorkdays(today(),days))+' (Werktage ab heute)':'';
}
function sendData(form) {return Object.fromEntries(new FormData(form));}
function kindOfAttachment(file) {return file.type?.startsWith('image/')?'image':'pdf';}
function fileRow(label,url,info='',kind='pdf',ocr='') {
  return '<div class="row spread document"><div class="row grow"><span class="file-icon">'+(kind==='pdf'?'PDF':'BILD')+'</span><span class="small truncate">'+esc(label)+(info?' · '+esc(info):'')+'</span></div><div class="row">'+
    btn('Ansehen','preview','mini','data-url="'+esc(url)+'" data-name="'+esc(label)+'" data-kind="'+kind+'"')+
    link('Download',url+(url.includes('?')?'&':'?')+'download=1','mini','download')+ocr+'</div></div>';
}
function filtered() {
  const data=state.data;
  if(!data)return [];
  const term=state.search.toLowerCase().trim();
  return data.projects.map(p=>({p,reports:data.reports.filter(r=>r.projectId===p.id&&(state.showHandled||canSelect(r)||r.batchState==='draft')&&
      (!state.project||state.project===p.id)&&(!term||[p.name,p.number,p.customer,r.team,r.area].join(' ').toLowerCase().includes(term)))
    .sort((a,b)=>b.endDate.localeCompare(a.endDate))})).filter(group=>group.reports.length);
}
function reportActions(r,p) {
  const reportAttr='data-id="'+esc(r.id)+'" data-project="'+esc(p.id)+'"';
  const path=reportPath(r);
  const label=[p.name,date(r.date)+(r.date===r.endDate?'':' bis '+date(r.endDate)),r.team,r.area].filter(Boolean).join(' · ');
  const previewAttr='data-url="'+esc(path)+'" data-name="'+esc(label)+'"';
  const files=btn('PDF ansehen','preview','mini',previewAttr)+btn('Download','report-download','mini',previewAttr);
  if(r.mark) return files+(r.mark==='sent'?btn('Als abgerechnet markieren','mark-one','mini',reportAttr+' data-mode="billed"'):'')+
    btn('Markierung zurücknehmen','mark-one','mini ghost',reportAttr+' data-mode="open"');
  if(r.batchId) return files+btn('Im Versand öffnen','open-summary','mini','data-id="'+esc(r.batchId)+'"');
  const kindOfSigned=r.signed&&/\.pdf$/i.test(r.signed.name)?'pdf':'image';
  return files+(r.signed?
    btn('Unterschriebenes ansehen','preview','mini','data-url="/api/signed-reports/'+encodeURIComponent(r.id)+'" data-name="'+esc(r.signed.name)+'" data-kind="'+kindOfSigned+'"')+
    btn('Original wieder verwenden','signed-remove','mini ghost',reportAttr):
    '<label class="btn mini file-button">Unterschriebenes hochladen<input type="file" accept=".pdf,.jpg,.jpeg,.png" data-signed="'+esc(r.id)+'" data-project="'+esc(p.id)+'"></label>');
}
function projectCard({p,reports}) {
  const open=reports.filter(canSelect), pick=open.filter(r=>state.selected.has(r.id)), total=reports.reduce((n,r)=>n+r.cents,0);
  const projectAttr='data-id="'+esc(p.id)+'"', span=spanOf(pick);
  return '<section class="panel project"><div class="project-head"><div><h2>'+esc(p.name)+'</h2><p class="small">'+esc([p.number,p.customer].filter(Boolean).join(' · '))+'</p></div><div class="row">'+
    pill(open.length+' offen',open.length?'purple':'')+'<strong>'+esc(euro(total))+'</strong>'+
    btn('Offene auswählen','pick-all','mini',projectAttr+(open.length>pick.length?'':' disabled'))+
    (pick.length?btn('Alle abwählen','clear-picks','mini',projectAttr):'')+'</div></div>'+
    '<div class="project-body report-grid">'+reports.map(r=>'<article class="report '+(state.selected.has(r.id)?'selected':'')+'"><label class="report-pick"><span class="row">'+
      '<input type="checkbox" aria-label="'+esc([typeLabel[r.kind]||'Aufmaß',date(r.date),r.team,r.area].filter(Boolean).join(' · '))+'" data-pick="'+esc(r.id)+'" data-project="'+esc(p.id)+'" '+(state.selected.has(r.id)?'checked ':'')+(canSelect(r)?'':'disabled')+'>'+
      '<span class="file-icon">PDF</span><span class="report-info"><strong class="report-title">'+esc(typeLabel[r.kind]||'Aufmaß')+'</strong><span class="small">'+esc((r.date===r.endDate?date(r.date):date(r.date)+' bis '+date(r.endDate))+(r.team?' · '+r.team:''))+'</span></span><span class="money">'+esc(euro(r.cents))+'</span></span>'+
      '<span class="small">'+esc(r.area||r.lineCount+' Positionen')+'</span><span class="tag-list">'+
      (r.mark?pill(names[r.mark],'ok'):r.batchId?pill(names[r.batchState]||'Zusammengefasst','ok'):r.signed?pill('Vorab vom Kunden unterschrieben','signed'):'')+
      (r.endDate<state.data.range.from?pill((canSelect(r)?'Offen aus ':'')+weekLabel(r.week),canSelect(r)?'warn':''):'')+
      (r.similar?.length?'<span title="'+esc('Gleicher Tag, fast gleiche Stunden wie: '+r.similar.map(s=>date(s.date)+(s.team?' · '+s.team:'')).join('; '))+'">'+pill('Mögliche Doppelerfassung','warn')+'</span>':'')+'</span></label>'+
      '<div class="row">'+reportActions(r,p)+'</div></article>').join('')+'</div>'+
    '<div class="project-foot row"><span class="small">'+pick.length+' ausgewählt · '+esc(euro(pick.reduce((n,r)=>n+r.cents,0)))+'</span>'+
    (pick.length?btn('Als versendet markieren','mark-selected','mini',projectAttr+' data-mode="sent"')+
      btn('Als abgerechnet markieren','mark-selected','mini',projectAttr+' data-mode="billed"'):'')+
    '<label>Zeitraum von<input type="date" data-period="from" data-project="'+esc(p.id)+'" value="'+esc(state.periods[p.id]?.from||span[0])+'"></label>'+
    '<label>Zeitraum bis<input type="date" data-period="to" data-project="'+esc(p.id)+'" value="'+esc(state.periods[p.id]?.to||span[1])+'"></label>'+
    '<label>Split je PDF in MB<input type="number" min="1" max="24" step="1" placeholder="Automatisch" data-limit="'+esc(p.id)+'" value="'+esc(state.limits[p.id]??'')+'"></label>'+
    btn('Zusammengefasstes Aufmaß erstellen','prepare','primary prepare',projectAttr+(pick.length&&!state.busy?'':' disabled'))+'</div></section>';
}
function measurementPage() {
  const data=state.data, groups=filtered(), shown=groups.flatMap(g=>g.reports);
  const monday=weekStart(state.week);
  return shell('Aufmaße je Projekt','Versand für die Vorwoche vorbereiten und ältere offene Aufmaße übernehmen.',btn('Aktualisieren','reload'))+
    '<div class="panel toolbar"><div class="row week-switch">'+btn('Vorige KW','previous','mini')+
    '<div class="week-display"><strong>'+esc(weekLabel(state.week))+'</strong><span class="small">'+esc(date(monday)+' bis '+date(shiftDay(monday,6)))+'</span></div>'+
    btn('Nächste KW','next','mini')+(state.week!==defaultMeasurementWeek()?btn('Standard-Aufmaßwoche','default-week','mini'):'')+'</div>'+
    '<label class="grow">Suche<input type="search" name="q" placeholder="Projekt, Kürzel oder Montagebereich" value="'+esc(state.search)+'"></label>'+
    '<label>Projekt<select name="filter"><option value="">Alle Projekte</option>'+(data?.projects??[]).map(p=>'<option value="'+esc(p.id)+'" '+(p.id===state.project?'selected':'')+'>'+esc(p.name)+'</option>').join('')+'</select></label>'+
    '<label class="check"><input type="checkbox" name="handled" '+(state.showHandled?'checked':'')+'> Versendete und abgerechnete anzeigen</label></div>'+
    (state.loading?'<div class="empty row"><span class="loader"></span> Aufmaße werden geladen …</div>':data?
    '<div class="stats"><div class="panel stat"><span>Projekte in Ansicht</span><strong>'+groups.length+'</strong></div><div class="panel stat"><span>Offene Aufmaße</span><strong>'+shown.filter(canSelect).length+'</strong></div><div class="panel stat"><span>Kundenwert in Ansicht</span><strong>'+esc(euro(shown.reduce((n,r)=>n+r.cents,0)))+'</strong></div></div>'+
    (groups.length?'<div class="stack">'+groups.map(projectCard).join('')+'</div>':empty('Für diese Auswahl sind keine Aufmaße vorhanden.')):empty('Die Aufmaße konnten nicht geladen werden.'));
}
// Versand groups: work to do on top, then the folders.
const folderOf=p=>p.status==='billed'?'Archiv':p.status==='sent'||p.status==='approved'?'Versendet':'';
const byFolder=packets=>['','Versendet','Archiv'].flatMap(name=>packets.filter(p=>folderOf(p)===name));
function folders(packets,current) {
  const group=name=>packets.filter(p=>folderOf(p)===name);
  return (group('').length?packetList(group(''),current):'')+['Versendet','Archiv'].map(name=>group(name).length?
    '<details class="details space"'+(current&&folderOf(current)===name?' open':'')+'><summary>'+name+' ('+group(name).length+')</summary>'+packetList(group(name),current)+'</details>':'').join('');
}
function projectCards() {
  const cards=new Map();
  for(const p of state.packets) (cards.get(p.projectId)??cards.set(p.projectId,[]).get(p.projectId)).push(p);
  const table=(head,rows,none)=>rows.length?'<div class="table-wrap space"><table class="data-table"><thead><tr>'+head.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+rows.map(cells=>'<tr>'+cells.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>':'<p class="small space">'+none+'</p>';
  const sections=[...cards.values()].sort((a,b)=>a[0].project.name.localeCompare(b[0].project.name,'de')).map(list=>{
    const sent=list.filter(p=>!['draft','sending'].includes(p.status)).map(p=>[esc(rangeLabel(p)),esc(p.ref),p.sentAt?date(p.sentAt):'',euro(sum(p.lines)),esc(names[p.status]??p.status)]);
    const invoices=list.filter(p=>p.status==='billed'&&!p.mergedInto&&p.invoice).map(p=>{
      const account=invoiceAccount(p.invoice,sum(invoiceLines(p))), span=invoiceSpan(p);
      return [esc(p.invoice.reference),date(p.invoice.date??p.invoice.at),esc(rangeLabel(span)),euro(account.amount),euro(account.open),pill(account.status,account.status==='Bezahlt'?'ok':'warn')];
    });
    const ready=list.some(p=>['approved','billed'].includes(p.status));
    return '<section class="panel block"><div class="row spread"><h2>'+esc(list[0].project.name)+'</h2>'+(ready?link('Kumulierte Übersicht','/api/projects/'+encodeURIComponent(list[0].projectId)+'/overview.pdf?download=1','','download'):'<span class="small">Übersicht ab dem ersten freigegebenen Aufmaß</span>')+'</div><h3 class="space">Aufmaße versendet</h3>'+table(['Zeitraum','Nummer','Versendet','Wert','Status'],sent,'Noch nichts versendet.')+
      '<h3 class="space">Rechnungen</h3>'+table(['Rechnung','Datum','Zeitraum','Betrag','Offen','Status'],invoices,'Noch keine Rechnung.')+'</section>';
  }).join('');
  return shell('Projekte','Versendete Aufmaße und Rechnungen je Projekt mit Stand.')+
    (state.loading?empty('Projekte werden geladen …'):sections||empty('Noch keine zusammengefassten Aufmaße.'));
}
function packetList(packets,current) {
  return '<div class="list">'+packets.map(p=>{
    const lines=state.tab==='invoices'?invoiceLines(p):p.lines;
    const account=state.tab==='invoices'&&p.status==='billed'&&p.invoice?invoiceAccount(p.invoice,sum(lines)):null;
    const label=account?.status??names[p.status]??p.status;
    const color=account?(account.status==='Bezahlt'?'ok':'warn'):p.status==='billed'||p.status==='approved'?'ok':p.status==='corrected'||p.status==='received'?'warn':'purple';
    return '<button class="packet-choice '+(p.id===current?.id?'active':'')+'" type="button" data-action="focus" data-id="'+p.id+'"><div class="row spread"><strong>'+esc(rangeLabel(p))+'</strong>'+pill(label,color)+'</div><span>'+esc(p.project.name)+'</span><span class="small">'+esc(euro(account?.amount??sum(lines))+(p.sentAt&&state.tab==='dispatch'?' · versendet '+date(p.sentAt):''))+'</span></button>';
  }).join('')+'</div>';
}
function correctionRows(p) {
  return state.editRows??p.correctedLines??p.lines;
}
function correctionEditor(p) {
  const rows=correctionRows(p);
  return '<section class="section"><h3>Korrektur bearbeiten</h3><p class="small">Mengen, Einzelpreise und Bezeichnungen können direkt geändert werden. Die Änderungen gehen nach dokumentierter Freigabe in die Rechnungsvorbereitung.</p>'+
    '<form class="stack" data-form="correction"><div class="table-wrap"><table class="data-table"><thead><tr><th>Artikel</th><th>Menge</th><th>Bezeichnung</th><th>ME</th><th>Einzelpreis €</th><th class="num">Position €</th><th></th></tr></thead><tbody>'+
    rows.map((r,i)=>'<tr data-correction="'+i+'">'+[['number',r.number,'Artikelnummer'],['quantity',String(r.quantity).replace('.',','),'Menge'],['description',r.description,'Bezeichnung'],['unit',r.unit,'Einheit'],['price',(r.price/100).toFixed(2).replace('.',','),'Einzelpreis']].map(([k,v,label])=>'<td><input data-field="'+k+'" aria-label="'+label+' Position '+(i+1)+'" value="'+esc(v)+'" '+(['quantity','price'].includes(k)?'inputmode="decimal"':'')+'></td>').join('')+
      '<td class="num" data-line-total>'+esc(euro(r.value))+'</td><td>'+btn('Entfernen','remove-line','mini danger','data-index="'+i+'"')+'</td></tr>').join('')+'</tbody></table></div>'+
    '<div class="row spread">'+btn('Position hinzufügen','add-line','mini')+'<strong data-correction-total>'+esc(euro(sum(rows)))+'</strong></div>'+
    field('Freigabe durch / Vermerk','note','','placeholder="Name oder Bezug auf Freigabe"')+
    '<div class="row"><button class="btn" name="mode" value="save-correction">Änderungen speichern</button><button class="btn primary" name="mode" value="accept-correction">Korrigierte Werte freigeben</button></div></form></section>';
}
function ocrSuggestions(p) {
  const o=state.ocr;
  if(!o||o.id!==p.id)return '';
  return '<div class="section"><h3>Erkannte Korrekturen</h3><p class="small">'+esc(o.summary||'Bitte jede vorgeschlagene Änderung am Original prüfen.')+'</p>'+
    (o.proposals.length?'<form data-form="ocr-apply">'+o.proposals.map((r,i)=>'<label class="proposal"><input type="checkbox" name="proposal" value="'+i+'"><span>Position '+esc((correctionRows(p)[r.index]?.number)||String(r.index+1))+' · '+esc([r.quantity!==null?'Menge '+quantity(r.quantity):'',r.price!==null?'Einzelpreis '+euro(r.price):'',r.confidence,r.evidence].filter(Boolean).join(' · '))+'</span></label>').join('')+'<div class="row space"><button class="btn">Ausgewählte Vorschläge übernehmen</button></div></form>':empty('Es wurden keine eindeutigen Positionsänderungen erkannt.'))+'</div>';
}
function dispatchDetail(p) {
  const docs=p.parts.map(file=>fileRow(file.name,pathFor(p,'parts/'+file.index),mb(file.size))).join('');
  const log='<details class="details"><summary>Verlauf</summary><ul class="history">'+p.timeline.map(e=>'<li><span>'+esc(e.event+(e.detail?' · '+e.detail:''))+'</span><span class="small">'+esc(date(e.at))+'</span></li>').join('')+'</ul></details>';
  const actions=p.status==='draft'||p.status==='sending'?'<section class="section"><h3>E-Mail an den Kunden</h3><form data-form="send" class="field-grid">'+
    field('An','to',p.to.join('; '),'required placeholder="E-Mail-Adressen"')+field('CC','cc',p.cc.join('; '),'placeholder="Weitere E-Mail-Adressen"')+
    '<div class="wide">'+field('Betreff','subject',p.subject,'readonly')+(p.parts.length>1?'<p class="small">Jeder Teil erhält den Betreff seines Dateinamens.</p>':'')+'</div>'+
    '<div class="wide">'+field('Prüfzeit (Werktage)','reviewDays',p.reviewDays??state.settings?.review?.days??10,'type="number" min="1" max="60" required'+(p.status==='sending'?' readonly':''))+'<p class="small" data-review-due></p></div>'+
    '<div class="wide">'+fieldText('Nachricht','message',p.message,'rows="14" required')+'<p class="small">{frist} und {tage} setzt das Tool beim Versand ein.</p></div>'+
    '<div class="wide row"><button class="btn primary">'+(p.status==='sending'?'Versand fortsetzen':'An Kunden senden')+'</button>'+
    (p.status==='draft'?btn('Versand dokumentieren','status','','data-mode="historical"')+btn('Entwurf auflösen','drop','danger'):'')+
    '</div></form>'+(state.settings?.mailer===false?'<p class="small">Versand in den Einstellungen einrichten.</p>':'')+'</section>':'';
  const replyRows=(p.replies??[]).map(r=>'<div class="reply-box"><strong>'+esc(r.name||r.subject||'Rücklauf')+'</strong><p class="small">'+esc([r.sender,date(r.receivedAt),r.subject===r.name?'':r.subject].filter(Boolean).join(' · '))+'</p>'+
    (r.text?'<details class="details"><summary>Nachricht / Vermerk</summary><p class="small">'+esc(r.text).replaceAll('\n','<br>')+'</p></details>':'')+
    r.attachments.map(f=>fileRow(f.name,pathFor(p,'replies/'+encodeURIComponent(r.id)+'/'+f.index),mb(f.size),kindOfAttachment(f),
      ['received','sent','corrected'].includes(p.status)?btn('Korrekturen erkennen','ocr','mini','data-reply="'+esc(r.id)+'" data-index="'+f.index+'"'):'' )).join('')+'</div>').join('');
  const sentInfo=p.sentAt?'<p class="small">'+esc('Versendet am '+date(p.sentAt)+(p.reviewDue?' · Prüffrist ('+p.reviewDays+' Werktage) bis '+date(p.reviewDue):'')+(p.reviewReminder?' · Erinnerung am '+date(p.reviewReminder.at)+', weitere Frist bis '+date(p.reviewReminder.until):''))+'</p>':'';
  const signed=['sent','received','corrected','approved','billed'].includes(p.status);
  const undo=p.status==='sent'&&p.manualDispatch&&!p.replies?.length?btn('Versandmarkierung zurücknehmen','status','','data-mode="undo-historical"'):'';
  const mailback=signed?'<section class="section"><h3>Kundenrücklauf</h3>'+replyRows+
    '<details class="details"><summary>Rücklauf manuell einlesen</summary><form data-form="reply" class="stack"><label>PDF oder Fotos<input name="files" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" multiple required></label>'+
    '<p class="small">Große PDFs über '+mb(replyLimit)+' teilt das Tool beim Hochladen selbst in mehrere Dateien auf. Eine Obergrenze für den gesamten Rücklauf gibt es nicht.</p>'+
    fieldText('Vermerk','note','','rows="2"')+'<div><button class="btn">Rücklauf speichern</button></div></form></details>'+
    (['sent','received'].includes(p.status)?'<div class="row">'+btn('Ohne Korrektur bestätigt','status','primary','data-mode="approved"')+btn('Mit Korrektur zurück','status','','data-mode="corrected"')+(p.status==='sent'?btn('Prüfzeit überschritten','status','','data-mode="expired"'):'')+'</div>':
     p.status==='approved'?'<div class="row">'+btn('Korrektur bearbeiten','status','','data-mode="reopen-correction"')+(p.expired?btn('Fristablauf zurücknehmen','status','ghost','data-mode="undo-expired"'):'')+'</div>':'')+'</section>':'';
  const review=p.status==='corrected'?'<section class="section"><h3>Freigabe beim Obermonteur</h3>'+
    (p.reviewForwardedAt?'<p class="small">'+esc('Anfrage versendet am '+date(p.reviewForwardedAt))+'</p>':'<form class="field-grid" data-form="forward">'+field('An Obermonteur','foremanEmail',p.project.foremanEmail,'required')+field('CC','cc','','placeholder="Optional"')+'<div><button class="btn">Freigabe anfragen</button></div></form>')+'</section>':'';
  return '<section class="panel block"><div class="detail-head"><div class="row spread"><h2>'+esc(rangeLabel(p)+' · '+p.project.name)+'</h2>'+pill(names[p.status]||p.status,p.status==='approved'||p.status==='billed'?'ok':'purple')+'</div><p class="small">'+esc('Zusammengefasstes Aufmaß · '+periodLabel(p)+' · '+p.reportIds.length+' Aufmaß(e)'+(p.signedSheets?.length?' · '+p.signedSheets.length+' vorab unterschrieben':'')+' · '+p.ref)+'</p><strong>'+esc(euro(sum(p.lines)))+'</strong></div>'+
    '<div class="documents space">'+docs+'</div>'+sentInfo+actions+undo+mailback+review+ocrSuggestions(p)+(p.status==='corrected'?correctionEditor(p):'')+
    '<div class="section">'+log+(['approved','billed'].includes(p.status)?'<div>'+btn('Zur Rechnungsvorbereitung','to-invoices','primary')+'</div>':'')+'</div></section>';
}
const amountInput=cents=>cents==null?'':(cents/100).toFixed(2).replace('.',',');
const amountField=(label,name,value='',extra='')=>field(label,name,value,'inputmode="decimal" '+extra);
function invoiceLedger(p) {
  const invoice=p.invoice, entries=invoice.entries??[], account=invoiceAccount(invoice,sum(invoiceLines(p)));
  const dated=invoice.date??invoice.at.slice(0,10);
  const stats=[['Rechnungsbetrag',account.amount],['Bezahlt',account.paid],['Skonto',account.discount],...(account.credit?[['Gutschrift',account.credit]]:[]),['Sicherheit offen',account.held],['Offener Fehlbetrag',account.open]];
  return '<section class="section"><div class="row spread"><h3>Rechnung '+esc(invoice.reference)+' · '+esc(date(dated))+'</h3>'+pill(account.status,account.status==='Bezahlt'?'ok':'warn')+'</div>'+
    '<div class="account-stats">'+stats.map(([label,cents])=>'<div><span class="small">'+label+'</span><strong>'+esc(euro(cents))+'</strong></div>').join('')+'</div>'+
    (invoice.amount==null?'<p class="small">Der angezeigte Rechnungsbetrag entspricht vorläufig dem Aufmaßwert netto. Ist auf der ausgestellten Rechnung ein anderer Zahlbetrag angegeben, übernimm ihn in die Rechnungsdaten.</p>':'')+
    (account.open>0?'<div>'+btn('Rechnung wurde bezahlt','pay-full','primary')+'</div>':'')+
    '<details class="details" id="booking"><summary>Zahlung oder Abzug erfassen</summary><form data-form="booking" class="field-grid">'+
    '<label>Buchungsart<select name="type">'+Object.entries(entryLabels).map(([key,label])=>'<option value="'+key+'">'+esc(label)+'</option>').join('')+'</select></label>'+
    field('Datum','date',today(),'type="date" required max="'+today()+'"')+amountField('Betrag in €','amount','','required')+
    field('Vermerk oder Grund','note','','maxlength="500"')+'<div class="wide"><button class="btn primary">Buchung speichern</button></div></form></details>'+
    (entries.length?'<div class="table-wrap"><table class="data-table account-history"><thead><tr><th>Datum</th><th>Buchung</th><th class="num">Betrag</th><th>Vermerk</th><th></th></tr></thead><tbody>'+
    [...entries].sort((a,b)=>b.date.localeCompare(a.date)||b.at.localeCompare(a.at)).map(row=>'<tr><td>'+esc(date(row.date))+'</td><td>'+esc(entryLabels[row.type])+(row.voidedAt?'<br><span class="small">Storniert · '+esc(date(row.voidedAt))+'</span>':'')+'</td><td class="num">'+esc(euro(row.amount))+'</td><td>'+esc(row.note)+'</td><td>'+
      (row.voidedAt?'':btn('Stornieren','void-booking','mini','data-id="'+esc(row.id)+'"'))+'</td></tr>').join('')+'</tbody></table></div>':'')+
    '<details class="details"><summary>Rechnungsdaten bearbeiten</summary><form data-form="invoice-details" class="field-grid">'+field('Rechnungsnummer','reference',invoice.reference,'required')+
      field('Rechnungsdatum','date',dated,'type="date" required')+amountField('Zahlbetrag laut Rechnung in €','amount',amountInput(invoice.amount))+
      '<div class="wide row"><button class="btn">Speichern</button>'+(!entries.some(row=>!row.voidedAt)&&!p.invoice.correction&&!p.invoice.credits?.some(row=>!row.voidedAt)?btn('Abrechnungsmarkierung zurücknehmen','status','mini','data-mode="unbill"'):'')+'</div></form></details></section>';
}
const invoiceRecipient=id=>'<p class="small">'+esc(state.invoiceTo[id]?'Rechnung an: '+state.invoiceTo[id]:'Keine Rechnungs-E-Mail in der Einteilung hinterlegt.')+'</p>';
function invoiceDetail(p) {
  const lines=invoiceLines(p);
  const others=p.status==='approved'?state.packets.filter(o=>o.id!==p.id&&o.projectId===p.projectId&&o.status==='approved'&&!o.mergedInto&&!o.includes):[];
  const merge=(p.includes?'<p class="small space">'+esc('Enthält auch: '+p.includes.map(i=>i.ref+' ('+rangeLabel(i)+')').join(', '))+(p.status==='approved'?' '+btn('Zusammenführung aufheben','status','mini','data-mode="unmerge"'):'')+'</p>':'')+
    (others.length?'<form data-form="merge" class="stack space"><h3>Weitere freigegebene Aufmaße dieser Baustelle</h3>'+
      others.map(o=>'<label class="check"><input type="checkbox" name="ids" value="'+o.id+'">'+esc(o.ref+' · '+rangeLabel(o)+' · '+euro(sum(o.lines)))+'</label>').join('')+
      '<div><button class="btn">Zu einer Rechnung zusammenführen</button></div></form>':'');
  const rows=lines.map(r=>'<tr><td>'+esc(r.number)+'</td><td class="num">'+esc(quantity(r.quantity))+'</td><td>'+esc(r.description)+'</td><td>'+esc(r.unit)+'</td><td class="num">'+esc(euro(r.price))+'</td><td class="num">'+esc(euro(r.value))+'</td></tr>').join('');
  return '<section class="panel block"><div class="detail-head"><div class="row spread"><h2>'+esc(p.project.name)+'</h2>'+pill(names[p.status],'ok')+'</div><p class="small">'+esc(rangeLabel(invoiceSpan(p))+' · '+(p.project.orderNumber?'Bestellung '+p.project.orderNumber+' · ':'')+p.ref)+'</p>'+invoiceRecipient(p.projectId)+'</div>'+merge+
    '<div class="row space">'+btn('PDF ansehen','preview','','data-url="'+pathFor(p,'invoice.pdf')+'" data-name="Rechnungsvorbereitung"')+
    link('PDF',pathFor(p,'invoice.pdf')+'?download=1','','download')+link('CSV',pathFor(p,'invoice.csv'),'','download')+link('Excel',pathFor(p,'invoice.xlsx'),'','download')+'</div>'+
    '<div class="table-wrap space"><table class="data-table"><thead><tr><th>Artikelnummer</th><th class="num">Menge</th><th>Bezeichnung</th><th>ME</th><th class="num">Einzelpreis</th><th class="num">Gesamtpreis</th></tr></thead><tbody>'+rows+'</tbody><tfoot><tr><th colspan="5">Rechnungswert netto</th><th class="num">'+esc(euro(sum(lines)))+'</th></tr></tfoot></table></div>'+
    (p.status==='billed'?invoiceLedger(p)+correctionPanel(p):'<form data-form="billed" class="field-grid">'+field('Rechnungsnummer','note','','required')+
      field('Rechnungsdatum','date',today(),'type="date" required')+amountField('Zahlbetrag laut Rechnung in €','amount','','placeholder="Optional · Aufmaß netto als Vorgabe"')+
      '<div class="wide"><button class="btn primary">Als abgerechnet markieren</button></div></form>')+'</section>';
}
function closingView(data) {
  const d=data.draft,p=data.project,path=closingPath(p.id), invoices=data.batches.filter(b=>b.invoice);
  const missing=invoices.filter(b=>!b.invoice.amountConfirmed).length;
  const notices=[data.pending&&data.pending+' Aufmaßzusammenfassung(en) ohne Freigabe.',data.manualReports&&data.manualReports+' einzeln als abgerechnet markierte Aufmaße ohne Zahlungszuordnung.',missing&&missing+' Rechnung(en) mit vorläufigem Nettowert.',data.batches.some(b=>!b.complete)&&'Bei älteren Zusammenfassungen die Aufmaßanlagen prüfen.'].filter(Boolean);
  const dateField=(label,name)=>field(label,name,d[name],'type="date"');
  return shell('Schlussrechnung vorbereiten',esc(p.name),btn('Zur Rechnungsvorbereitung','close-closing'))+
    '<div class="stack"><section class="panel block"><div class="row spread space"><h2>Projektabrechnung</h2>'+pill('Entwurf','warn')+'</div>'+invoiceRecipient(p.id)+
    '<div class="account-stats space">'+[['Leistungen netto',data.net],['Zahlungen erfasst',data.totals.paid],['Skonto',data.totals.discount],['Sicherheit offen',data.totals.held],['Offen aus erfassten Belegen',data.totals.open]].map(([label,value])=>'<div><span class="small">'+label+'</span><strong>'+esc(euro(value))+'</strong></div>').join('')+'</div>'+
    (notices.length?'<p class="note space">'+esc(notices.join(' '))+'</p>':'')+
    '<p class="small space">Für eine prüfbare Abrechnung die Positionen mit dem Vertrags-LV abgleichen, Nachträge kennzeichnen und Aufmaßnachweise beifügen. Steuerbeträge und bereits vereinnahmte Abschläge vor Ausstellung prüfen.</p>'+
    '<form data-form="closing" class="field-grid">'+field('Schlussrechnungsnummer','reference',d.reference)+dateField('Rechnungsdatum','invoiceDate')+
      field('Rechnungsempfänger','customerName',d.customerName||p.customer)+field('Vertrags- oder Bestellnummer','contract',d.contract||p.orderNumber)+
      fieldText('Empfängeranschrift','customerAddress',d.customerAddress)+fieldText('Anschrift Daso Lüftungsbau GmbH','issuerAddress',d.issuerAddress)+
      dateField('Leistungszeitraum von','periodFrom')+dateField('Leistungszeitraum bis','periodTo')+dateField('Fertigstellung','completionDate')+dateField('Abnahme','acceptanceDate')+
      field('Steuernummer oder USt-IdNr.','taxId',d.taxId)+field('Umsatzsteuer / Abrechnungsvermerk','taxNote',d.taxNote)+
      fieldText('Nachtrags-Positionsnummern','additions',d.additions,'placeholder="Eine Positionsnummer je Zeile"')+
      fieldText('Positionsreihenfolge laut LV','positionOrder',d.positionOrder,'placeholder="Eine Positionsnummer je Zeile"')+
      '<div class="wide">'+fieldText('Vermerke und weitere Nachweise','notes',d.notes)+'</div><div class="row wide"><button class="btn">Entwurf speichern</button><button class="btn primary" name="export" value="1">Speichern und PDF öffnen</button></div></form></section>'+
    '<section class="panel block"><h2 class="space">Kumulierte Leistungspositionen</h2><div class="table-wrap"><table class="data-table"><thead><tr><th>Position</th><th>Bezeichnung</th><th class="num">Menge</th><th>ME</th><th class="num">Einzelpreis netto</th><th class="num">Gesamt netto</th></tr></thead><tbody>'+
      data.lines.map(r=>'<tr><td>'+esc(r.number)+'</td><td>'+esc(r.description)+(r.addition?' '+pill('Nachtrag','purple'):'')+'</td><td class="num">'+esc(quantity(r.quantity))+'</td><td>'+esc(r.unit)+'</td><td class="num">'+esc(euro(r.price))+'</td><td class="num">'+esc(euro(r.value))+'</td></tr>').join('')+'</tbody></table></div></section>'+
    '<section class="panel block"><h2 class="space">Rechnungen und Nachweise</h2><div class="table-wrap"><table class="data-table"><thead><tr><th>Aufmaß</th><th>Rechnung</th><th class="num">Bezahlt</th><th class="num">Skonto</th><th class="num">Sicherheit offen</th><th class="num">Offen</th><th>Nachweise</th></tr></thead><tbody>'+
    data.batches.map(b=>'<tr><td>'+esc(b.period+' · '+b.ref)+'</td><td>'+(b.invoice?esc(b.invoice.reference)+'<br><span class="small">'+esc(date(b.invoice.date))+'</span>':'Freigegeben')+'</td>'+
      ['paid','discount','held','open'].map(key=>'<td class="num">'+(b.invoice?esc(euro(b.invoice[key])):'–')+'</td>').join('')+'<td><div class="row">'+[...b.files,...b.proofs].map(file=>link(esc(file.name),downloadPath(file.path),'mini','download')).join('')+'</div></td></tr>').join('')+'</tbody></table></div></section></div>';
}
function packetPage(tab) {
  const invoice=tab==='invoices';
  if(invoice&&state.closing) return closingView(state.closing);
  const listed=state.packets.filter(p=>!invoice||['approved','billed'].includes(p.status)&&!p.mergedInto);
  const packets=invoice?listed:byFolder(listed);
  const packet=packets.find(p=>p.id===state.focus)??packets[0];
  if(packet)state.focus=packet.id;
  return (invoice?shell('Rechnungsvorbereitung','Rechnungen und Zahlungen dokumentieren.',packet?btn('Schlussrechnung vorbereiten','open-closing'):'' ):
    shell('Versand und Rücklauf','Zusammengefasste Aufmaße versenden, Kundenrückläufe zuordnen und Korrekturen freigeben.',btn('Postfach abrufen','inbox')))+
    (state.loading?'<div class="empty row"><span class="loader"></span> Aufmaße werden geladen …</div>':packet?
      '<div class="dual"><aside aria-label="Zusammengefasste Aufmaße">'+(invoice?packetList(packets,packet):folders(packets,packet))+'</aside>'+(invoice?invoiceDetail(packet):dispatchDetail(packet))+'</div>':
      empty(invoice?'Es sind noch keine Aufmaße zur Rechnung freigegeben.':'Erstelle unter „Aufmaße“ ein zusammengefasstes Aufmaß für den Versand.'));
}
function securitySelect(label,name,val) {
  return '<label>'+label+'<select name="'+name+'"><option value="tls" '+(val!=='starttls'?'selected':'')+'>TLS</option><option value="starttls" '+(val==='starttls'?'selected':'')+'>STARTTLS</option></select></label>';
}
const stageClass={ok:'ok',overdue:'warn',reminder:'warn',first:'bad',second:'bad'};
async function postCredit(fields,lines,files) {
  const upload=new FormData();
  for(const key of ['packetId','number','date','amount','note','replaceId']) upload.append(key,fields[key]??'');
  upload.append('lines',JSON.stringify(lines));
  files.forEach(file=>upload.append('files',file));
  const saved=await api('/api/credits','POST',upload);
  state.packets=state.packets.map(old=>old.id===saved.id?saved:old);state.credit=null;state.creditFiles=[];render();
}
const comma=value=>String(value).replace('.',',');
function positionRow(l,fixed) {
  const cell=(name,value,label,extra='')=>'<td><input name="'+name+'" aria-label="'+label+'" value="'+esc(value)+'"'+extra+'></td>';
  const locked=fixed?' readonly':'';
  return '<tr data-position'+(fixed?' data-fixed':'')+'>'+cell('n',l.number??'','Position',locked+(fixed?'':' list="lv-list" placeholder="Aus LV wählen"'))+cell('d',l.description??'','Bezeichnung',locked)+cell('u',l.unit??'','Einheit',locked)+
    cell('q',comma(l.quantity??''),'Menge',' inputmode="decimal"')+cell('p',amountInput(l.price),'Einzelpreis',' inputmode="decimal"')+cell('s',amountInput(l.value??Math.round((l.quantity||0)*(l.price||0))),'Summe',' inputmode="decimal"')+
    '<td>'+(fixed?'':btn('Entfernen','remove-position','mini'))+'</td></tr>';
}
function positionTable(lines,fixed,sumLabel) {
  return '<datalist id="lv-list"></datalist><div class="table-wrap"><table class="data-table"><thead><tr><th>Position</th><th>Bezeichnung</th><th>ME</th><th>Menge</th><th>Einzelpreis €</th><th>'+sumLabel+' €</th><th></th></tr></thead><tbody>'+
    lines.map((l,i)=>positionRow(l,i<fixed)).join('')+'</tbody></table></div><div class="row spread">'+btn('Position aus LV hinzufügen','add-position','mini')+'<strong>Summe Positionen: <span data-position-total>'+esc(euro(sum(lines.map(l=>({value:l.value??Math.round(l.quantity*l.price)})))))+'</span></strong></div>';
}
function readPositions(form) {
  // A dot followed by three digits is a thousands separator, as in 1.250.
  const amount=text=>Number((/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(text)?text.replaceAll('.',''):text).replace(',','.'));
  const rows=[...form.querySelectorAll('[data-position]')].map(row=>{
    const read=name=>row.querySelector('[name='+name+']').value.trim();
    return {number:read('n'),description:read('d'),unit:read('u'),quantity:amount(read('q')||'0'),price:euroCents(read('p')),value:euroCents(read('s'))};
  });
  if(rows.some(row=>row.price===null||row.value===null||!Number.isFinite(row.quantity)))throw new Error('Bitte Mengen, Preise und Summen prüfen.');
  return rows;
}
// The positions of an invoice as they stand, including an earlier correction.
function correctedPositions(p) {
  const done=p.invoice.correction;
  if(done?.lines)return done.lines;
  return invoiceLines(p).map(l=>{const i=done?.removed.findIndex(r=>r.number===l.number&&r.unit===l.unit&&r.price===l.price)??-1;return i<0?l:done.added[i];});
}
const lvCache=new Map();
const positionPacket=form=>state.packets.find(p=>p.id===(form.dataset.packet||form.elements.packetId?.value));
async function fillPositionList() {
  const list=app.querySelector('#lv-list'), p=list&&positionPacket(list.closest('form'));
  if(!p)return;
  if(!lvCache.has(p.projectId)){const found=await api('/api/lv?projectId='+encodeURIComponent(p.projectId)).catch(()=>null);if(found)lvCache.set(p.projectId,found);}
  list.innerHTML=(lvCache.get(p.projectId)??[]).map(l=>'<option value="'+esc(l.number)+'">'+esc(l.description)+'</option>').join('');
}
app.addEventListener('change',event=>{
  if(event.target.name==='packetId')fillPositionList();
  const row=event.target.name==='n'&&event.target.closest('[data-position]');
  if(!row)return;
  const p=positionPacket(row.closest('form')), number=event.target.value.trim();
  // The invoiced price wins over the LV price, so the cumulation nets against the same row.
  const found=p&&(invoiceLines(p).find(l=>l.number===number)??lvCache.get(p.projectId)?.find(l=>l.number===number));
  if(!found)return;
  for(const [name,value] of [['d',found.description],['u',found.unit],['p',amountInput(found.price)]])row.querySelector('[name='+name+']').value=value;
  row.querySelector('[name=p]').dispatchEvent(new Event('input',{bubbles:true}));
});
function positionTotal(form) {
  const cents=[...form.querySelectorAll('[data-position] [name=s]')].reduce((total,input)=>total+(euroCents(input.value)||0),0);
  form.querySelector('[data-position-total]').textContent=euro(cents);
}
app.addEventListener('input',event=>{
  const row=event.target.closest('[data-position]');
  if(!row)return;
  if(['q','p'].includes(event.target.name)) {
    const quantity=Number(row.querySelector('[name=q]').value.replace(',','.')), price=euroCents(row.querySelector('[name=p]').value);
    if(Number.isFinite(quantity)&&price!==null)row.querySelector('[name=s]').value=amountInput(Math.round(quantity*price));
  }
  // On a credit note the quantity follows a hand-set sum, so quantity and sum leave the cumulation together. 0 cuts the sum only.
  if(event.target.name==='s'&&row.closest('[data-form="credit-save"]')) {
    const field=row.querySelector('[name=q]'), price=euroCents(row.querySelector('[name=p]').value), cents=euroCents(event.target.value);
    if(Number(field.value.replace(',','.'))>0&&price>0&&cents!==null)field.value=comma(Math.round(cents/price*10000)/10000);
  }
  positionTotal(row.closest('form'));
});
function creditPage() {
  const billed=state.packets.filter(p=>p.status==='billed'&&p.invoice&&!p.mergedInto), c=state.credit;
  const read='<section class="panel block"><h2>Gutschrift einlesen</h2><p class="small space">PDF der Gutschrift aus dem Rechnungsprogramm. Die gelesenen Werte werden zum Prüfen und Bearbeiten angezeigt, gebucht wird erst danach. Hat sie nur eine Pauschalzeile, das Blatt mit den korrigierten Einzelpositionen als zweite Datei dazugeben.</p>'+
    '<form class="field-grid" data-form="credit-read"><label class="wide">Dateien (PDF oder Foto)<input name="files" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" multiple required></label>'+field('Kommentar (wird mit der Gutschrift abgelegt)','note','','maxlength="500"')+'<div class="wide"><button class="btn primary">Gutschrift auslesen</button></div></form></section>';
  let review='';
  if(c){
    const found=billed.filter(p=>c.packetId?p.id===c.packetId:p.invoice.reference===c.reference), match=found.length===1?found[0].id:undefined;
    review='<section class="panel block"><h2>'+(c.replaceId?'Gutschrift bearbeiten':'Gutschrift prüfen')+'</h2>'+(c.summary?'<p class="small space">'+esc(c.summary)+'</p>':'')+
      (match?'':'<p class="note space error">'+esc(c.reference?'Zur Rechnung '+c.reference+' gibt es keine abgerechnete Rechnung im Tool. Bitte die Rechnung auswählen.':'Keine Rechnungsnummer erkannt. Bitte die Rechnung auswählen.')+'</p>')+
      '<form class="field-grid" data-form="credit-save"><label class="wide">Rechnung<select name="packetId" required><option value="">Bitte auswählen</option>'+
      billed.map(p=>'<option value="'+p.id+'"'+(p.id===match?' selected':'')+'>'+esc(p.invoice.reference+' · '+p.project.name+' · '+rangeLabel(invoiceSpan(p)))+'</option>').join('')+'</select></label>'+
      field('Gutschriftnummer','number',c.number,'required')+field('Datum','date',c.date,'type="date" required')+amountField('Betrag netto in €','amount',amountInput(c.total),'required')+field('Kommentar','note',c.note??'','maxlength="500"')+
      '<input type="hidden" name="replaceId" value="'+esc(c.replaceId??'')+'"><div class="wide">'+positionTable(c.lines,0,'Gekürzt')+'<p class="small">Die Menge passt sich an die gekürzte Summe an. Soll nur der Preis gekürzt werden, zuerst die Menge auf 0 setzen. Ohne Positionen mindert die Gutschrift nur den offenen Betrag.</p></div>'+
      '<div class="wide row"><button class="btn primary">Gutschrift buchen</button>'+btn('Verwerfen','credit-discard','mini')+'</div></form></section>';
  }
  const rows=billed.flatMap(p=>(p.invoice.credits??[]).map(row=>({p,row}))).sort((a,b)=>b.row.date.localeCompare(a.row.date));
  const list='<section class="panel block"><h2>Erfasste Gutschriften</h2>'+(rows.length?'<div class="table-wrap"><table class="data-table"><thead><tr><th>Rechnung</th><th>Gutschrift</th><th>Datum</th><th class="num">Betrag</th><th>Positionen</th><th>Dateien</th><th></th></tr></thead><tbody>'+
    rows.map(({p,row})=>'<tr><td>'+esc(p.invoice.reference)+'<div class="small">'+esc(p.project.name)+'</div></td><td>'+esc(row.number)+(row.note?'<div class="small">'+esc(row.note)+'</div>':'')+(row.voidedAt?'<div class="small">'+(row.replaced?'Ersetzt':'Storniert')+' · '+esc(date(row.voidedAt))+'</div>':'')+'</td><td>'+esc(date(row.date))+'</td><td class="num">'+esc(euro(row.amount))+'</td><td>'+row.lines.length+'</td><td><div class="row">'+
      row.files.map((file,i)=>link(esc(file.name),downloadPath(pathFor(p,'credits/'+row.id+'/'+i)),'mini','download')).join('')+'</div></td><td>'+(row.voidedAt?'':btn('Bearbeiten','edit-credit','mini','data-packet="'+p.id+'" data-id="'+esc(row.id)+'"')+btn('Stornieren','void-credit','mini','data-packet="'+p.id+'" data-id="'+esc(row.id)+'"'))+'</td></tr>').join('')+'</tbody></table></div>':empty('Noch keine Gutschrift erfasst.'))+'</section>';
  return shell('Gutschrift','Gutschriften einlesen und gegen Rechnung und Kumulierung buchen.')+read+review+list;
}
function sendInvoicePage() {
  const billed=state.packets.filter(p=>p.status==='billed'&&p.invoice&&!p.mergedInto);
  const cards=billed.map(p=>{
    const sent=p.invoice.sent??[], files=p.invoice.files??[];
    return '<section class="panel block"><div class="row spread"><h2>'+esc(p.invoice.reference+' · '+p.project.name)+'</h2>'+pill(sent.length?'Versendet':'Noch nicht versendet',sent.length?'ok':'warn')+'</div>'+
      sent.map(row=>'<p class="small">'+esc(date(row.at)+' an '+row.to.join(', ')+' · '+row.file)+'</p>').join('')+
      (files.length?'<div class="row">'+files.map((f,i)=>link(esc(f.name),downloadPath(pathFor(p,'invoice-files/'+i)),'mini','download')).join('')+'</div>':'')+
      '<form class="field-grid space" data-form="invoice-send" data-packet="'+p.id+'">'+field('An','to',state.invoiceTo[p.projectId]??'','required placeholder="E-Mail-Adresse"')+
      '<label>Rechnung als PDF'+(files.length?' (leer = letzte Datei)':'')+'<input name="file" type="file" accept=".pdf"'+(files.length?'':' required')+'></label>'+
      '<div class="wide">'+fieldText('Nachricht (leer = Text aus den Einstellungen)','message','','rows="3"')+'</div><div class="wide"><button class="btn primary">'+(sent.length?'Erneut senden':'Rechnung senden')+'</button></div></form></section>';
  }).join('');
  return shell('Versand Rechnung','Ausgestellte Rechnungen als PDF an den Kunden senden.')+(state.loading?empty('Rechnungen werden geladen …'):cards||empty('Noch keine abgerechneten Aufmaße. Erst unter Rechnungsvorbereitung als abgerechnet markieren.'));
}
function correctionPanel(p) {
  const done=p.invoice.correction, pending=state.correction?.packetId===p.id?state.correction:null;
  return '<section class="section"><h3>Rechnungssumme hat Abweichungen</h3>'+
    (done?'<p class="small">'+esc('Korrigiert am '+date(done.at)+' · '+done.added.map(l=>l.number+': '+quantity(l.quantity)).join(', '))+'</p><div class="row">'+
      done.files.map((f,i)=>link(esc(f.name),downloadPath(pathFor(p,'correction-files/'+i)),'mini','download')).join('')+btn('Korrektur zurücknehmen','undo-correction','mini','data-packet="'+p.id+'"')+'</div>':'')+
    '<form class="field-grid" data-form="correction-read" data-packet="'+p.id+'">'+amountField('Neue Rechnungssumme netto in €','total',amountInput(pending?.total),'required')+
    '<label>Unsere Rechnung einscannen (PDF oder Foto)<input name="files" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp"'+(pending?'':' required')+'></label>'+
    (pending?'<div class="wide"><p class="small">'+esc('Bitte die Positionen prüfen. '+(pending.summary??''))+'</p>'+positionTable(pending.lines,invoiceLines(p).length,'Neue Summe')+'</div>':'')+
    '<div class="wide row"><button class="btn'+(pending?' primary':'')+'">'+(pending?'Korrektur übernehmen':'Einscannen und prüfen')+'</button>'+(pending?'':btn('Positionen ohne Scan bearbeiten','edit-correction','mini','data-packet="'+p.id+'"'))+'</div></form></section>';
}
function openPage() {
  const o=state.open;
  if(state.loading||!o)return shell('Offene Posten','Offene Rechnungen je Kunde mit Mahnstufe.')+empty(state.loading?'Offene Posten werden geladen …':'Offene Posten konnten nicht geladen werden.');
  const customers=[...new Set([...o.items,...o.pending].map(row=>row.customer||'Ohne Kunde'))].sort();
  const sections=customers.map(customer=>{
    const items=o.items.filter(row=>(row.customer||'Ohne Kunde')===customer), pending=o.pending.filter(row=>(row.customer||'Ohne Kunde')===customer);
    const open=items.reduce((n,row)=>n+row.open,0);
    return '<section class="panel block"><div class="row spread space"><h2>'+esc(customer)+'</h2><strong>'+euro(open)+' offen</strong></div>'+
      (items.length?'<div class="table-wrap"><table><thead><tr><th>Rechnung</th><th>Datum</th><th>Betrag</th><th>Offen</th><th>Tage offen</th><th>Status</th><th></th></tr></thead><tbody>'+
        items.map(row=>'<tr><td>'+esc(row.reference||row.project)+'<div class="small">'+esc(row.project)+' · '+esc(row.period)+'</div></td><td>'+date(row.date)+'</td><td>'+euro(row.amount)+'</td><td>'+euro(row.open)+'</td><td>'+row.daysOpen+'</td><td>'+pill(o.labels[row.stage],stageClass[row.stage])+(row.sent.length?'<div class="small">Gesendet: '+row.sent.map(entry=>esc(o.labels[entry.stage])+' '+date(entry.at)).join(', ')+'</div>':'')+'</td><td>'+(row.next?btn(esc(o.labels[row.next])+' senden','dunning','','data-id="'+row.id+'" data-stage="'+row.next+'"'):'')+'</td></tr>').join('')+'</tbody></table></div>':'')+
      (pending.length?'<p class="small space">Noch nicht abgerechnet: '+pending.map(row=>esc(row.project)+' ('+esc(row.period)+', '+esc(names[row.status])+', '+euro(row.net)+')').join('; ')+'</p>':'')+'</section>';
  }).join('');
  const reviews=o.reviews?.length?'<section class="panel block"><h2>Rücklauf überfällig</h2><p class="small space">Die Prüffrist ist abgelaufen und es kam kein Rücklauf. Die Erinnerung nennt eine weitere Frist und kündigt die Abrechnung ohne Unterschrift an.</p><div class="table-wrap"><table><thead><tr><th>Projekt</th><th>Versendet</th><th>Prüffrist bis</th><th></th></tr></thead><tbody>'+
    o.reviews.map(row=>'<tr><td>'+esc(row.project)+(row.customer?'<div class="small">'+esc(row.customer)+'</div>':'')+'</td><td>'+date(row.sentAt)+'</td><td>'+date(row.due)+'</td><td>'+btn('Erinnerung senden','review-reminder','','data-id="'+row.id+'"')+'</td></tr>').join('')+'</tbody></table></div></section>':'';
  return shell('Offene Posten','Offene Rechnungen je Kunde mit Mahnstufe. Zahlungsziel '+o.rules.dueDays+' Tage, Erinnerung ab '+o.rules.reminderAfter+', 1. Mahnung ab '+o.rules.firstAfter+', 2. Mahnung ab '+o.rules.secondAfter+' Tagen nach Fälligkeit.')+'<div class="stack">'+reviews+(sections||empty('Keine offenen Rechnungen.'))+'</div>';
}
const presets={
  allinkl:{smtpHost:'w01e61fb.kasserver.com',smtpPort:465,smtpSecurity:'tls',imapHost:'w01e61fb.kasserver.com',imapPort:993,imapSecurity:'tls'},
  gmail:{smtpHost:'smtp.gmail.com',smtpPort:465,smtpSecurity:'tls',imapHost:'imap.gmail.com',imapPort:993,imapSecurity:'tls'},
  microsoft:{smtpHost:'smtp.office365.com',smtpPort:587,smtpSecurity:'starttls',imapHost:'outlook.office365.com',imapPort:993,imapSecurity:'tls'}
};
const providerSelect=(providers,val)=>'<label>Anbieter<select name="provider">'+Object.entries(providers).map(([id,p])=>'<option value="'+id+'" '+(id===val?'selected':'')+'>'+esc(p.label)+'</option>').join('')+'</select></label>';
function mailSection(box,title,hint,m,ready) {
  const folder=imapMailbox(m.imapFolder), invoice=box==='invoiceMail';
  return '<section class="panel block"><div class="row spread space"><h2>'+title+'</h2>'+pill(ready?'Verbunden':'Verbindung ausstehend',ready?'ok':'warn')+'</div>'+
    '<p class="small space">'+hint+'</p>'+
    '<form class="field-grid" data-form="'+box+'"><label>Voreinstellung<select name="preset"><option value="">Eigene Einstellungen</option><option value="allinkl">ALL-INKL</option><option value="gmail">Gmail</option><option value="microsoft">Microsoft 365</option></select></label>'+
    field('Absender-Name','senderName',m.senderName||'Daso Lüftungsbau GmbH')+field('Absender-Adresse','sender',m.sender,'type="email"'+(invoice?'':' required'))+
    field('Passwort des Postfachs','password','','type="password" autocomplete="new-password" placeholder="'+(m.passwordSet?'gespeichert, zum Ändern neu eingeben':'noch nicht gesetzt')+'"')+
    field(invoice?'Eingangsordner':'Eingangsordner für Aufmaße (Rücklauf)','imapFolder',folder==='INBOX'?'Posteingang':folder)+
    field('SMTP-Server (Versand)','smtpHost',m.smtpHost,'placeholder="z. B. w01e61fb.kasserver.com"')+field('SMTP-Port','smtpPort',m.smtpPort||465,'type="number"')+securitySelect('SMTP-Verschlüsselung','smtpSecurity',m.smtpSecurity)+field('SMTP-Benutzer (leer = Absender)','smtpUser',m.smtpUser)+
    field('IMAP-Server (Rücklauf)','imapHost',m.imapHost,'placeholder="z. B. w01e61fb.kasserver.com"')+field('IMAP-Port','imapPort',m.imapPort||993,'type="number" required')+securitySelect('IMAP-Verschlüsselung','imapSecurity',m.imapSecurity)+field('IMAP-Benutzer (leer = Absender)','imapUser',m.imapUser)+
    '<div class="row wide"><button class="btn primary">Speichern</button>'+btn('Verbindung testen','mail-test','','data-box="'+box+'"')+(invoice?'':btn('Postfach jetzt abrufen','inbox'))+'</div></form>'+
    '<p class="small">Das Passwort wird verschlüsselt gespeichert und nie wieder angezeigt.'+(invoice?'':' Ohne SMTP-Zugang wird ersatzweise Resend genutzt, falls dort ein Schlüssel hinterlegt ist.')+'</p></section>';
}
function settingsPage() {
  const s=state.settings,m=s?.mail??{};
  if(state.loading||!s)return shell('Einstellungen','Postfach und Rücklauf. Empfänger kommen aus der Einteilung.')+empty(state.loading?'Einstellungen werden geladen …':'Einstellungen konnten nicht geladen werden.');
  const v=s.vision??{provider:'anthropic',keysSet:{}};
  const keyField=(id,label)=>field(label+' API-Schlüssel',id,'','type="password" autocomplete="off" placeholder="'+(v.keysSet[id]?'gespeichert, zum Ändern neu eingeben':'nicht gesetzt')+'"');
  return shell('Einstellungen','Postfach und Rücklauf. Empfänger kommen aus der Einteilung.')+
    '<div class="stack">'+
    mailSection('mail','Postfach (Versand und Rücklauf)','Versand per SMTP, Rücklauf per IMAP, beides mit demselben Postfach. Versandkopien kommen in „Projektname“, erkannte Kundenantworten in „Projektname Rücklauf Kunde“. Beide Ordner liegen unter dem Eingangsordner. Sende- und Lesebestätigungen liegen im Projektordner unter „Bestätigungen“. Das Postfach wird alle 15 Minuten automatisch abgerufen.',m,s.mailer)+
    mailSection('invoiceMail','Postfach für den Rechnungsversand','Rechnungen und Mahnungen gehen von diesem Postfach ab. Versandkopien und Bestätigungen werden dort je Projekt abgelegt. Ohne Absender-Adresse wird das Postfach für Aufmaße verwendet.',s.invoiceMail?.sender?s.invoiceMail:{senderName:'Daso Lüftungsbau GmbH',smtpHost:m.smtpHost,smtpPort:m.smtpPort,smtpSecurity:m.smtpSecurity,imapHost:m.imapHost,imapPort:m.imapPort,imapSecurity:m.imapSecurity},s.invoiceMail?.sender?s.invoiceMailer:false)+
    '<section class="panel block"><h2>Text Rechnungsversand</h2><form class="field-grid" data-form="invoice-text">'+fieldText('Text der E-Mail mit der Rechnung','invoice',s.invoiceText??'','rows="8"')+'<p class="small wide">Platzhalter: {rechnung}, {projekt}. Ein leeres Feld stellt den Standardtext wieder her.</p><div class="row wide"><button class="btn primary">Text speichern</button></div></form></section>'+
    '<section class="panel block"><h2>Versand und Prüffrist</h2><form class="field-grid" data-form="review">'+field('Standard-Prüfzeit (Werktage)','days',s.review?.days??10,'type="number" min="1" max="60" required')+field('Weitere Frist bei Erinnerung (Werktage)','extraDays',s.review?.extraDays??5,'type="number" min="1" max="60" required')+
    '<label class="checkrow wide"><input type="checkbox" name="auto" '+(s.review?.auto?'checked':'')+'> Erinnerung automatisch senden, sobald die Prüffrist ohne Rücklauf abgelaufen ist</label><div class="row wide"><button class="btn primary">Speichern</button></div></form>'+
    '<p class="small">Die Prüfzeit zählt Werktage ohne Wochenende und Feiertage in Rheinland-Pfalz. Beim Versand wird der zuletzt eingegebene Wert vorgeschlagen und lässt sich dort ändern. Ohne Haken erscheint die fällige Erinnerung unter Offene Posten und wird auf Knopfdruck gesendet.</p>'+
    '<form class="field-grid" data-form="review-text">'+[['send','Text Versand an den Kunden'],['reminder','Text Erinnerung bei fehlendem Rücklauf']].map(([k,l])=>fieldText(l,k,s.reviewTexts?.[k]??'','rows="10"')).join('')+'<p class="small wide">Versand: {zeitraum}, {obermonteur}, {frist}, {tage}. Erinnerung: {zeitraum}, {projekt}, {gesendet}, {frist}, {neuefrist}. Ein leeres Feld stellt den Standardtext wieder her.</p><div class="row wide"><button class="btn primary">Texte speichern</button></div></form></section>'+
    '<section class="panel block"><h2>Mahnwesen</h2><form class="field-grid" data-form="dunning">'+field('Zahlungsziel (Tage)','dueDays',s.dunning?.dueDays??14,'type="number" min="0" required')+field('Zahlungserinnerung (Tage nach Fälligkeit)','reminderAfter',s.dunning?.reminderAfter??7,'type="number" min="0" required')+field('1. Mahnung (Tage nach Fälligkeit)','firstAfter',s.dunning?.firstAfter??21,'type="number" min="0" required')+field('2. Mahnung (Tage nach Fälligkeit)','secondAfter',s.dunning?.secondAfter??35,'type="number" min="0" required')+[['reminder','Zahlungserinnerung'],['first','1. Mahnung'],['second','2. Mahnung']].map(([k,l])=>'<label class="checkrow wide"><input type="checkbox" name="auto_'+k+'" '+(s.dunning?.auto?.[k]?'checked':'')+'> '+l+' automatisch senden, sobald sie fällig wird</label>').join('')+'<div class="row wide"><button class="btn primary">Speichern</button></div></form><p class="small">Fällige Stufen werden unter Offene Posten angezeigt und auf Knopfdruck an die Rechnungsadresse des Projekts gesendet. Jede Stufe lässt sich einzeln automatisch senden, nur werktags und nur, wenn sie in den letzten 5 Tagen fällig wurde. Ältere offene Rechnungen bleiben bei Knopfdruck.</p>'+
    '<form class="field-grid" data-form="dunning-text">'+[['reminder','Text Zahlungserinnerung'],['first','Text 1. Mahnung'],['second','Text 2. Mahnung']].map(([k,l])=>fieldText(l,k,s.dunningTexts?.[k]??'','rows="6"')).join('')+'<p class="small wide">Platzhalter: {projekt}, {rechnung}, {betrag}, {faellig}, {frist} (neue Frist, 7 Tage, nie Wochenende oder Feiertag). Ein leeres Feld stellt den Standardtext wieder her.</p><div class="row wide"><button class="btn primary">Texte speichern</button></div></form></section>'+
    '<section class="panel block"><div class="row spread space"><h2>Rücklauf-Erkennung</h2>'+pill(s.ocr?'Lesedienst verbunden':'Lesedienst ausstehend',s.ocr?'ok':'warn')+'</div>'+
    '<p class="small space">Liest korrigierte Aufmaße (PDF, Foto, Handschrift) und schlägt Änderungen an den Positionen vor. Der Zugang läuft über einen API-Schlüssel des gewählten Anbieters und gilt für alle Daso-Tools; er lässt sich auch im Admin-Dashboard unter Einstellungen ändern. Ein normales Konto-Login bei ChatGPT, Claude oder Grok lässt sich dafür nicht verwenden. Grok liest nur Fotos, keine PDFs. Mit „Eigener Anbieter“ funktioniert jeder Dienst mit OpenAI-kompatibler Schnittstelle (zum Beispiel Gemini, Mistral oder OpenRouter): Adresse, Modell und Schlüssel eintragen.</p>'+
    '<form class="field-grid" data-form="vision">'+providerSelect(s.providers,v.provider)+field('Modell (leer = Standard)','model',v.model,'list="model-list" autocomplete="off" placeholder="'+esc(s.providers[v.provider]?.model??'')+'"')+'<datalist id="model-list">'+(state.models??[]).map(name=>'<option value="'+esc(name)+'"></option>').join('')+'</datalist>'+
    keyField('anthropic','Claude')+keyField('openai','ChatGPT')+keyField('xai','Grok')+
    field('Eigener Anbieter: Adresse','baseUrl',v.baseUrl,'placeholder="https://api.beispiel.de/v1"')+keyField('custom','Eigener Anbieter')+
    '<div class="row wide"><button class="btn primary">Speichern</button>'+btn('Modelle laden','models')+'</div><p class="small wide">„Modelle laden“ fragt beim gewählten Anbieter nach den verfügbaren Modellen und bietet sie im Feld „Modell“ zur Auswahl an. Es genügt der gespeicherte Schlüssel; ein neu eingetippter wird dafür verwendet.</p></form></section>'+
    '</div>';
}
function render() {
  const content=state.tab==='measurements'?measurementPage():state.tab==='settings'?settingsPage():state.tab==='open'?openPage():state.tab==='credits'?creditPage():state.tab==='send-invoices'?sendInvoicePage():state.tab==='projects'?projectCards():packetPage(state.tab);
  app.innerHTML='<header class="site"><div class="mast"><div class="brand"><img src="/daso-logo.png" alt="Daso Lüftungsbau"><div><strong>Daso Lüftungsbau</strong><span>Rechnungstool</span></div></div><nav aria-label="Bereiche">'+
    tabs.map(([id,label])=>'<button type="button" class="tab '+(state.tab===id?'active':'')+'" data-action="tab" data-id="'+id+'"'+(state.tab===id?' aria-current="page"':'')+'>'+label+'</button>').join('')+
    '</nav><a class="logout" href="/cdn-cgi/access/logout">Abmelden</a></div></header><main><div id="message" role="status" class="'+(state.message?'note space '+(state.error?'error':'success'):'hidden')+'">'+esc(state.message)+'</div>'+content+'</main>';
  for(const input of app.querySelectorAll('[name=reviewDays]'))showReviewDue(input);
  fillPositionList();
}
async function loadTab(clear=true) {
  if(clear)notify('');
  const tab=state.tab, week=state.week;
  const stillCurrent=()=>tab===state.tab&&(tab!=='measurements'||week===state.week);
  state.loading=true;render();
  try {
    if(tab==='measurements'){
      const data=await api('/api/measurements?week='+encodeURIComponent(week));
      if(!stillCurrent())return;
      state.data=data;
      state.selected.clear();
    } else if(tab==='settings') state.settings=await api('/api/settings');
    else if(tab==='open') state.open=await api('/api/open-items');
    else{
      const [packets,settings,invoiceTo]=await Promise.all([api('/api/packets'),api('/api/settings').catch(()=>state.settings),api('/api/invoice-recipients').catch(()=>state.invoiceTo)]);
      if(tab===state.tab){state.packets=packets;state.settings=settings;state.invoiceTo=invoiceTo;}
    }
  } catch(error){
    if(stillCurrent()){
      if(tab==='measurements')state.data=null;
      notify(error.message,true);
    }
  } finally {if(stillCurrent()){state.loading=false;render();}}
}
let previewRequest, disposePreview, previewBlob;
// Single reports are built in the browser by the Aufmaß export, so they match that tool page for page.
const reportUrl=/^\/api\/reports\/([^/]+)\/pdf\?project=([^&]+)/;
const aufmass=projectId=>api('/api/aufmass/'+encodeURIComponent(projectId));
async function reportPdf(reportId,projectId) {
  const {project,reports,files,company}=await aufmass(projectId);
  const report=reports.find(r=>r.id===reportId);
  if(!report) throw new Error('Aufmaß nicht gefunden.');
  return {data:await makePacket(project,reportBundle(report,reports),files,company),name:bundleFileName(project,report,reports)};
}
const downloadPath=url=>url+(url.includes('?')?'&':'?')+'download=1';
async function readPdf(url,signal) {
  const own=url.match(reportUrl);
  if(own) return reportPdf(decodeURIComponent(own[1]),decodeURIComponent(own[2]));
  const response=await fetch(url,{signal});
  if(!response.ok){const error=await response.json().catch(()=>({}));throw new Error(error.error||'Die PDF konnte nicht geladen werden.');}
  if(!response.headers.get('Content-Type')?.startsWith('application/pdf')) throw new Error('Der Abruf hat keine PDF geliefert.');
  const filename=response.headers.get('Content-Disposition')?.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  return {data:new Uint8Array(await response.arrayBuffer()),name:filename?decodeURIComponent(filename):'Aufmaß.pdf'};
}
async function openPreview(url,name,kind) {
  previewRequest?.abort();
  disposePreview?.();
  disposePreview=null;
  previewBlob='';
  const controller=new AbortController();
  previewRequest=controller;
  preview.innerHTML='<div class="dialog-head row spread"><strong>'+esc(name)+'</strong><div class="row" data-preview-actions></div>'+
    '<form method="dialog"><button class="btn mini">Schließen</button></form></div>'+
    '<div class="preview-body" tabindex="0" aria-label="Dateivorschau und Anlagen" data-preview-body>'+
    (kind==='image'?'<img src="'+esc(url)+'" alt="Rücklauf-Datei">':'<p role="status" class="pdf-loader">PDF wird geladen …</p>')+'</div>';
  if(!preview.open)preview.showModal();
  const body=preview.querySelector('[data-preview-body]');
  const actions=preview.querySelector('[data-preview-actions]');
  body.focus();
  if(kind==='image'){
    actions.innerHTML=link('In neuem Tab öffnen',url,'mini','target="_blank" rel="noopener"');
    return;
  }
  const pdf=await readPdf(url,controller.signal).catch(error=>{
    if(controller.signal.aborted)return null;
    body.innerHTML='<p class="block" role="status">'+esc(error.message)+'</p>';
    return null;
  });
  if(!pdf||controller.signal.aborted)return;
  if(reportUrl.test(url)) previewBlob=URL.createObjectURL(new Blob([pdf.data],{type:'application/pdf'}));
  actions.innerHTML=link('Download',previewBlob||downloadPath(url),'mini','download="'+esc(pdf.name)+'"')+link('In neuem Tab öffnen',previewBlob||url,'mini','target="_blank" rel="noopener"');
  try {
    const {showPdf}=await import('./pdf-viewer.mjs');
    if(!controller.signal.aborted)disposePreview=showPdf(body,pdf.data);
  } catch {
    if(!controller.signal.aborted)body.innerHTML='<p role="status" class="pdf-loader">Die Vorschau konnte nicht geladen werden. Du kannst die PDF herunterladen oder in einem neuen Tab öffnen.</p>';
  }
}
async function downloadReport(url) {
  const pdf=await readPdf(downloadPath(url));
  const fileUrl=URL.createObjectURL(new Blob([pdf.data],{type:'application/pdf'}));
  const download=document.createElement('a');
  download.href=fileUrl;
  download.download=pdf.name;
  download.click();
  setTimeout(()=>URL.revokeObjectURL(fileUrl),30000);
}
preview.addEventListener('close',()=>{
  previewRequest?.abort();
  disposePreview?.();
  disposePreview=null;
  preview.innerHTML='';
});
const currentPacket=()=>state.packets.find(p=>p.id===state.focus);
function applyPacket(p){
  state.packets=state.packets.map(old=>old.id===p.id?p:old);
  state.focus=p.id;state.editRows=null;state.ocr=null;render();
}
function collectCorrections() {
  const p=currentPacket(), inputs=[...document.querySelectorAll('[data-correction]')];
  if(!inputs.length)return state.editRows??p.correctedLines??p.lines;
  const prev=correctionRows(p);
  const decimal=val=>{const raw=val.trim().replace(/\s/g,'');return raw?Number(raw.includes(',')?raw.replaceAll('.','').replace(',','.'):raw):NaN;};
  return inputs.map((row,i)=>{
    const read=name=>row.querySelector('[data-field="'+name+'"]').value;
    const quantity=decimal(read('quantity')),price=Math.round(decimal(read('price'))*100);
    return {number:read('number'),description:read('description'),unit:read('unit'),quantity,price,
      value:quantity===prev[i]?.quantity&&price===prev[i]?.price?prev[i].value:Math.round(quantity*price)};
  });
}
function showTotals(){
  const lines=collectCorrections();
  [...document.querySelectorAll('[data-line-total]')].forEach((cell,i)=>cell.textContent=Number.isFinite(lines[i].value)?euro(lines[i].value):'–');
  const total=document.querySelector('[data-correction-total]');
  if(total)total.textContent=Number.isFinite(sum(lines))?euro(sum(lines)):'–';
}
const delay=()=>new Promise(resolve=>setTimeout(resolve,0));
async function prepare(projectId) {
  if(state.busy)return;
  const ids=[...state.selected];
  const limit=Number(state.limits[projectId]||0);
  if(limit && (!Number.isInteger(limit)||limit<1||limit>24)) throw new Error('Bitte ein Split-Limit von 1 bis 24 MB auswählen.');
  const period=state.periods[projectId]??{};
  if(period.from&&period.to&&period.from>period.to) throw new Error('Der Zeitraum „von“ liegt nach „bis“.');
  const input={projectId,reportIds:ids,fromWeek:state.week,toWeek:state.week,...(period.from?{fromDate:period.from}:{}),...(period.to?{toDate:period.to}:{})};
  state.busy=true;render();
  try {
    notify('Kumulierung wird berechnet …');
    // The server adds the Mehraufwand reports of every chosen Aufmaß, so one summary always holds everything.
    const packet=await api('/api/selection','POST',input);
    notify('Aufmaße mit Anlagen werden erstellt …');
    const {project,reports,files,company}=await aufmass(projectId);
    const shown=new Map(packet.reports.map(r=>[r.id,r])), signed=new Map(packet.signedSheets.map(item=>[item.reportId,item]));
    const bundle=reportSelectionBundle(reports.filter(r=>packet.reportIds.includes(r.id)).sort((a,b)=>a.date.localeCompare(b.date)||a.createdAt.localeCompare(b.createdAt)),reports);
    const originals=[], sheets=[];
    for(const [i,report] of bundle.entries()){
      notify('Aufmaß '+(i+1)+' von '+bundle.length+' wird erstellt …');
      await delay();
      const label=sheetLabel(shown.get(report.id)??report), sheet=signed.get(report.id);
      let data;
      if(sheet){
        const response=await fetch('/api/signed-reports/'+encodeURIComponent(report.id),{cache:'no-store'});
        if(!response.ok) throw new Error('Das vorab unterschriebene Aufmaß „'+sheet.name+'“ konnte nicht geladen werden.');
        data=await signedSheetPdf(new Uint8Array(await response.arrayBuffer()),sheet.type,label);
      } else data=await makePacket(project,[report],files,company);
      originals.push(data);
      sheets.push({label,pages:await pageCount(data),signed:!!sheet});
    }
    notify('PDFs werden zusammengeführt …');
    await delay();
    // Without a limit set the summary is cut into parts of at most 20 MB so every mail stays deliverable.
    const parts=await assemble(await cumulativePdf(packet,sheets,table=>makeOverview(project,company,table)),originals,(limit||20)*1e6);
    if(parts.some(p=>p.length>24_000_000))throw new Error('Das zusammengefasste Aufmaß enthält eine PDF über 24 MB. Bitte ein kleineres Split-Limit einstellen.');
    const form=new FormData();
    form.append('selection',JSON.stringify({...input,reportIds:packet.reportIds}));
    parts.forEach((data,i)=>form.append('parts',new Blob([data],{type:'application/pdf'}),measurementFilename(packet,i,parts.length)));
    notify('Zusammengefasstes Aufmaß wird gespeichert …');
    const saved=await api('/api/packets','POST',form);
    state.focus=saved.id;state.tab='dispatch';state.selected.clear();state.periods={};
    notify('Aufmaß zusammengefasst. Versanddaten können jetzt geprüft werden.');
    await loadTab(false);
  } finally {state.busy=false;render();}
}
// A return can be much larger than the upload limit: big PDFs are cut into parts here and sent in several steps as one reply.
async function uploadReply(p,form) {
  const note=String(new FormData(form).get('note')||''), chosen=[...form.elements.files.files], files=[];
  for(const file of chosen){
    if(file.size<=replyLimit){files.push(file);continue;}
    if(!/\.pdf$/i.test(file.name)&&file.type!=='application/pdf') throw new Error('„'+file.name+'“ hat '+mb(file.size)+'. Fotos dürfen höchstens '+mb(replyLimit)+' groß sein. Bitte das Foto verkleinern.');
    notify('„'+file.name+'“ ('+mb(file.size)+') wird in kleinere Dateien aufgeteilt …');
    await delay();
    const parts=await splitPdf(new Uint8Array(await file.arrayBuffer()),replyLimit-500_000);
    const base=file.name.replace(/\.pdf$/i,'');
    parts.forEach((data,i)=>files.push(new File([data],base+' - Teil '+(i+1)+' von '+parts.length+'.pdf',{type:'application/pdf'})));
  }
  const groups=[];
  for(const file of files){
    const last=groups.at(-1);
    if(last&&last.length<10&&last.reduce((n,f)=>n+f.size,0)+file.size<=30_000_000)last.push(file);else groups.push([file]);
  }
  let packet=p, replyId='';
  for(const [i,group] of groups.entries()){
    notify('Rücklauf wird hochgeladen … ('+(i+1)+' von '+groups.length+')');
    const payload=new FormData();
    group.forEach(file=>payload.append('files',file,file.name));
    if(replyId)payload.append('into',replyId);else payload.append('note',note);
    packet=await api(pathFor(p,'replies'),'POST',payload);
    replyId||=packet.replies.at(-1).id;
  }
  applyPacket(packet);
  notify('Rücklauf erfasst'+(files.length>chosen.length?' und in '+files.length+' Dateien aufgeteilt':'')+'.');
}
async function uploadSigned(input) {
  const file=input.files[0];
  if(!file)return;
  const payload=new FormData();
  payload.append('projectId',input.dataset.project);payload.append('reportId',input.dataset.signed);payload.append('file',file,file.name);
  notify('Unterschriebenes Aufmaß wird hochgeladen …');
  await api('/api/signed-reports','POST',payload);
  await loadTab(false);
  notify('Gespeichert. Im zusammengefassten Aufmaß ersetzt die unterschriebene Datei das Original und wird rot gekennzeichnet.');
}
async function status(p,action,extra={}) {
  const result=await api(pathFor(p,'status'),'POST',{action,...extra});
  applyPacket(result);
  if(result.forwardError)notify('Rücklauf gespeichert. Freigabe-Anfrage: '+result.forwardError,true);
  else if(result.status==='corrected'&&!result.reviewForwardedAt&&action==='corrected')notify('Korrektur erfasst. Die Freigabe-Anfrage kann im Versand ergänzt werden.');
  else notify('Änderung gespeichert.');
}
async function markReports(projectId,reportIds,mark) {
  await api('/api/report-marks','POST',{projectId,reportIds,state:mark,fromWeek:state.week,toWeek:state.week});
  await loadTab(false);
  notify(mark==='open'?'Markierung zurückgenommen.':reportIds.length+(reportIds.length===1?' Aufmaß als ':' Aufmaße als ')+names[mark].toLowerCase()+' markiert.');
}
async function run(operation,button) {
  if (button)button.disabled=true;
  try {await operation();}
  catch(error){notify(error.message,true);}
  finally {if(button?.isConnected)button.disabled=false;}
}
app.addEventListener('click',event=>{
  const button=event.target.closest('[data-action]');
  if(!button)return;
  event.preventDefault();
  void run(async()=>{
    const {action,id,mode,url,name,kind,reply,index,project}=button.dataset,p=currentPacket();
    if(action==='tab'){state.tab=id;state.editRows=null;state.ocr=null;state.closing=null;state.credit=null;state.creditFiles=[];state.correction=null;await loadTab();}
    if(action==='reload')await loadTab();
    if(action==='undo-correction'&&confirm('Die Korrektur dieser Rechnung zurücknehmen?')){
      await api('/api/packets/'+button.dataset.packet+'/correction/undo','POST');state.correction=null;await loadTab(false);notify('Korrektur zurückgenommen.');
    }
    if(action==='add-position'){
      const form=button.closest('form');
      form.querySelector('tbody').insertAdjacentHTML('beforeend',positionRow({},false));
    }
    if(action==='remove-position'){const form=button.closest('form');button.closest('tr').remove();positionTotal(form);}
    if(action==='edit-correction'){
      const p=state.packets.find(x=>x.id===button.dataset.packet);
      state.correction={packetId:p.id,lines:correctedPositions(p),total:p.invoice.amount};render();
    }
    if(action==='edit-credit'){
      const p=state.packets.find(x=>x.id===button.dataset.packet), row=p.invoice.credits.find(x=>x.id===id);
      state.credit={...row,packetId:p.id,replaceId:row.id,total:row.amount};state.creditFiles=[];render();
    }
    if(action==='credit-discard'){state.credit=null;state.creditFiles=[];render();}
    if(action==='void-credit'&&confirm('Diese Gutschrift stornieren? Der offene Betrag und die Kumulierung gelten dann wieder ohne sie.')){
      await api('/api/packets/'+button.dataset.packet+'/credits/void','POST',{id});await loadTab(false);notify('Gutschrift storniert.');
    }
    if(action==='models'){
      const form=button.closest('form'), provider=form.elements.provider.value;
      notify('Modelle werden abgefragt …');
      const result=await api('/api/settings/models','POST',{provider,baseUrl:form.elements.baseUrl.value,key:form.elements[provider].value});
      const typed=Object.fromEntries(new FormData(form));
      state.models=result.models;render();
      const again=app.querySelector('[data-form="vision"]');
      for(const [name,value] of Object.entries(typed))if(again.elements[name])again.elements[name].value=value;
      notify(result.models.length+' Modelle gefunden. Im Feld „Modell“ anklicken oder tippen, um eines auszuwählen.');
    }
    if(action==='mail-test'){notify('Verbindung wird geprüft …');const r=await api('/api/settings/test?box='+button.dataset.box,'POST');const say=(n,x)=>x===undefined?'':n+': '+(x==='ok'?'Anmeldung erfolgreich':x.replace(/\.$/,''))+'. ';notify((say('SMTP',r.smtp)+say('IMAP',r.imap)).trim()||'Keine Server eingetragen.',[r.smtp,r.imap].some(x=>x!==undefined&&x!=='ok'));}
    if(action==='review-reminder'){await api('/api/packets/'+id+'/review-reminder','POST');await loadTab(false);notify('Erinnerung versendet.');}
    if(action==='dunning'){const done=await api('/api/packets/'+id+'/dunning','POST',{stage:button.dataset.stage});await loadTab(false);notify((done.timeline?.at(-1)?.event||'Gesendet')+'.');}
    if(action==='previous'||action==='next'||action==='default-week'){
      state.week=action==='default-week'?defaultMeasurementWeek():weekOf(shiftDay(weekStart(state.week),action==='previous'?-7:7));
      await loadTab();
    }
    if(action==='focus'){state.focus=id;state.editRows=null;state.ocr=null;notify('');render();}
    if(action==='preview')await openPreview(url,name,kind);
    if(action==='report-download')await downloadReport(url);
    if(action==='pick-all'){
      state.periods={};
      const group=filtered().find(({p})=>p.id===id);
      state.selected=new Set(group?.reports.filter(canSelect).map(r=>r.id));
      render();
    }
    if(action==='clear-picks'){state.selected.clear();state.periods={};render();}
    if(action==='mark-selected')await markReports(id,[...state.selected],mode);
    if(action==='mark-one')await markReports(project,[id],mode);
    if(action==='signed-remove'&&confirm('Die unterschriebene Datei entfernen und wieder das Original verwenden?')){
      await api('/api/signed-reports/'+encodeURIComponent(id),'DELETE');await loadTab(false);notify('Unterschriebene Datei entfernt.');
    }
    if(action==='open-summary'){state.focus=id;state.tab='dispatch';await loadTab();}
    if(action==='prepare')await prepare(id);
    if(action==='status'){
      if(mode==='historical'&&!confirm('Versand für dieses Aufmaß dokumentieren?'))return;
      if(mode==='unbill'&&!confirm('Abrechnung für dieses Aufmaß wieder öffnen?'))return;
      if(mode==='expired'&&!confirm('Prüfzeit und Nachfrist sind ohne Rücklauf verstrichen? Jedes Aufmaßblatt wird als vollständig akzeptiert gekennzeichnet und zur Rechnung freigegeben.'))return;
      await status(p,mode);
    }
    if(action==='drop'&&confirm('Diesen Entwurf auflösen und die Aufmaße wieder zur Auswahl freigeben?')){
      await api(pathFor(p),'DELETE');state.focus=null;await loadTab();notify('Entwurf aufgelöst.');
    }
    if(action==='inbox'){notify('Postfach wird abgerufen …');const r=await api('/api/inbox','POST');await loadTab(false);notify(r.matched+' neue Rückläufe zugeordnet'+(r.unmatched?' · '+r.unmatched+' ohne Zuordnung':'')+'.'+(r.failed?' Ein Postfach war nicht erreichbar.':''),!!r.failed);}
    if(action==='to-invoices'){state.tab='invoices';await loadTab();}
    if(action==='pay-full'){
      const ledger=app.querySelector('#booking'), form=ledger.querySelector('form');
      ledger.open=true;
      form.elements.type.value='payment';
      form.elements.amount.value=amountInput(invoiceAccount(p.invoice,sum(invoiceLines(p))).open);
      form.elements.date.focus();
    }
    if(action==='void-booking'&&confirm('Diese Buchung stornieren?')){
      applyPacket(await api(pathFor(p,'payments'),'POST',{action:'void',id}));
      notify('Buchung storniert.');
    }
    if(action==='open-closing') {state.closing=await api(closingPath(p.projectId));notify('');render();}
    if(action==='close-closing') {state.closing=null;notify('');render();}
    if(action==='ocr'){
      if(!state.settings?.ocr)throw new Error('Der Lesedienst benötigt noch eine Verbindung. Die Positionen können trotzdem manuell bearbeitet werden.');
      const corrections=p.status==='corrected'?collectCorrections():null;
      notify('Datei wird auf handschriftliche und gedruckte Korrekturen geprüft …');
      const response=await api(pathFor(p,'ocr'),'POST',{replyId:reply,index:Number(index)});
      state.editRows=corrections;state.ocr={...response,id:p.id};notify('Erkennung abgeschlossen.');render();
    }
    if(action==='add-line'||action==='remove-line'){
      const lines=collectCorrections();
      if(action==='add-line')lines.push({number:'',description:'',unit:'',quantity:0,price:0,value:0});
      else lines.splice(Number(index),1);
      state.editRows=lines;render();
    }
  },button);
});
app.addEventListener('change',event=>{
  const el=event.target;
  if(el.name==='preset'&&presets[el.value]){
    for(const [name,value] of Object.entries(presets[el.value]))el.form.elements[name].value=value;
    return;
  }
  if(el.matches('[data-pick]')){
    if(el.checked){
      const selectedProject=state.data.reports.find(r=>state.selected.has(r.id))?.projectId;
      if(selectedProject&&selectedProject!==el.dataset.project)state.selected.clear();
      state.selected.add(el.dataset.pick);
      for(const child of state.data.reports)if(child.parentId===el.dataset.pick&&canSelect(child))state.selected.add(child.id);
    }else{
      state.selected.delete(el.dataset.pick);
      for(const child of state.data.reports)if(child.parentId===el.dataset.pick)state.selected.delete(child.id);
    }
    state.periods={};
    render();
    app.querySelector('[data-pick="'+CSS.escape(el.dataset.pick)+'"]')?.focus({preventScroll:true});
  }
  if(el.matches('[data-signed]')){void run(()=>uploadSigned(el));return;}
  if(el.name==='handled'||el.name==='filter'){
    if(el.name==='handled')state.showHandled=el.checked;else state.project=el.value;
    state.selected.clear();render();
  }
});
app.addEventListener('input',event=>{
  const el=event.target;
  if(el.dataset.limit)state.limits[el.dataset.limit]=el.value;
  if(el.dataset.period)state.periods[el.dataset.project]={...state.periods[el.dataset.project],[el.dataset.period]:el.value};
  if(el.matches('[data-field]'))showTotals();
  if(el.name==='reviewDays')showReviewDue(el);
  if(el.name==='q'&&!el.closest('[data-position]')){
    const position=el.selectionStart;
    state.search=el.value;state.selected.clear();render();
    const input=document.querySelector('input[name=q]');
    input.focus();input.setSelectionRange(position,position);
  }
});
app.addEventListener('submit',event=>{
  const form=event.target;
  if(!form.dataset.form)return;
  event.preventDefault();
  void run(async()=>{
    const data=sendData(form), tab=form.dataset.form,p=currentPacket();
    if(tab==='send'){
      if(!confirm('Dieses zusammengefasste Aufmaß an '+data.to+' versenden?'))return;
      notify('Versand wird ausgeführt …');
      try {applyPacket(await api(pathFor(p,'send'),'POST',data));notify('Zusammengefasstes Aufmaß versendet.');}
      catch(error){await loadTab(false);throw error;}
    }
    if(tab==='reply')await uploadReply(p,form);
    if(tab==='invoice-send'){
      if(!confirm('Rechnung an '+data.to+' versenden?'))return;
      notify('Versand wird ausgeführt …');
      await api('/api/packets/'+form.dataset.packet+'/invoice-send','POST',new FormData(form));
      await loadTab(false);notify('Rechnung versendet.');
    }
    if(tab==='correction-read'){
      const id=form.dataset.packet, pending=state.correction?.packetId===id?state.correction:null, upload=new FormData();
      const file=form.elements.files.files[0]??pending?.file;
      if(file)upload.append('files',file);upload.append('total',data.total);
      if(pending)upload.append('lines',JSON.stringify(readPositions(form)));
      notify(pending?'Korrektur wird gespeichert …':'Rechnung wird gelesen …');
      const result=await api('/api/packets/'+id+'/correction','POST',upload);
      if(result.applied){state.correction=null;applyPacket(result.packet);notify('Rechnung korrigiert, die Zahlen im Projekt sind angepasst.');}
      else{state.correction={...result,packetId:id,file};render();notify('Bitte die gelesenen Positionen prüfen und übernehmen.');}
    }
    if(tab==='credit-read'){
      const files=[...form.elements.files.files], upload=new FormData();
      files.forEach(file=>upload.append('files',file));
      notify('Gutschrift wird gelesen …');
      const read=await api('/api/credits/read','POST',upload);
      state.credit={...read,note:data.note};state.creditFiles=files;render();notify('Bitte die gelesenen Werte prüfen, bevor die Gutschrift gebucht wird.');
    }
    if(tab==='credit-save'){
      const lines=readPositions(form);
      await postCredit(data,lines,state.creditFiles);notify('Gutschrift gebucht.');
    }
    if(tab==='forward')await status(p,'forward',data);
    if(tab==='correction')await status(p,event.submitter.value,{note:data.note,lines:collectCorrections()});
    if(tab==='billed')await status(p,'billed',data);
    if(tab==='merge'){
      const ids=new FormData(form).getAll('ids');
      if(!ids.length)throw new Error('Bitte mindestens ein weiteres Aufmaß auswählen.');
      await status(p,'merge',{ids});await loadTab(false);notify('Aufmaße zu einer Rechnung zusammengeführt.');
    }
    if(tab==='invoice-details'||tab==='booking') {
      if(tab==='booking') form.dataset.bookingId??=crypto.randomUUID();
      const update={...data,action:tab==='booking'?'book':'details',id:form.dataset.bookingId};
      applyPacket(await api(pathFor(p,'payments'),'POST',update));
      notify(tab==='booking'?'Buchung gespeichert.':'Rechnungsdaten gespeichert.');
    }
    if(tab==='closing') {
      const path=closingPath(state.closing.project.id), exportPdf=event.submitter?.name==='export';
      state.closing=await api(path,'PUT',data);
      render();
      notify('Schlussrechnungsentwurf gespeichert.');
      if(exportPdf)await openPreview(path+'.pdf','Schlussrechnung · Entwurf','pdf');
    }
    if(tab==='ocr-apply'){
      const ids=new FormData(form).getAll('proposal');
      if(!ids.length)throw new Error('Bitte mindestens einen Vorschlag auswählen.');
      let lines=collectCorrections();
      const recognized=state.ocr;
      if(p.status!=='corrected'){
        const saved=await api(pathFor(p,'status'),'POST',{action:'corrected'});
        applyPacket(saved);
        if(saved.forwardError)notify(saved.forwardError,true);
      }
      lines=lines.map(row=>({...row}));
      for(const id of ids){
        const x=recognized.proposals[Number(id)], row=lines[x.index];
        if(!row)continue;
        row.quantity=x.quantity??row.quantity;row.price=x.price??row.price;row.value=Math.round(row.quantity*row.price);
      }
      state.editRows=lines;state.ocr=null;render();notify('Vorschläge in die manuelle Bearbeitung übernommen.');
    }
    if(tab==='vision'){
      await api('/api/settings','PUT',{kind:'vision',vision:{provider:data.provider,model:data.model,baseUrl:data.baseUrl,keys:{anthropic:data.anthropic,openai:data.openai,xai:data.xai,custom:data.custom}}});await loadTab(false);notify('Lesedienst gespeichert.');
    }
    if(tab==='review'){
      await api('/api/settings','PUT',{kind:'review',review:{days:data.days,extraDays:data.extraDays,auto:data.auto==='on'}});await loadTab(false);notify('Prüffrist gespeichert.');
    }
    if(tab==='review-text'){
      await api('/api/settings','PUT',{kind:'reviewText',texts:data});await loadTab(false);notify('Texte gespeichert.');
    }
    if(tab==='dunning-text'){
      await api('/api/settings','PUT',{kind:'dunningText',texts:data});await loadTab(false);notify('Mahntexte gespeichert.');
    }
    if(tab==='dunning'){
      await api('/api/settings','PUT',{kind:'dunning',dunning:data});await loadTab(false);notify('Mahnwesen gespeichert.');
    }
    if(tab==='mail'||tab==='invoiceMail'){
      await api('/api/settings','PUT',{kind:tab,mail:data});await loadTab(false);notify('Einstellungen gespeichert.');
    }
    if(tab==='invoice-text'){
      await api('/api/settings','PUT',{kind:'invoiceText',texts:data});await loadTab(false);notify('Text gespeichert.');
    }
  },event.submitter);
});
render();
void loadTab();
