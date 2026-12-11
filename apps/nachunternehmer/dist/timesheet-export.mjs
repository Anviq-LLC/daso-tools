import {PDFDocument,StandardFonts,rgb} from './vendor/pdf-lib.min.mjs';
import {teamTable} from './sheet-teams.mjs';
// The built-in PDF font has no Polish letters, so fall back to the base letter instead of a dash
const safe=s=>String(s??'').replace(/ł/g,'l').replace(/Ł/g,'L').replace(/[^\x20-\x7e\xa0-\xff]/g,c=>{const base=c.normalize('NFD')[0];return base<='~'?base:'-'});
function wrapNote(text,font,size,width){
 const lines=[];
 for(const paragraph of text.split(/\r\n?|\n/).map(safe)){
  let current='';
  for(const character of paragraph){
   if(current&&font.widthOfTextAtSize(current+character,size)>width){
    const split=current.lastIndexOf(' ');
    lines.push(split>0?current.slice(0,split):current);
    current=split>0?current.slice(split+1):'';
   }
   current+=character;
  }
  lines.push(current);
 }
 return lines;
}
export function sheetFilename({firm,project,week},index=0){const [year,kw]=week.split('-W');const clean=s=>String(s??'').replace(/[<>:"/\\|?*\x00-\x1f]/g,'-').replace(/\s+/g,' ').trim();return `KW ${kw}-${year} ${clean(firm).slice(0,70)} ${clean(project).slice(0,100)} Stundennachweis${index?' '+(index+1):''}.pdf`;}
export async function timesheetPdf(sheet){
 const pdf=await PDFDocument.create(),font=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
 let logo=null;try{const r=await fetch('daso-logo.png');if(r.ok)logo=await pdf.embedPng(new Uint8Array(await r.arrayBuffer()))}catch{}
 const W=841.89,H=595.28,M=40,ink=rgb(.12,.18,.25),grey=rgb(.42,.45,.52),accent=rgb(.35,.25,.7);
 const euro=c=>c===null?'Offen':(c/100).toLocaleString('de-DE',{minimumFractionDigits:2,maximumFractionDigits:2})+' EUR';
 const hrs=m=>m===null||m===undefined?'-':(m/60).toLocaleString('de-DE',{maximumFractionDigits:2})+' Std.';
 let page,y;const next=()=>{page=pdf.addPage([W,H]);y=H-45;};next();
 const put=(t,x,size=9,strong=false,color=ink)=>page.drawText(safe(t),{x,y,size,font:strong?bold:font,color});
 const putRight=(t,xr,size=9,strong=false,color=ink)=>{const f=strong?bold:font,v=safe(t);page.drawText(v,{x:xr-f.widthOfTextAtSize(v,size),y,size,font:f,color});};
 const need=h=>{if(y-h<45)next();};
 const [year,kw]=String(sheet.week).split('-W');
 if(logo){const h=34,w=logo.width*h/logo.height;page.drawImage(logo,{x:M,y:y-h+10,width:w,height:h});}else put('Daso Lüftungsbau GmbH',M,14,true);
 putRight('WOCHENSTUNDENZETTEL',W-M,11,true);y-=14;putRight(`KW ${kw} / ${year}`,W-M,10);y-=18;
 page.drawLine({start:{x:M,y},end:{x:W-M,y},thickness:1.5,color:accent});y-=26;
 put('Stunden- und Abrechnungsübersicht',M,16,true);y-=26;
 const col=(W-2*M)/4,details=[['Auftraggeber','Daso Lüftungsbau GmbH'],['Nachunternehmer',sheet.firm],['Projekt',sheet.project],['Zeitraum',sheet.period]];
 const wrapped=details.map(([,v])=>wrapNote(String(v),font,9,col-12));const top=y;
 details.forEach(([k],i)=>{y=top;put(k,M+i*col,9,true);y-=12;for(const l of wrapped[i]){put(l,M+i*col,9);y-=12;}});
 y=top-12-12*Math.max(...wrapped.map(w=>w.length))-14;
 const days=sheet.days||[...new Set(sheet.rows.map(r=>r.day||r.date))].sort(),names=['So','Mo','Di','Mi','Do','Fr','Sa'];
 const dayRight=i=>M+150+60*(i+1),hoursRight=M+150+60*days.length+70,costRight=W-M;
 const dayLabel=d=>{const dt=new Date(d+'T00:00:00Z');return names[dt.getUTCDay()]+' '+String(dt.getUTCDate()).padStart(2,'0')+'.'+String(dt.getUTCMonth()+1).padStart(2,'0')+'.';};
 page.drawRectangle({x:M,y:y-5,width:W-2*M,height:16,color:rgb(.95,.94,.98)});
 put('Team laut Aufmaß',M+4,8,true);days.forEach((d,i)=>putRight(dayLabel(d),dayRight(i)-4,8,true));putRight('Stunden',hoursRight-4,8,true);putRight('Kosten',costRight-4,8,true);y-=18;
 for(const t of teamTable(sheet.rows,days,sheet.membersOf)){
  need(16);put(safe(t.team||'Team nicht übermittelt').slice(0,30)+(t.estimated?' (geschätzt)':'')+(t.manual?' (bearbeitet)':''),M+4,9,true);
  t.days.forEach((m,i)=>putRight(hrs(m),dayRight(i)-4,8));putRight(hrs(t.minutes),hoursRight-4,9,true);putRight(euro(t.costCents),costRight-4,9,true);y-=14;
  for(const m of t.members){need(13);put(m.name.slice(0,34),M+16,8,false,grey);m.days.forEach((v,i)=>putRight(hrs(v),dayRight(i)-4,8,false,grey));putRight(hrs(m.total),hoursRight-4,8,false,grey);y-=12;}
  page.drawLine({start:{x:M,y:y+4},end:{x:W-M,y:y+4},thickness:.5,color:rgb(.85,.86,.9)});y-=4;
 }
 y-=8;const line=(t,size=10,strong=false)=>{need(size+10);put(t,M,size,strong);y-=size+7;};
 line('Erfasste Teamstunden: '+(sheet.minutes===null?'Offen':(sheet.minutes/60).toLocaleString('de-DE')+' Std.'),10,true);
 if(sheet.adjustmentTitle)line(sheet.adjustmentTitle,10,true);for(const a of sheet.adjustments||[])line(a);
 if(sheet.adjustmentNote)for(const n of wrapNote('Notiz: '+sheet.adjustmentNote,font,9,W-2*M))line(n,9);
 line('Wochenpauschale netto: '+euro(sheet.costCents),12,true);y-=4;
 line('Stundenbestätigung',9,true);
 for(const n of wrapNote('Hiermit bestätigt Daso Lüftungsbau GmbH die aufgeführten Teamstunden; fehlende Angaben sind ausdrücklich offen und nicht als Null bestätigt. Diese Übersicht gilt für dieses Projekt und den ausgewiesenen Zeitraum. Die Netto-Abrechnungssumme dient als Grundlage der Rechnung des Nachunternehmers.',font,8,W-2*M))line(n,8);
 return pdf.save();
}
// One PDF for a longer period: a page per week and the total at the end.
export async function rangeTimesheetPdf(sheets,totalCents){
 const pdf=await PDFDocument.create(),font=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
 for(const sheet of sheets){const part=await PDFDocument.load(await timesheetPdf(sheet));for(const p of await pdf.copyPages(part,part.getPageIndices()))pdf.addPage(p);}
 const euro=c=>c===null?'Offen':(c/100).toLocaleString('de-DE',{minimumFractionDigits:2,maximumFractionDigits:2})+' EUR';
 const page=pdf.addPage([841.89,595.28]);let y=540;
 const put=(t,size=10,f=font)=>{page.drawText(safe(t),{x:40,y,size,font:f});y-=size+9;};
 put('Zusammenfassung Zeitraum',16,bold);put(sheets[0].firm+' · '+sheets[0].project);y-=8;
 for(const s of sheets)put(`KW ${s.week.slice(-2)} (${s.period}): ${euro(s.costCents)}`);
 y-=8;put('Summe netto: '+euro(totalCents),13,bold);
 return pdf.save();
}
function crc32(bytes){let crc=0xffffffff;for(const b of bytes){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}return(crc^0xffffffff)>>>0;}
export function zipFiles(files){const encoder=new TextEncoder(),parts=[],central=[];let offset=0;const header=(len)=>{const b=new Uint8Array(len);return[b,new DataView(b.buffer)];};for(const f of files){const name=encoder.encode(f.name),data=new Uint8Array(f.bytes),crc=crc32(data);const[b,v]=header(30);v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,0x800,true);v.setUint32(14,crc,true);v.setUint32(18,data.length,true);v.setUint32(22,data.length,true);v.setUint16(26,name.length,true);parts.push(b,name,data);const[c,w]=header(46);w.setUint32(0,0x02014b50,true);w.setUint16(4,20,true);w.setUint16(6,20,true);w.setUint16(8,0x800,true);w.setUint32(16,crc,true);w.setUint32(20,data.length,true);w.setUint32(24,data.length,true);w.setUint16(28,name.length,true);w.setUint32(42,offset,true);central.push(c,name);offset+=30+name.length+data.length;}const size=central.reduce((s,b)=>s+b.length,0),[end,v]=header(22);v.setUint32(0,0x06054b50,true);v.setUint16(8,files.length,true);v.setUint16(10,files.length,true);v.setUint32(12,size,true);v.setUint32(16,offset,true);const out=new Uint8Array(offset+size+22);let p=0;for(const b of [...parts,...central,end]){out.set(b,p);p+=b.length;}return out;}
