import {REVIEW_TEXTS,fillTemplate} from './review.mjs';
const dayLength = 86400000;
const iso = date => date.toISOString().slice(0, 10);
export const today = () => new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/Berlin'}).format(new Date());
export function shiftDay(day, count) {
  return iso(new Date(Date.parse(day + 'T12:00:00Z') + count * dayLength));
}
export function weekOf(day) {
  const date = new Date(day + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() + 4 - (date.getUTCDay() || 7));
  const year = date.getUTCFullYear();
  const week = Math.ceil(((date - new Date(Date.UTC(year,0,1,12))) / dayLength + 1) / 7);
  return year + '-W' + String(week).padStart(2,'0');
}
export function weekStart(value) {
  if (!/^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$/.test(value || '')) throw new Error('Bitte eine gültige Kalenderwoche auswählen.');
  const [year, number] = value.split('-W').map(Number);
  const jan4 = new Date(Date.UTC(year,0,4,12));
  const monday = shiftDay(iso(jan4), 1 - (jan4.getUTCDay() || 7) + (number - 1) * 7);
  if (weekOf(monday) !== value) throw new Error('Diese Kalenderwoche gibt es nicht.');
  return monday;
}
export const defaultMeasurementWeek = (day=today()) => weekOf(shiftDay(day,-7));
export function imapMailbox(value) {
  const name=String(value??'').trim();
  return !name||/^(INBOX|Posteingang)$/i.test(name)?'INBOX':name;
}
export function rangeFor(fromWeek, toWeek) {
  const from = weekStart(fromWeek), to = shiftDay(weekStart(toWeek),6);
  const days = (Date.parse(to) - Date.parse(from)) / dayLength + 1;
  if (days < 1 || days > 84) throw new Error('Bitte einen Zeitraum von bis zu zwölf Kalenderwochen wählen.');
  return {from,to,lookback:shiftDay(from,-7)};
}
export function monthsBetween(from,to) {
  const months = [];
  for (let date = new Date(from.slice(0,7) + '-01T12:00:00Z'); iso(date) <= to; date.setUTCMonth(date.getUTCMonth()+1)) months.push(iso(date).slice(0,7));
  return months;
}
export const weekLabel = week => 'KW ' + week.slice(6) + '/' + week.slice(0,4);
export const euro = cents => new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'}).format(cents / 100);
export const quantity = value => new Intl.NumberFormat('de-DE',{maximumFractionDigits:6}).format(value);
export function clientLines(report) {
  return (report.lines || []).filter(line => Number.isFinite(line.quantity) && Number.isSafeInteger(line.price)).map(line => ({
    number:String(line.number ?? ''), description:String(line.description ?? ''), unit:String(line.unit ?? ''),
    price:line.price, quantity:line.quantity,
    value:line.exactMinutes === undefined ? Math.round(line.quantity*line.price) : Math.floor((line.exactMinutes*line.price+30)/60)
  }));
}
export function aggregate(lines) {
  const groups = new Map();
  for (const line of lines) {
    const key = JSON.stringify([line.number,line.unit,line.price]);
    const row = groups.get(key) ?? {...line,quantity:0,value:0};
    row.quantity += line.quantity;
    row.value += line.value;
    groups.set(key,row);
  }
  return [...groups.values()].sort((a,b) => a.number.localeCompare(b.number,'de',{numeric:true}));
}
// Aufmaße merged into one invoice travel with the leading one.
export const invoiceLines=packet=>packet.includes?.length?aggregate([packet,...packet.includes].flatMap(p=>p.lines)):packet.lines;
// The lump sum line of a credit note names the corrected invoice; it is not a position.
export const isCreditPosition=line=>!/^GU-/i.test(line.number??'')&&!/rechnungskorrektur/i.test(line.description??'');
// Credited quantities count against the cumulation of the project.
const negated=line=>({...line,quantity:-line.quantity,value:-line.value});
// Everything booked after invoicing that changes the cumulated quantities: credit notes and a corrected invoice.
export const creditLines=packet=>[...(packet.invoice?.credits??[]).filter(row=>!row.voidedAt).flatMap(row=>row.lines.map(negated)),
  ...packet.invoice?.correction?[...packet.invoice.correction.removed.map(negated),...packet.invoice.correction.added]:[]];
export function invoiceSpan(packet) {
  const all=[packet,...packet.includes??[]];
  return {fromWeek:all.map(p=>p.fromWeek).sort()[0],toWeek:all.map(p=>p.toWeek).sort().at(-1)};
}
export function compareLines(previous, added) {
  const groups = new Map();
  for (const [type, lines] of [['prior',previous],['added',added]]) for (const line of aggregate(lines)) {
    const key = JSON.stringify([line.number,line.unit,line.price]);
    const row = groups.get(key) ?? {...line,prior:0,added:0,priorValue:0,addedValue:0};
    row[type] += line.quantity;
    row[type+'Value'] += line.value;
    groups.set(key,row);
  }
  return [...groups.values()].sort((a,b)=>a.number.localeCompare(b.number,'de',{numeric:true}));
}
export const sum = rows => rows.reduce((total,line)=>total+line.value,0);
export const addressList = value => [...new Set(String(value ?? '').trim().split(/[\s,;]+/).filter(part => part && part !== '+'))];
export const validAddress = address => /^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(address);
export const safeFilename = input => String(input).normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9.-]+/gi,'-').replace(/^-|-$/g,'').slice(0,125) || 'Aufmass';
export const downloadName = (input, fallback='Aufmass.pdf') => String(input??'').replace(/[\x00-\x1f\x7f<>:"/\\|?*]/g,'-').trim().replace(/[. ]+$/g,'') || fallback;
function periodLabel({fromWeek,toWeek}) {
  const [year,week]=fromWeek.split('-W'), [endYear,endWeek]=(toWeek||fromWeek).split('-W');
  return week===endWeek&&year===endYear ? 'KW '+week
    : year===endYear ? 'KW '+week+'-'+endWeek
    : 'KW '+week+' '+year+' bis KW '+endWeek+' '+endYear;
}
export const measurementSubject=({fromWeek,toWeek,project})=>'Daso Lüftungsbau GmbH - Aufmaß '+project.name+' '+periodLabel({fromWeek,toWeek});
export function measurementFilename({fromWeek,toWeek,project}, index=0, parts=1) {
  const period=periodLabel({fromWeek,toWeek});
  const projectName=downloadName(project.name,'Projekt').slice(0,135).trimEnd().replace(/[. ]+$/g,'');
  return [period,projectName,...(parts>1?['Teil '+(index+1)]:[]),'Daso'].join(' - ')+'.pdf';
}
// {frist} and {tage} stay in the text until the Aufmaß is sent.
export function customerEmailBody({fromWeek,toWeek,project},template=REVIEW_TEXTS.send) {
  const short=week=>'KW'+week.slice(-2)+'/'+week.slice(2,4);
  const period=short(fromWeek)+(toWeek&&toWeek!==fromWeek?' bis '+short(toWeek):'');
  const foreman=project.foremanName?.trim()?'unseren Kollegen '+project.foremanName.trim():'unseren zuständigen Obermonteur';
  return fillTemplate(template,{zeitraum:period,obermonteur:foreman});
}
