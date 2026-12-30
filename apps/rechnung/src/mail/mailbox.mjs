import PostalMime from 'postal-mime';
import {openImap} from './imap.mjs';
import {sendSmtp} from './smtp.mjs';
import {buildMessage} from './message.mjs';

const HEAD_BYTES=65_536;
const REFERENCE=/\[AV-[0-9A-F]{12}\]/gi;
const FORMATS=new Set(['application/pdf','image/jpeg','image/png','image/webp']);
const SIGNATURE_NAME=/(^|[^a-z])(logo|facebook|instagram|linkedin|xing|twitter|youtube|tiktok|banner|siegel|icon|signatur|signature|avatar|profil)|^image\d{3}\.\w+$/i;
// Logos, social icons and other signature images are not part of a customer return.
export const isSignatureFile=({name='',type='',size=0,inline=false})=>type!=='application/pdf'&&(SIGNATURE_NAME.test(name)||size<20_000||inline&&size<100_000);
const bytesToBase64=bytes=>{let out='';for(let i=0;i<bytes.length;i+=12288)out+=btoa(String.fromCharCode(...bytes.subarray(i,i+12288)));return out;};

export function projectFolders(base,sep,project) {
  const name=project.name.normalize('NFC').replaceAll(sep,sep==='·'?'–':'·').replace(/[\x00-\x1f\x7f*%]/g,' ').trim()||project.id;
  const sent=base+sep+name;
  return {sent,returned:sent+' Rücklauf Kunde'};
}
const hasMessageId=async(imap,folder,id)=>{await imap.select(folder,true);return (await imap.search('HEADER Message-ID '+JSON.stringify(id))).length>0;};

// Sends through SMTP, then files a copy in the project folder when an IMAP login is available.
export async function sendAndFile({open,settings,password,mail,project}) {
  const domain=settings.sender.split('@')[1];
  const messageId='<av.'+mail.key.replace(/[^a-zA-Z0-9_-]/g,'_')+'@'+domain+'>';
  const message=buildMessage({from:settings.sender,fromName:settings.senderName,to:mail.to,cc:mail.cc,subject:mail.subject,text:mail.text,attachments:mail.attachments,messageId,receipt:mail.receipt});
  if (message.length>(settings.messageLimit??36_000_000)) throw Object.assign(new Error('size'),{userMessage:'Die E-Mail ist zu groß. Bitte die PDF-Datei in kleinere Teile aufteilen.'});
  const io=await open({host:settings.smtpHost,port:settings.smtpPort,security:settings.smtpSecurity});
  await sendSmtp(io,{host:settings.smtpHost,security:settings.smtpSecurity,user:settings.smtpUser||settings.sender,password,sender:settings.sender,
    recipients:[...mail.to,...(mail.cc??[])],message,receipt:mail.receipt},mail.submitted);
  let filed=true;
  if (project&&settings.imapHost) {
    try {
      const imap=await openImap(await open({host:settings.imapHost,port:settings.imapPort,security:settings.imapSecurity}),{security:settings.imapSecurity,user:settings.imapUser||settings.sender,password});
      try {
        const sep=await imap.separator(), {sent}=projectFolders(settings.imapFolder||'INBOX',sep,project);
        await imap.ensure(sent);
        if (!(await hasMessageId(imap,sent,messageId))) await imap.append(sent,message);
      } finally {await imap.logout();}
    } catch {filed=false;}
  }
  return {messageId,filed};
}

// Reads recent mail for the pending batches, files replies in the project folder and returns the new ones.
// Read and delivery confirmations are not replies from the customer.
export function receiptOf(mail,raw) {
  const type=mail.headers?.find(header=>header.key==='content-type')?.value??'';
  if (!/multipart\/report/i.test(type)) return null;
  const source=typeof raw==='string'?raw:new TextDecoder('latin1').decode(raw);
  if (/disposition-notification/i.test(type)) return {kind:'read',source};
  const action=source.match(/^Action:\s*(\w+)/im)?.[1]?.toLowerCase();
  return {kind:action==='failed'?'failed':action==='delayed'?'delayed':'delivered',source};
}

export async function readReplies({open,settings,password,batches}) {
  const imap=await openImap(await open({host:settings.imapHost,port:settings.imapPort,security:settings.imapSecurity}),{security:settings.imapSecurity,user:settings.imapUser||settings.sender,password});
  const messages=[];let unmatched=0,bytesLeft=16_000_000;
  try {
    const base=settings.imapFolder||'INBOX';
    await imap.select(base,true);
    const since=new Date(Date.now()-45*864e5), months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    const uids=(await imap.search('SINCE '+since.getUTCDate()+'-'+months[since.getUTCMonth()]+'-'+since.getUTCFullYear())).slice(-30).reverse();
    const sep=await imap.separator(), targets=new Map(), found=[], proofs=[];
    // Only the start of each mail is read to find the matching send; full mails (attachments) are loaded one at a time afterwards.
    for (const uid of uids) {
      const raw=await imap.fetch(uid,HEAD_BYTES);
      if (!raw) continue;
      const mail=await PostalMime.parse(raw);
      const sender=(mail.from?.address||'').toLowerCase();
      const receipt=receiptOf(mail,raw);
      if (receipt) {
        // Our Message-IDs start with the packet id, which also covers invoices, reminders and dunning letters.
        const batch=batches.find(item=>receipt.source.includes('<av.'+item.id)||item.messageIds.some(id=>receipt.source.includes(id)));
        if (!batch||receipt.kind==='delayed') continue;
        const id=mail.messageId||'imap:'+uid, known=batch.knownReplies.includes(id);
        if (mail.messageId||!known) proofs.push({uid,id,project:batch.project});
        const kind=receipt.source.split('<av.'+batch.id+'-')[1]?.match(/^(part|invoice|dunning|review-reminder|review)/)?.[1];
        const about={part:'Aufmaß',invoice:'Rechnung',dunning:'Mahnung','review-reminder':'Erinnerung',review:'Freigabe-Anfrage'}[kind]??'';
        if (!known) messages.push({id,packetId:batch.id,receipt:receipt.kind,about,sender,receivedAt:mail.date?new Date(mail.date).toISOString():new Date().toISOString()});
        continue;
      }
      if (sender===settings.sender.toLowerCase()) continue;
      const references=(String(mail.references||'')+' '+String(mail.inReplyTo||'')).match(/<[^>]+>/g)??[];
      const subject=mail.subject||'', text=(mail.text||'').slice(0,12000);
      const codes=new Set((subject+'\n'+text).toUpperCase().match(REFERENCE)??[]);
      if (!references.length&&!codes.size) continue;
      const open=batches.filter(batch=>!batch.receiptsOnly);
      const byId=open.filter(batch=>references.some(ref=>batch.messageIds.includes(ref)));
      const batch=byId.length===1?byId[0]:byId.length?null:codes.size===1?open.find(item=>'['+item.ref+']'===[...codes][0]):null;
      if (!batch) {unmatched++;continue;}
      const id=mail.messageId||'imap:'+uid;
      const folders=projectFolders(base,sep,batch.project);
      if (!targets.has(folders.returned)) {await imap.ensure(folders.returned);targets.set(folders.returned,true);}
      found.push({uid,batch,id,date:mail.date,sender,subject,text,references,folder:folders.returned});
    }
    // Delivery and read confirmations are kept as evidence below the project folder.
    for (const proof of proofs) try {
      const {sent}=projectFolders(base,sep,proof.project), folder=sent+sep+'Bestätigungen';
      if (!targets.has(folder)) {await imap.ensure(sent);await imap.ensure(folder);targets.set(folder,true);}
      await imap.select(folder,true);
      const copied=(await imap.search('HEADER Message-ID '+JSON.stringify(proof.id))).length>0;
      await imap.select(base,true);
      if (!copied) await imap.copy(proof.uid,folder);
    } catch {
      // Filing is retried on the next run and must not hold back customer replies.
      await imap.select(base,true);
    }
    for (const item of found) {
      await imap.select(item.folder,true);
      const copied=(await imap.search('HEADER Message-ID '+JSON.stringify(item.id))).length>0;
      await imap.select(base,true);
      if (!copied) await imap.copy(item.uid,item.folder);
      if (item.batch.knownReplies.includes(item.id)) continue;
      const attachments=[], full=await imap.fetch(item.uid);
      for (const part of full?(await PostalMime.parse(full)).attachments??[]:[]) {
        const content=new Uint8Array(part.content);
        if (!FORMATS.has(part.mimeType)||!content.length||content.length>Math.min(bytesLeft,10_000_000)) continue;
        if (isSignatureFile({name:part.filename||'',type:part.mimeType,size:content.length,inline:!!part.related||part.disposition==='inline'})) continue;
        bytesLeft-=content.length;
        attachments.push({type:part.mimeType,name:part.filename||'Ruecklauf',content:bytesToBase64(content)});
      }
      messages.push({id:item.id,sender:item.sender,packetId:item.batch.id,subject:item.subject,references:item.references,attachments,
        receivedAt:item.date?new Date(item.date).toISOString():new Date().toISOString(),text:item.text});
    }
  } finally {await imap.logout();}
  return {messages,unmatched};
}
