import {PDFArray, PDFDocument, PDFName, StandardFonts, rgb} from 'pdf-lib';
import {zipSync,strToU8} from 'fflate';
import {compareLines,euro,quantity,sum,today,weekLabel} from './model.mjs';

export const expiredSentence='Trotz vertraglicher Prüffrist und Nachfrist vom Kunden nicht bemängelt oder korrigiert zurückgesendet, somit für die Rechnung vollständig akzeptiert.';
const signField=PDFName.of('DasoSign');

const ink = rgb(.09,.13,.22), purple = rgb(.28,.16,.77), pale = rgb(.95,.94,.99);
const clean = value => String(value ?? '').replace(/[\u2010-\u2015]/g,'-').replace(/[^\x20-\x7e\xa0-\xff€]/g,' ');
const euroText = cents => euro(cents).replace(/\u00a0/g,' ');
const dateLabel = value => (value || '').split('-').reverse().join('.');
async function tablePdf(title, project, subtitle, columns, rows, summary, footer) {
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page, y;
  function draw(value,x,y,{size=9,font=regular,color=ink}={}) {
    page.drawText(clean(value),{x,y,size,font,color});
  }
  function wrap(value, width) {
    const lines = [];
    let line = '';
    for (const word of clean(value).split(' ')) {
      if (regular.widthOfTextAtSize((line+' '+word).trim(),9) <= width) { line = (line+' '+word).trim(); continue; }
      if (line) lines.push(line);
      line = word;
      while (regular.widthOfTextAtSize(line,9)>width && line.length>1) {
        let count = line.length-1;
        while (count>1 && regular.widthOfTextAtSize(line.slice(0,count),9)>width) count--;
        lines.push(line.slice(0,count));
        line = line.slice(count);
      }
    }
    return [...lines,line];
  }
  function newPage() {
    page = pdf.addPage([842,595]);
    page.drawRectangle({x:32,y:548,width:25,height:3,color:purple});
    draw('Daso Lüftungsbau',65,545,{font:bold,size:10});
    draw(title,32,508,{size:23,font:bold,color:purple});
    draw(project.name + (project.number ? '   ·   '+project.number : ''),32,486,{size:12,font:bold});
    draw(subtitle,32,468);
    page.drawRectangle({x:32,y:418,width:778,height:34,color:pale});
    summary.forEach(([label,value],index)=>{
      const x = 43 + index*(summary.length===1 ? 0 : 252);
      draw(label,x,439,{size:8});
      draw(value,x,426,{font:bold,size:10});
    });
    y=394;
    let x=33;
    for (const [label,width] of columns) {
      draw(label,x,y,{font:bold,size:8.5});
      x+=width;
    }
    y-=18;
  }
  newPage();
  for (const [index,row] of rows.entries()) {
    const wrapped = row.map((v,i)=>wrap(v,columns[i][1]-9).slice(0,12));
    const lineHeight = Math.max(...wrapped.map(lines=>lines.length))*11+8;
    if (y-lineHeight < 44) newPage();
    if (index%2===0) page.drawRectangle({x:32,y:y-lineHeight+12,width:778,height:lineHeight,color:pale});
    let x=33;
    for (const [c,lines] of wrapped.entries()) {
      lines.forEach((line,i)=>draw(line,x,y-i*11));
      x+=columns[c][1];
    }
    y-=lineHeight;
  }
  pdf.getPages().forEach((p,i)=>{
    page=p;
    draw(footer,32,26,{size:8});
    draw('Seite '+(i+1)+' / '+pdf.getPageCount(),730,26,{size:8});
  });
  return pdf.save({useObjectStreams:true});
}

const red = rgb(.78,.08,.08);
const kindLabel = {measurement:'Aufmaß',extra:'Mehraufwand',timesheet:'Stundenaufmaß'};
const periodText = packet => packet.fromDate&&packet.toDate
  ? dateLabel(packet.fromDate)+' bis '+dateLabel(packet.toDate)
  : weekLabel(packet.fromWeek)+(packet.fromWeek!==packet.toWeek?' bis '+weekLabel(packet.toWeek):'');
export function sheetLabel(report) {
  const days = report.date===(report.endDate||report.date) ? dateLabel(report.date) : dateLabel(report.date)+' bis '+dateLabel(report.endDate);
  return [kindLabel[report.kind]||'Aufmaß',days,report.team,report.area].filter(Boolean).join(' · ');
}
export const signedNote = 'Bereits vorab vom Kunden geprüft und unterschrieben';

// Page listing every Aufmaß, followed by the signature block for the whole summary.
async function confirmationPdf(packet, sheets, firstPage) {
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page, y;
  const draw = (value,x,yy,{size=9,font=regular,color=ink}={}) => page.drawText(clean(value),{x,y:yy,size,font,color});
  const fit = (value,width,size=9) => {
    let text = clean(value);
    while (text.length>1 && regular.widthOfTextAtSize(text,size)>width) text = text.slice(0,-2);
    return text===clean(value) ? text : text.trimEnd()+'...';
  };
  const head = () => {
    page = pdf.addPage([842,595]);
    page.drawRectangle({x:32,y:548,width:25,height:3,color:purple});
    draw('Daso Lüftungsbau',65,545,{font:bold,size:10});
    draw('Bestätigung der Aufmaße',32,508,{size:23,font:bold,color:purple});
    draw(packet.project.name+(packet.project.number ? '   ·   '+packet.project.number : ''),32,486,{size:12,font:bold});
    draw('Zeitraum '+periodText(packet),32,468);
    y = 438;
  };
  const columns = [['Nr.',32],['Aufmaß',60],['Seite',640]];
  const tableHead = () => {
    page.drawRectangle({x:32,y:y-8,width:778,height:24,color:pale});
    for (const [label,x] of columns) draw(label,x+4,y,{font:bold,size:8.5});
    y -= 30;
  };
  head(); tableHead();
  for (const [index,sheet] of sheets.entries()) {
    if (y < 80) { head(); tableHead(); }
    const pages = sheet.pages ? (sheet.pages>1 ? (firstPage+sheet.start)+'-'+(firstPage+sheet.start+sheet.pages-1) : String(firstPage+sheet.start)) : '';
    if (index%2===0) page.drawRectangle({x:32,y:y-7,width:778,height:22,color:pale});
    draw(String(index+1),36,y);
    draw(fit(sheet.label,sheet.signed?470:570),64,y);
    draw(pages,644,y);
    if (sheet.signed) draw('Vorab unterschrieben',540,y,{size:8,color:red,font:bold});
    y -= 22;
  }
  if (y < 190) { head(); }
  if (sheets.some(sheet=>sheet.signed)) {
    draw('Rot gekennzeichnet: Der Kunde hat diese Aufmaße bereits vorab geprüft und unterschrieben.',32,y+4,{size:8.5,color:red,font:bold});
    y -= 14;
  }
  y -= 16;
  draw('Der Auftraggeber bestätigt mit seiner Unterschrift die in diesem zusammengefassten Aufmaß aufgeführten Mengen.',32,y,{size:9.5,font:bold});
  y -= 34;
  const field = (label,x,width) => {
    page.drawLine({start:{x,y},end:{x:x+width,y},thickness:.7,color:ink});
    draw(label,x,y-12,{size:8});
  };
  field('Name des Kunden',32,230); field('Funktion',280,190); field('Datum',490,90);
  y -= 70;
  field('Unterschrift',32,430);
  page.node.set(signField,pdf.context.obj([32,y]));
  const pages = pdf.getPageCount();
  pdf.getPages().forEach((p,i)=>{
    page = p;
    draw('Aufmaß- und Rechnungstool · Mengenbestätigung',32,26,{size:8});
    draw('Seite '+(i+1)+' / '+pages,730,26,{size:8});
  });
  return {bytes:await pdf.save({useObjectStreams:true}),pages};
}

// Customer copy: quantities only, no prices. `sheets` lists the Aufmaß pages that follow ({label,pages,signed}).
export async function cumulativePdf(packet, sheets=null, overview=null) {
  const {project,prior,lines}=packet;
  const rows=compareLines(prior,lines).map(r=>[r.number,r.description,r.unit,quantity(r.prior),quantity(r.added),quantity(r.prior+r.added)]);
  const listed=(sheets??packet.reports.map(report=>({label:sheetLabel(report),pages:0,signed:false}))).reduce((all,sheet)=>[...all,{...sheet,start:all.length?all.at(-1).start+all.at(-1).pages:0}],[]);
  const columns=[['Artikel',80],['Bezeichnung',330],['ME',50],['Bisher',100],['Neu',100],['Gesamt',109]];
  const positions=overview
    ?await overview({title:'Kumuliertes Aufmaß',subtitle:periodText(packet)+'  ·  '+listed.length+' Aufmaß(e), '+rows.length+' Positionen',columns,rows})
    :await tablePdf('Kumuliertes Aufmaß',project,[periodText(packet),project.customer].filter(Boolean).join('  ·  '),columns,rows,
      [['Zeitraum',periodText(packet)],['Aufmaße in dieser Zusammenfassung',String(listed.length)],['Positionen',String(rows.length)]],
      'Mengenübersicht · Bisheriger Abrechnungsstand und neue Mengen · '+listed.length+' Aufmaß(e)');
  const count=(await PDFDocument.load(positions)).getPageCount();
  const probe=await confirmationPdf(packet,listed,0);
  const confirmation=await confirmationPdf(packet,listed,count+probe.pages+1);
  const [result]=await assemble(positions,[confirmation.bytes]);
  return result;
}

// A sheet the customer already signed on site, with a red note on every page so it is recognisable in the summary.
export async function signedSheetPdf(bytes, type, label='') {
  const out = await PDFDocument.create();
  const bold = await out.embedFont(StandardFonts.HelveticaBold);
  const note = page => {
    const {width,height} = page.getSize();
    page.drawRectangle({x:0,y:height-20,width,height:20,color:rgb(1,.9,.9)});
    page.drawText(clean(signedNote+(label?' · '+label:'')).slice(0,150),{x:12,y:height-14,size:9,font:bold,color:red});
  };
  if (type==='application/pdf') {
    const source = await PDFDocument.load(bytes);
    for (const page of await out.copyPages(source,source.getPageIndices())) { out.addPage(page); note(page); }
  } else {
    const image = type==='image/png' ? await out.embedPng(bytes) : await out.embedJpg(bytes);
    const landscape = image.width>image.height, size = landscape ? [842,595] : [595,842];
    const page = out.addPage(size), fit = image.scaleToFit(size[0]-40,size[1]-60);
    page.drawImage(image,{x:(size[0]-fit.width)/2,y:(size[1]-24-fit.height)/2,width:fit.width,height:fit.height});
    note(page);
  }
  return out.save({useObjectStreams:true});
}

export const pageCount = async bytes => (await PDFDocument.load(bytes)).getPageCount();

// Writes the sentence into every signature field. Parts created before the fields existed get it on top of each page.
export async function stampExpired(parts) {
  const docs=await Promise.all(parts.map(bytes=>PDFDocument.load(bytes)));
  const field=page=>page.node.lookupMaybe(signField,PDFArray);
  const fielded=docs.some(doc=>doc.getPages().some(field));
  return Promise.all(docs.map(async doc=>{
    const bold=await doc.embedFont(StandardFonts.HelveticaBold);
    for(const page of doc.getPages()) {
      const at=field(page), {width,height}=page.getSize();
      if(fielded&&!at) continue;
      const [x,y]=at?[at.lookup(0).asNumber(),at.lookup(1).asNumber()]:[20,height-12];
      if(!at) page.drawRectangle({x:0,y:height-20,width,height:20,color:rgb(1,1,1)});
      const size=at?9:7;
      page.drawText(expiredSentence,{x,y:at?y+14:y,size,font:bold,color:red,maxWidth:width-x*2,lineHeight:size+2});
    }
    return doc.save({useObjectStreams:true});
  }));
}

// Cuts a PDF into parts of at most `limit` bytes, split between pages.
export async function splitPdf(bytes, limit) {
  return assemble(bytes,[],limit);
}

export function invoicePdf(packet) {
  const {project,lines}=packet;
  return tablePdf('Rechnungsvorbereitung',project,weekLabel(packet.fromWeek)+(packet.fromWeek===packet.toWeek?'':' bis '+weekLabel(packet.toWeek)),
    [['Artikelnummer',105],['Menge',71],['Bezeichnung',340],['ME',53],['Einzelpreis',95],['Gesamtpreis',110]],
    lines.map(r=>[r.number,quantity(r.quantity),r.description,r.unit,euroText(r.price),euroText(r.value)]),
    [['Rechnungswert netto',euroText(sum(lines))]],'Daso Lüftungsbau · Grundlage für die Rechnungserstellung');
}

export async function closingPdf({project,draft,lines,net,totals,batches,pending,manualReports}) {
  const title='Schlussrechnung · Entwurf', footer='Aufmaß- und Rechnungstool · Prüfübersicht nach §§ 14 und 16 VOB/B';
  const dated=value=>dateLabel(value)||'ergänzen';
  const metadata=[
    ['Rechnungsaussteller','Daso Lüftungsbau GmbH · '+(draft.issuerAddress||'Anschrift ergänzen')],
    ['Rechnungsempfänger',[draft.customerName||project.customer||'Kundenname ergänzen',draft.customerAddress||'Anschrift ergänzen'].join(' · ')],
    ['Schlussrechnungsnummer und Datum',(draft.reference||'Nummer ergänzen')+' · '+dated(draft.invoiceDate)],
    ['Steuernummer oder USt-IdNr.',draft.taxId||'Ergänzen'],
    ['Vertrag / Bestellung',draft.contract||project.orderNumber||'Ergänzen'],
    ['Leistungszeitraum',dated(draft.periodFrom)+' bis '+dated(draft.periodTo)],
    ['Fertigstellung / Abnahme',dated(draft.completionDate)+' / '+dated(draft.acceptanceDate)],
    ['Umsatzsteuer / Abrechnungsvermerk',draft.taxNote||'Steuerbehandlung und Steuerbeträge vor Ausstellung ergänzen.'],
    ['Prüfung','LV-Reihenfolge, Nachträge, Nachweise und Abschlagsrechnungen einschließlich ihrer Steueranteile abgleichen.'],
    ['Stand der Nachweise',pending+' Aufmaßzusammenfassung(en) ohne Freigabe · '+manualReports+' einzeln als abgerechnet markierte Aufmaße ohne Zahlungszuordnung.'],
    ['Anmerkungen',draft.notes||''],
  ];
  const cover=await tablePdf(title,project,'Projektdaten und Prüfvermerke',[['Angabe',225],['Wert',550]],metadata,
    [['Erfasste Leistungen netto',euroText(net)]],footer);
  const positions=await tablePdf(title,project,'Leistungsaufstellung aus freigegebenen Aufmaßen und Abrechnungsmarkierungen',
    [['Position',100],['Menge',70],['Bezeichnung',330],['ME',50],['Einzelpreis netto',108],['Gesamtpreis netto',112]],
    lines.map(r=>[r.number,quantity(r.quantity),(r.addition?'Nachtrag · ':'')+r.description,r.unit,euroText(r.price),euroText(r.value)]),
    [['Erfasste Leistungen netto',euroText(net)]],footer);
  const payments=await tablePdf(title,project,'Abschlagsrechnungen und gebuchte Zahlungseingänge',
    [['Rechnung',145],['Zeitraum',120],['Belegbetrag',110],['Zahlung',100],['Skonto',96],['Sicherheit',96],['Offen',104]],
    batches.filter(b=>b.invoice).map(b=>{const i=b.invoice;return [i.reference+' · '+dated(i.date),b.period,euroText(i.amount)+(i.amountConfirmed?'':' · netto vorläufig'),
      euroText(i.paid),euroText(i.discount),euroText(i.held),euroText(i.open)];}),
    [['Zahlungen erfasst',euroText(totals.paid)],['Sicherheit ausstehend',euroText(totals.held)],['Offen aus erfassten Belegen',euroText(totals.open)]],
    'Vorläufige Belegbeträge können noch auf Aufmaß netto beruhen. Beträge vor der Schlussabrechnung abgleichen.');
  const proofs=await tablePdf(title,project,'Verzeichnis der Aufmaßnachweise und Kundenrückläufe',
    [['Aufmaß / Zeitraum',235],['Datei / Nachweis',540]],batches.flatMap(b=>[
      ...b.files.map(file=>[b.ref+' · '+b.period,file.name]),
      ...b.proofs.map(file=>[b.ref+' · Rücklauf',file.name])]),
    [['Erfasste Aufmaßzusammenfassungen',String(batches.length)]],'Die aufgeführten Nachweise sind im Tool abrufbar und der endgültigen Abrechnung beizufügen.');
  const [result]=await assemble(cover,[positions,payments,proofs]);
  return result;
}

// Cumulated project status for passing on. It is deliberately not worded as an invoice.
export async function overviewPdf({project,lines,net,totals,batches}) {
  const title='Kumulierte Übersicht', footer='Daso Lüftungsbau GmbH · Stand der erfassten Leistungen';
  const info=[project.customer,project.orderNumber&&'Bestellung '+project.orderNumber,'Stand '+dateLabel(today())].filter(Boolean).join('  ·  ');
  const positions=await tablePdf(title,project,info,
    [['Position',100],['Menge',70],['Bezeichnung',330],['ME',50],['Einzelpreis netto',108],['Gesamtpreis netto',112]],
    lines.map(r=>[r.number,quantity(r.quantity),(r.addition?'Nachtrag · ':'')+r.description,r.unit,euroText(r.price),euroText(r.value)]),
    [['Leistungen netto',euroText(net)]],footer);
  const booked=await tablePdf(title,project,'Belege und Zahlungsstand',
    [['Beleg',145],['Zeitraum',120],['Betrag',110],['Zahlung',100],['Skonto',96],['Gutschrift',96],['Offen',104]],
    batches.filter(b=>b.invoice).map(b=>{const i=b.invoice;return [i.reference+' · '+dateLabel(i.date),b.period,euroText(i.amount),euroText(i.paid),euroText(i.discount),euroText(i.credit),euroText(i.open)];}),
    [['Zahlungen',euroText(totals.paid)],['Gutschriften',euroText(totals.credit)],['Offen',euroText(totals.open)]],footer);
  const [result]=await assemble(positions,[booked]);
  return result;
}

const columnNames = ['Artikelnummer','Menge','Bezeichnung','Einheit','Einzelpreis EUR','Gesamtpreis EUR'];
function invoiceRows(packet) {
  return [columnNames,...packet.lines.map(r=>[r.number,r.quantity,r.description,r.unit,r.price/100,r.value/100]),
    ['Gesamt netto','','','','',sum(packet.lines)/100]];
}
function csvText(value) {
  if (typeof value==='number') return String(value).replace('.',',');
  const safe = /^\s*[=+@-]|^[\t\r]/.test(value) ? "'"+value : value;
  return '"'+safe.replace(/"/g,'""')+'"';
}
export const invoiceCsv = packet => '\uFEFF'+invoiceRows(packet).map(row=>row.map(csvText).join(';')).join('\r\n')+'\r\n';
const xml = value => String(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const spreadsheetNs = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const relationNs = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const packageNs = 'http://schemas.openxmlformats.org/package/2006/relationships';
export function invoiceXlsx(packet) {
  const rows=invoiceRows(packet).map((row,i)=>'<row r="'+(i+1)+'">'+row.map((value,j)=>{
    const ref=String.fromCharCode(65+j)+(i+1);
    return typeof value==='number'?'<c r="'+ref+'"><v>'+value+'</v></c>':'<c r="'+ref+'" t="inlineStr"><is><t xml:space="preserve">'+xml(value)+'</t></is></c>';
  }).join('')+'</row>').join('');
  const parts = {
    '[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    '_rels/.rels':'<Relationships xmlns="'+packageNs+'"><Relationship Id="rId1" Type="'+relationNs+'/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml':'<workbook xmlns="'+spreadsheetNs+'" xmlns:r="'+relationNs+'"><sheets><sheet name="Rechnung" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':'<Relationships xmlns="'+packageNs+'"><Relationship Id="rId1" Type="'+relationNs+'/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml':'<worksheet xmlns="'+spreadsheetNs+'"><cols><col min="1" max="2" width="16" customWidth="1"/><col min="3" max="3" width="52" customWidth="1"/><col min="4" max="6" width="19" customWidth="1"/></cols><sheetData>'+rows+'</sheetData></worksheet>'
  };
  return zipSync(Object.fromEntries(Object.entries(parts).map(([path,data])=>[path,strToU8('<?xml version="1.0" encoding="UTF-8"?>'+data)])));
}

async function writePages(pages) {
  const doc=await PDFDocument.create();
  for (let index=0;index<pages.length;) {
    const source=pages[index][0], indices=[];
    while (index<pages.length && pages[index][0]===source) indices.push(pages[index++][1]);
    for (const page of await doc.copyPages(source,indices)) doc.addPage(page);
  }
  return doc.save({useObjectStreams:true});
}
export async function assemble(cover, originals, limit=0, onProgress=()=>{}) {
  const pdfs=[];
  for (const [index,bytes] of [cover,...originals].entries()) {
    onProgress(index,originals.length+1);
    pdfs.push(await PDFDocument.load(bytes));
  }
  const pages=pdfs.flatMap(pdf=>pdf.getPageIndices().map(i=>[pdf,i]));
  const full=await writePages(pages);
  if (!limit || full.length<=limit) return [full];
  const parts=[];
  for (let from=0;from<pages.length;) {
    let L=from+1,R=pages.length, best=null, end=from;
    while (L<=R) {
      const middle=Math.floor((L+R)/2), bytes=await writePages(pages.slice(from,middle));
      if (bytes.length<=limit) {best=bytes;end=middle;L=middle+1;} else R=middle-1;
    }
    if (!best) throw new Error('Eine einzelne PDF-Seite überschreitet das Limit. Bitte den MB-Wert erhöhen oder das Original komprimieren.');
    parts.push(best);
    from=end;
  }
  return parts;
}
