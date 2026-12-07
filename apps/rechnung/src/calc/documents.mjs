import {PDFDocument, StandardFonts, rgb} from 'pdf-lib';
import {zipSync,strToU8} from 'fflate';
import {compareLines,euro,quantity,sum,weekLabel} from './model.mjs';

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

export function cumulativePdf(packet) {
  const {project,prior,lines,fromWeek,toWeek}=packet;
  const added = sum(lines), before = sum(prior);
  const rows=compareLines(prior,lines).map(r=>[r.number,r.description,r.unit,quantity(r.prior),quantity(r.added),
    quantity(r.prior+r.added),euroText(r.priorValue),euroText(r.addedValue),euroText(r.priorValue+r.addedValue)]);
  return tablePdf('Kumuliertes Aufmaß',project,[weekLabel(fromWeek),fromWeek!==toWeek?weekLabel(toWeek):'',project.customer].filter(Boolean).join('  ·  '),
    [['Artikel',66],['Bezeichnung',219],['ME',36],['Bisher',62],['Neu',62],['Gesamt',68],['Bisher EUR',85],['Neu EUR',86],['Gesamt EUR',88]],rows,
    [['Bisher abgerechnet',euroText(before)],['Neu in dieser Zusammenfassung',euroText(added)],['Kumuliert gesamt',euroText(before+added)]],
    'Kundenwerte · Im Aufmaß- und Rechnungstool erfasster Abrechnungsstand · '+packet.reports.length+' Aufmaß(e)');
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
