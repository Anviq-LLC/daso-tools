import test from 'node:test';
import { inflateSync } from 'node:zlib';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {PDFDocument} from 'pdf-lib';
import {unzipSync,strFromU8} from 'fflate';
import {aggregate,clientLines,compareLines,customerEmailBody,defaultMeasurementWeek,measurementFilename,rangeFor} from '../src/calc/model.mjs';
import {assemble,cumulativePdf,invoiceCsv,invoicePdf,invoiceXlsx} from '../src/calc/documents.mjs';
import {invoiceAccount,euroCents} from '../src/calc/invoice-account.mjs';

const lines = [{number:'001',description:'Kanal 800 × 300',unit:'m',quantity:2.5,price:3450,employeePrice:123,employeeFactor:.9}];
const p={id:'p1',name:'Musterprojekt',number:'P1',customer:'Musterfirma',measurementEmail:'bauleitung@example.test'};
const old={id:'r2',projectId:p.id,date:'2026-10-05',endDate:'2026-10-05',team:'PN',area:'UG',lines,state:'ready'};
const r={id:'r1',projectId:p.id,date:'2026-11-21',endDate:'2026-11-21',team:'PN',area:'EG',lines,state:'ready'};

test('Kundenwerte und Wochenübertrag',()=>{
  const values=clientLines(r);
  assert.equal(values[0].value,8625);
  assert.equal(values[0].employeePrice,undefined);
  assert.deepEqual(rangeFor('2026-W48','2026-W48'),{from:'2026-11-23',to:'2026-11-29',lookback:'2026-11-16'});
  assert.equal(defaultMeasurementWeek('2026-11-23'),'2026-W47');
  assert.equal(defaultMeasurementWeek('2027-01-04'),'2026-W53');
  assert.throws(()=>rangeFor('2026-W48','2026-W46'));
  assert.throws(()=>rangeFor('2026-W48','2026-W47'));
  assert.equal(compareLines(values,values)[0].addedValue,8625);
});

test('Kalenderwoche führt Dateiname und E-Mail-Standardtext',()=>{
  const packet={fromWeek:'2026-W48',toWeek:'2026-W48',project:{name:'Muster / Lüftung',foremanName:'Lukasz Gbel'}};
  assert.equal(measurementFilename(packet),'KW 48 - Muster - Lüftung - Daso.pdf');
  assert.equal(measurementFilename(packet,1,2),'KW 48 - Muster - Lüftung - Teil 2 - Daso.pdf');
  assert.match(customerEmailBody(packet),/aus KW48\/26 zu/);
  assert.match(customerEmailBody(packet),/Lukasz Gbel/);
  assert.match(customerEmailBody(packet),/Frist kein Rücklauf mit Einwänden/);
});

test('Kumulierung enthält Deckblatt und Originalseiten, Rechnungsexporte stimmen überein',async()=>{
  const packet={project:p,fromWeek:'2026-W48',toWeek:'2026-W48',lines:aggregate(clientLines(r)),prior:[],reports:[r]};
  const attachment=await PDFDocument.create();
  attachment.addPage();attachment.addPage();
  const [built]=await assemble(await cumulativePdf(packet),[await attachment.save()]);
  // positions page, confirmation page with initials and signature, then the two original pages
  assert.equal((await PDFDocument.load(built)).getPageCount(),4);
  assert.equal((await PDFDocument.load(await invoicePdf(packet))).getPageCount(),1);
  assert.match(invoiceCsv(packet), /"001";2,5;.+;34,5;86,25/);
  assert.match(strFromU8(unzipSync(invoiceXlsx(packet))['xl/worksheets/sheet1.xml']),/86.25/);
});

test('Worker Ablauf mit PDF, manuellem Kundenrücklauf und bearbeiteter Rechnung',async()=>{
  const {default:worker}=await import('../src/worker/index.mjs');
  const open=sql=>{const database=new DatabaseSync(':memory:');database.exec(sql);return database;};
  const db=open(readFileSync('migrations/0001_init.sql','utf8'));
  const d1=database=>{
    function prep(sql,values=[]){
      return {bind:(...v)=>prep(sql,v),first:async()=>database.prepare(sql).get(...values)??null,all:async()=>({results:database.prepare(sql).all(...values)}),
        run:async()=>({meta:{changes:database.prepare(sql).run(...values).changes}})};
    }
    return {prepare:prep,async batch(queries){database.exec('BEGIN');try{const res=await Promise.all(queries.map(q=>q.run()));database.exec('COMMIT');return res;}catch(e){database.exec('ROLLBACK');throw e;}}};
  };
  const aufmass=open('CREATE TABLE records (id TEXT, kind TEXT, project_id TEXT, data TEXT)');
  const record=(kind,value,projectId=p.id)=>aufmass.prepare('INSERT INTO records VALUES (?,?,?,?)').run(value.id,kind,projectId,JSON.stringify(value));
  record('project',{...p,planId:'plan1'});record('report',r);record('report',old);
  record('report',{id:'r3',projectId:p.id,parentReportId:'r1',kind:'extra',date:'2026-11-21',endDate:'2026-11-21',team:'PN',area:'EG',lines:[{...lines[0],number:'002'}],state:'ready'});
  record('file',{id:'f1',projectId:p.id,reportId:'r1',key:'a/f1',name:'Foto.jpg',mime:'image/jpeg'});
  const plan=open(`CREATE TABLE projects (id TEXT, project_number TEXT, order_number TEXT, project_email TEXT, measurement_email TEXT, invoice_email TEXT, foreman_id TEXT);
    CREATE TABLE resources (id TEXT, name TEXT);
    CREATE TABLE users (email TEXT, resource_id TEXT, access_role TEXT);
    INSERT INTO projects VALUES ('plan1','P1','','','bauleitung@example.test, zweite@example.test','rechnung@example.test; zweite@example.test','person-1');
    INSERT INTO resources VALUES ('person-1','Lukasz Gbel');
    INSERT INTO users VALUES ('ober@example.test','person-1','obermonteur'),('konto@example.test',NULL,'buchhaltung');`);
  const staff=open(`CREATE TABLE app_access (email TEXT, app TEXT, role TEXT);
    INSERT INTO app_access VALUES ('buero@example.test','rechnung',''),('monti@example.test','portal','');`);
  const objects=new Map(),env={DEV_IDENTITY:'1',DEV_EMAIL:'buero@example.test',MAIL_BRIDGE_URL:'https://mail.example.test',MAIL_BRIDGE_TOKEN:'test-only',ENCRYPTION_KEY:'test-only-key-0123456789',
    DB:d1(db),AUFMASS:d1(aufmass),PLAN:d1(plan),MA_DB:d1(staff),AUF_BUCKET:{async get(key){return key==='a/f1'?{body:'bild'}:null;}},BUCKET:{
    async put(key,value){objects.set(key,await new Response(value).arrayBuffer());},async get(key){return objects.has(key)?{body:objects.get(key),arrayBuffer:async()=>objects.get(key)}:null;},
    async delete(key){objects.delete(key);}
  }};
  const oldFetch=globalThis.fetch;
  let sent, inboxRequest, incoming=[];
  globalThis.fetch=async (input,options)=>{
    const url=new URL(input);
    if(url.hostname==='mail.example.test'&&url.pathname==='/project-send'){sent=JSON.parse(options.body);return Response.json({messageId:'<test@mock>'});}
    if(url.hostname==='mail.example.test'&&url.pathname==='/project-inbox'){inboxRequest=JSON.parse(options.body);return Response.json({messages:incoming});}
    throw new Error('Unerwarteter Abruf '+url.hostname);
  };
  try{
    const req=async(path,method='GET',body)=>{
      const headers={};
      if(body && !(body instanceof FormData))headers['content-type']='application/json';
      return worker.fetch(new Request('https://daso.test'+path,{method,headers,body:body?(body instanceof FormData?body:JSON.stringify(body)):undefined}),env);
    };
    const get=async(...args)=>{const response=await req(...args);const data=await response.json();assert.ok(response.ok,JSON.stringify(data));return data;};
    const overview='/api/measurements?week=2026-W48';
    assert.deepEqual((await get(overview)).reports.map(value=>value.week),['2026-W41','2026-W47','2026-W47']);
    const input={projectId:'p1',fromWeek:'2026-W48',toWeek:'2026-W48',reportIds:['r1']};
    const mark=(state,ids=['r2'])=>get('/api/report-marks','POST',{...input,reportIds:ids,state});
    await mark('sent');
    assert.equal((await get(overview)).reports.find(item=>item.id==='r2').mark,'sent');
    await mark('open');
    assert.equal((await get(overview)).reports.find(item=>item.id==='r2').mark,null);
    await mark('billed');
    assert.equal((await get(overview)).reports.find(item=>item.id==='r2').mark,'billed');
    for(const [email,status] of [['buero@example.test',200],['monti@example.test',403],['alt@example.test',403],['ober@example.test',403]]) {
      env.DEV_EMAIL=email;
      assert.equal((await req(overview)).status,status,email);
    }
    env.DEV_EMAIL='buero@example.test';
    const source=await get('/api/aufmass/p1');
    assert.deepEqual(source.reports.map(value=>value.id),['r1','r2','r3']);
    assert.equal(source.files[0].id,'f1');
    assert.doesNotMatch(JSON.stringify(source),/employeePrice|employeeFactor/);
    assert.equal(source.reports[0].lines[0].price,3450);
    assert.equal(await (await req('/api/files?id=f1')).text(),'bild');
    assert.equal((await req('/api/files?id=r1')).status,404);
    const original=await PDFDocument.create();
    original.addPage();original.addPage();original.addPage();
    const originalBytes=await original.save();
    // Picking only the Aufmaß must not fail: its Mehraufwand report is added to the summary automatically.
    const signedForm=new FormData();
    signedForm.append('projectId','p1');signedForm.append('reportId','r1');
    signedForm.append('file',new Blob([originalBytes],{type:'application/pdf'}),'unterschrieben.pdf');
    await get('/api/signed-reports','POST',signedForm);
    assert.equal((await get(overview)).reports.find(item=>item.id==='r1').signed.name,'unterschrieben.pdf');
    assert.equal((await req('/api/signed-reports/r1')).headers.get('content-type'),'application/pdf');
    const tooLarge=new FormData();
    tooLarge.append('projectId','p1');tooLarge.append('reportId','r1');
    tooLarge.append('file',new Blob([new Uint8Array(24_000_001)],{type:'application/pdf'}),'Zu groß.pdf');
    const refused=await req('/api/signed-reports','POST',tooLarge);
    assert.equal(refused.status,400);
    assert.match((await refused.json()).error,/Zu groß\.pdf.*MB/);
    const preview=await get('/api/selection','POST',input);
    assert.deepEqual(preview.reportIds,['r1','r3']);
    assert.equal(preview.signedSheets.length,1);
    assert.deepEqual([preview.fromDate,preview.toDate,preview.fromWeek],['2026-11-21','2026-11-21','2026-W47']);
    assert.equal((await req('/api/selection','POST',{...input,fromDate:'2026-11-22'})).status,400);
    const wide=await get('/api/selection','POST',{...input,fromDate:'2026-11-17',toDate:'2026-12-02'});
    assert.deepEqual([wide.fromWeek,wide.toWeek],['2026-W47','2026-W49']);
    assert.equal(preview.prior[0].value,8625);
    const [combined]=await assemble(await cumulativePdf(preview),[originalBytes]);
    const form=new FormData();
    form.append('selection',JSON.stringify({...input,reportIds:preview.reportIds}));
    form.append('parts',new Blob([combined],{type:'application/pdf'}),'Test.pdf');
    const batch=await get('/api/packets','POST',form),base='/api/packets/'+batch.id;
    assert.equal(batch.status,'draft');
    assert.equal(batch.parts[0].name,'KW 47 - Musterprojekt - Daso.pdf');
    assert.equal(batch.subject,'Daso Lüftungsbau GmbH - Aufmaß Musterprojekt KW 47');
    assert.deepEqual(batch.signedSheets,[{reportId:'r1',name:'unterschrieben.pdf'}]);
    assert.equal((await req('/api/signed-reports/r1','DELETE')).status,409);
    assert.match(batch.message,/Lukasz Gbel/);
    assert.deepEqual(batch.to,['bauleitung@example.test','zweite@example.test']);
    const saved=await req(base+'/parts/0?download=1');
    assert.match(saved.headers.get('content-disposition'),/filename="KW 47 - Musterprojekt - Daso.pdf"/);
    assert.equal((await PDFDocument.load(await saved.arrayBuffer())).getPageCount(),5);
    assert.equal((await req('/api/selection','POST',input)).status,409);
    assert.equal((await req('/api/report-marks','POST',{...input,state:'billed'})).status,409);
    const saveMail=imapFolder=>get('/api/settings','PUT',{kind:'mail',mail:{sender:'daso@example.test',smtpHost:'smtp.example.test',
      smtpPort:587,smtpSecurity:'starttls',imapHost:'imap.example.test',imapPort:993,imapSecurity:'tls',imapFolder}});
    await saveMail('Posteingang');
    await get('/api/inbox','POST');
    assert.equal(inboxRequest.mail.imapFolder,'INBOX');
    await saveMail('Archiv.Aufmaße');
    await get('/api/inbox','POST');
    assert.equal(inboxRequest.mail.imapFolder,'Archiv.Aufmaße');
    const invoiceBox=mail=>req('/api/settings','PUT',{kind:'invoiceMail',mail:{smtpHost:'smtp.example.test',smtpPort:465,smtpSecurity:'tls',
      imapHost:'imap.example.test',imapPort:993,imapSecurity:'tls',...mail}});
    const half=await invoiceBox({sender:'rechnung@example.test'});
    assert.equal(half.status,400);
    assert.match((await half.json()).error,/Passwort/);
    assert.equal((await invoiceBox({sender:'rechnung@example.test',password:'geheim'})).status,200);
    const both=await get('/api/settings');
    assert.equal(both.invoiceMail.passwordSet,true);
    assert.equal(both.invoiceMail.passwordSealed,undefined);
    assert.equal(both.mail.sender,'daso@example.test');
    assert.equal((await invoiceBox({sender:''})).status,200);
    assert.equal((await get('/api/settings')).invoiceMail.sender,undefined);
    await get('/api/settings','PUT',{kind:'invoiceText',texts:{invoice:'Rechnung {rechnung}'}});
    assert.equal((await get('/api/settings')).invoiceText,'Rechnung {rechnung}');
    await get('/api/settings','PUT',{kind:'invoiceText',texts:{invoice:' '}});
    assert.match((await get('/api/settings')).invoiceText,/anbei erhalten Sie/);
    assert.match(batch.message,/bis zum \{frist\}/);
    await get(base+'/send','POST',{to:'bauleitung@example.test',cc:'',message:batch.message,reviewDays:3});
    assert.doesNotMatch(sent.text,/\{frist\}/);
    assert.match(sent.text,/bis zum \d\d\.\d\d\.\d{4} per E-Mail/);
    assert.equal((await get('/api/settings')).review.days,3);
    assert.equal(sent.subject,batch.subject);
    assert.deepEqual(sent.project,{id:p.id,name:p.name});
    assert.equal(sent.attachments[0].name,batch.parts[0].name);
    assert.match(sent.text,/Aufmaß-Referenz: \[AV-/);
    // no return within the review period: one reminder with a further period
    const sentPacket=await get(base);
    assert.equal(sentPacket.reviewDays,3);
    assert.equal((await get('/api/open-items')).reviews.length,0);
    assert.equal((await req(base+'/review-reminder','POST')).status,409);
    db.prepare("UPDATE batches SET data=json_set(data,'$.reviewDue','2020-01-01') WHERE id=?").run(batch.id);
    assert.equal((await get('/api/open-items')).reviews.length,1);
    const reminded=await get(base+'/review-reminder','POST');
    assert.match(sent.subject,/^Erinnerung: /);
    assert.match(sent.text,/weitere Frist bis zum \d\d\.\d\d\.\d{4}/);
    assert.equal(sent.attachments.length,1);
    assert.ok(reminded.reviewReminder.until);
    assert.equal((await get('/api/open-items')).reviews.length,0);
    assert.equal((await req(base+'/review-reminder','POST')).status,409);
    incoming=[{packetId:batch.id,id:'<reply@mock>',sender:'bauleitung@example.test',subject:'AW: '+batch.subject}];
    assert.equal((await get('/api/inbox','POST')).matched,1);
    assert.deepEqual(inboxRequest.batches[0].messageIds,['<test@mock>']);
    assert.equal((await get('/api/inbox','POST')).matched,0);
    incoming=[];
    const reply=new FormData();
    reply.append('files',new Blob([Uint8Array.from({length:30000},(_,i)=>[0x89,0x50,0x4e,0x47][i]??0)],{type:'image/png'}),'Foto.png');
    assert.equal((await get('/api/invoice-recipients'))[p.id],'rechnung@example.test, zweite@example.test');
    const received=await get(base+'/replies','POST',reply);
    assert.equal(received.status,'received');
    assert.equal(received.replies.at(-1).attachments[0].name,'Foto.png');
    // Parts of a large return arrive in several requests and are added to the same reply.
    const more=new FormData();
    more.append('files',new Blob([new Uint8Array([1,2,3])],{type:'application/pdf'}),'Teil 2.pdf');
    more.append('into',received.replies.at(-1).id);
    const extended=await get(base+'/replies','POST',more);
    assert.equal(extended.replies.length,received.replies.length);
    assert.deepEqual(extended.replies.at(-1).attachments.map(f=>f.name),['Foto.png','Teil 2.pdf']);
    const bigReply=new FormData();
    bigReply.append('files',new Blob([new Uint8Array(24_000_001)],{type:'application/pdf'}),'geprüft.pdf');
    const rejected=await req(base+'/replies','POST',bigReply);
    assert.equal(rejected.status,400);
    assert.match((await rejected.json()).error,/geprüft\.pdf.*MB.*selbst auf/);
    await get(base+'/status','POST',{action:'corrected'});
    const corrected=await get(base+'/status','POST',{action:'accept-correction',note:'Freigegeben im Musterprojekt',
      lines:[{...preview.lines[0],quantity:2,value:6900}]});
    assert.equal(corrected.status,'approved');
    assert.equal(corrected.lines[0].value,6900);
    assert.match(await (await req(base+'/invoice.csv')).text(),/69/);
    const issued=await get(base+'/status','POST',{action:'billed',note:'Musterrechnung',date:'2026-11-21',amount:'82,11'});
    assert.equal(issued.status,'billed');
    assert.equal(issued.invoice.amount,8211);
    assert.equal(euroCents('3,01'),301);
    assert.equal(euroCents('7.475,00'),747500);
    assert.equal(euroCents('1.000'),null);
    assert.equal(euroCents('3,010'),null);
    const book=(type,amount,note='',id=crypto.randomUUID())=>get(base+'/payments','POST',{action:'book',type,amount,note,id,date:'2026-11-21'});
    const reference=crypto.randomUUID();
    await book('payment','58,11','Überweisung',reference);
    await book('payment','58,11','Überweisung',reference);
    await book('discount','2');
    await book('retention','10');
    const withShortfall=await book('shortfall','12','Differenz noch offen');
    assert.deepEqual(invoiceAccount(withShortfall.invoice,6900),{amount:8211,paid:5811,held:1000,open:1200,discount:200,credit:0,status:'Teilbezahlt'});
    assert.equal((await req(base+'/status','POST',{action:'unbill'})).status,409);
    const remaining=await book('payment','12');
    assert.equal(invoiceAccount(remaining.invoice,6900).status,'Sicherheit offen');
    const released=await book('release','10');
    assert.equal(invoiceAccount(released.invoice,6900).status,'Bezahlt');
    const creditForm=()=>{
      const form=new FormData();
      for(const [key,value] of Object.entries({packetId:issued.id,number:'GS-1',date:'2026-11-22',amount:'34,50',note:'Mengenkorrektur'})) form.append(key,value);
      const row=preview.lines[0];
      form.append('lines',JSON.stringify([{number:row.number,description:row.description,unit:row.unit,quantity:1,price:3450}]));
      form.append('files',new File([new Uint8Array([37,80,68,70])],'gutschrift.pdf',{type:'application/pdf'}));
      return form;
    };
    const credited=await get('/api/credits','POST',creditForm());
    assert.equal(invoiceAccount(credited.invoice,6900).credit,3450);
    assert.equal(invoiceAccount(credited.invoice,6900).open,-3450);
    assert.equal(credited.invoice.credits[0].files[0].key,undefined);
    // The next cumulated Aufmaß starts from the corrected quantity: 2 invoiced minus 1 credited.
    record('report',{...r,id:'r4'});
    const next=await get('/api/selection','POST',{...input,reportIds:['r4']});
    const bisher=next.prior.filter(line=>line.number===preview.lines[0].number).reduce((n,line)=>n+line.quantity,0);
    const invoicedQuantity=issued.lines.filter(line=>line.number===preview.lines[0].number).reduce((n,line)=>n+line.quantity,0);
    const marked=preview.prior.filter(line=>line.number===preview.lines[0].number).reduce((n,line)=>n+line.quantity,0);
    assert.equal(bisher,marked+invoicedQuantity-1);
    aufmass.prepare('DELETE FROM records WHERE id=?').run('r4');
    assert.equal((await get('/api/projects/p1/closing')).net,12075);
    assert.equal((await req(base+'/credits/'+credited.invoice.credits[0].id+'/0')).status,200);
    assert.equal((await req('/api/credits','POST',creditForm())).status,409);
    const wrongSum=creditForm();wrongSum.set('amount','10,00');
    assert.equal((await req('/api/credits','POST',wrongSum)).status,409);
    const edit=creditForm(), row=preview.lines[0];
    edit.set('replaceId',credited.invoice.credits[0].id);edit.set('amount','5,00');edit.delete('files');
    edit.set('lines',JSON.stringify([{number:row.number,quantity:0,price:3450,value:500}]));
    const edited=await get('/api/credits','POST',edit);
    assert.equal(invoiceAccount(edited.invoice,6900).credit,500);
    const [old,current]=edited.invoice.credits;
    assert.equal(old.replaced,true);
    assert.equal(current.lines[0].value,500);
    assert.equal(current.files.length,1);
    assert.equal((await get('/api/projects/p1/closing')).net,15025);
    const undone=await get(base+'/credits/void','POST',{id:current.id});
    assert.equal(invoiceAccount(undone.invoice,6900).open,0);
    assert.equal((await get('/api/projects/p1/closing')).net,15525);
    const retention=released.invoice.entries.find(row=>row.type==='retention');
    assert.equal((await req(base+'/payments','POST',{action:'void',id:retention.id})).status,409);
    const closing='/api/projects/p1/closing';
    const draft=await get(closing,'PUT',{reference:'SR-2026-001',invoiceDate:'2026-11-23',periodFrom:'2026-10-01',periodTo:'2026-11-21',additions:'001',positionOrder:'001'});
    assert.equal(draft.net,15525);
    const summary=await req('/api/projects/p1/overview.pdf');
    assert.equal(summary.status,200);
    let shown='';
    for(const [,stream] of Buffer.from(await summary.arrayBuffer()).toString('latin1').matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
      let plain;try{plain=inflateSync(Buffer.from(stream,'latin1')).toString('latin1');}catch{continue;}
      for(const [,hex] of plain.matchAll(/<([0-9A-F]+)>\s*Tj/g)) shown+=Buffer.from(hex,'hex').toString('latin1')+' ';
    }
    assert.match(shown,/Kumulierte/);
    assert.doesNotMatch(shown.replaceAll('Musterrechnung',''),/rechnung/i);
    const invoiced=await get(base);
    const correction=(total,rows)=>{
      const form=new FormData();
      form.append('total',total);form.append('lines',JSON.stringify(rows));
      form.append('files',new File([new Uint8Array([37,80,68,70])],'rechnung.pdf',{type:'application/pdf'}));
      return form;
    };
    const unchanged=invoiced.lines.map(row=>({quantity:row.quantity,price:row.price}));
    assert.equal((await req(base+'/correction','POST',correction('1,00',unchanged))).status,409);
    const corrected2=await get(base+'/correction','POST',correction('34,50',unchanged.map(row=>({...row,quantity:1}))));
    assert.equal(corrected2.packet.invoice.amount,3450);
    assert.equal(corrected2.packet.invoice.correction.files[0].key,undefined);
    assert.equal((await get('/api/projects/p1/closing')).net,12075);
    assert.equal((await get(base+'/correction/undo','POST')).invoice.amount,8211);
    const added=correction('74,00',[...unchanged,{number:'099',description:'Aus dem LV',unit:'Stk',quantity:1,price:500}]);
    added.delete('files');
    added.set('total',((invoiced.lines.reduce((n,l)=>n+l.value,0)+500)/100).toFixed(2));
    const withExtra=await get(base+'/correction','POST',added);
    assert.equal(withExtra.packet.invoice.correction.added.at(-1).number,'099');
    await get(base+'/correction/undo','POST');
    const mailForm=new FormData();
    mailForm.append('to','buchhaltung@kunde.example');
    mailForm.append('file',new File([new Uint8Array([37,80,68,70])],'RE-1.pdf',{type:'application/pdf'}));
    const mailed=await get(base+'/invoice-send','POST',mailForm);
    assert.deepEqual(sent.to,['buchhaltung@kunde.example']);
    assert.match(sent.subject,/Rechnung Musterrechnung/);
    assert.doesNotMatch(sent.subject,/\[/);
    assert.equal(mailed.invoice.sent.length,1);
    assert.equal(mailed.invoice.files[0].key,undefined);
    assert.equal((await get('/api/projects/p1/closing')).net,15525);
    assert.equal(draft.totals.paid,8011);
    assert.equal(draft.totals.open,0);
    assert.equal(draft.lines[0].addition,true);
    assert.equal(draft.manualReports,1);
    assert.equal(draft.batches[0].files.length,1);
    assert.equal(draft.batches[0].proofs.length,2);
    const closingExport=await req(closing+'.pdf?download=1');
    assert.match(closingExport.headers.get('Content-Disposition'),/Schlussrechnung-Entwurf-Musterprojekt\.pdf/);
    assert.ok((await PDFDocument.load(await closingExport.arrayBuffer())).getPageCount()>=4);
    for(const entry of [...released.invoice.entries].reverse()) await get(base+'/payments','POST',{action:'void',id:entry.id});
    assert.equal((await get(base+'/status','POST',{action:'unbill'})).status,'approved');
    assert.equal((await get(base+'/status','POST',{action:'reopen-correction'})).status,'corrected');
  }finally{globalThis.fetch=oldFetch;db.close();}
});

test('contacts ticked for Aufmaß become the recipients, with project mail and foreman in copy', async () => {
  const {displayProject}=await import('../src/worker/source.mjs');
  const plan=[{id:'p1',project_email:'projekt@daso.de',measurement_email:'alt@kunde.de',foreman_email:'Ober@daso.de',contact_emails:['a@kunde.de','b@kunde.de']},
    {id:'p2',project_email:'projekt@daso.de',measurement_email:'alt@kunde.de',foreman_email:'ober@daso.de',contact_emails:[]}];
  const picked=displayProject({id:'x',planId:'p1',cc:'ober@daso.de, extra@daso.de'},plan);
  assert.equal(picked.to,'a@kunde.de, b@kunde.de');
  assert.equal(picked.cc,'ober@daso.de, extra@daso.de, projekt@daso.de');
  const fallback=displayProject({id:'y',planId:'p2',cc:'x@daso.de'},plan);
  assert.equal(fallback.to,'alt@kunde.de');
  assert.equal(fallback.cc,'x@daso.de');
});
