import {holidaysRP} from '../../../dashboard/src/calc/holidays.ts';

export const REVIEW_DEFAULTS={days:10,extraDays:5,auto:false};
const signature='\n\nMit freundlichen Grüßen\nDaso Lüftungsbau';
export const REVIEW_TEXTS={
  send:[
    'Sehr geehrte Damen und Herren,',
    'anbei senden wir Ihnen die aktuellen Aufmaße aus {zeitraum} zu.',
    'Sollten Sie Fragen haben oder Anpassungen bzw. Kürzungen vornehmen, wenden Sie sich bitte vorab an {obermonteur}.',
    'Nach § 2 Abs. 2 VOB/B richtet sich die Vergütung bei Einheitspreisverträgen nach den tatsächlich ausgeführten Leistungen. Nach § 14 Abs. 2 VOB/B sollen die für die Abrechnung notwendigen Feststellungen möglichst gemeinsam von Auftragnehmer und Auftraggeber vorgenommen werden.',
    'Bitte begründen Sie Kürzungen und stimmen Sie diese vorab mit unserem Obermonteur ab. Klare Rechenfehler sind hiervon ausgenommen.',
    'Bitte senden Sie uns das Aufmaß bis zum {frist} per E-Mail zurück. Geht innerhalb dieser Frist kein Rücklauf mit Einwänden bei uns ein, rechnen wir auf Grundlage der übersandten Aufmaße ab.',
    'Mit freundlichen Grüßen\nDaso Lüftungsbau'
  ].join('\n\n'),
  reminder:'Guten Tag,\n\nzu unseren Aufmaßen aus {zeitraum} für {projekt}, versendet am {gesendet}, konnten wir bis zum {frist} keinen Rücklauf feststellen. Wir räumen Ihnen eine weitere Frist bis zum {neuefrist} ein. Geht bis dahin kein Rücklauf bei uns ein, rechnen wir ohne Unterschrift auf Grundlage der übersandten Aufmaße ab.'+signature
};

export const INVOICE_TEXT='Sehr geehrte Damen und Herren,\n\nanbei erhalten Sie unsere Rechnung {rechnung} zum Projekt {projekt}.\n\nMit freundlichen Grüßen\nDaso Lüftungsbau GmbH';
export const invoiceText=(input={})=>String(input.invoice??'').trim().slice(0,4000)||INVOICE_TEXT;

export function reviewRules(input={}) {
  const days=Number(input.days), extra=Number(input.extraDays);
  return {days:Number.isInteger(days)&&days>=1&&days<=60?days:REVIEW_DEFAULTS.days,
    extraDays:Number.isInteger(extra)&&extra>=1&&extra<=60?extra:REVIEW_DEFAULTS.extraDays,auto:input.auto===true};
}
export function reviewTexts(input={}) {
  const texts={...REVIEW_TEXTS};
  for(const key of Object.keys(texts)) if(typeof input[key]==='string'&&input[key].trim()) texts[key]=input[key].trim().slice(0,6000);
  return texts;
}
export const fillTemplate=(template,values)=>template.replace(/\{(\w+)\}/g,(match,key)=>key in values?values[key]:match);

// Saturdays, Sundays and the public holidays of Rheinland-Pfalz do not count. Day one is the first working day after `day`.
export function addWorkdays(day,count) {
  const date=new Date(day+'T12:00:00Z'), holidays={};
  for(let left=count;left>0;) {
    date.setUTCDate(date.getUTCDate()+1);
    const year=date.getUTCFullYear(), iso=date.toISOString().slice(0,10), weekday=date.getUTCDay();
    holidays[year]??=holidaysRP(year);
    if(weekday!==0&&weekday!==6&&!holidays[year][iso]) left--;
  }
  return date.toISOString().slice(0,10);
}
export const reviewDue=addWorkdays;
// A deadline never ends on a weekend or holiday.
export const onWorkday=day=>addWorkdays(new Date(Date.parse(day+'T12:00:00Z')-864e5).toISOString().slice(0,10),1);

// Sent Aufmaße without any reply whose review period is over and that were not reminded yet.
export function overdueReviews(packets,now) {
  return packets.filter(p=>p.status==='sent'&&p.reviewDue&&!p.replies?.length&&!p.reviewReminder&&p.reviewDue<now)
    .map(p=>({id:p.id,project:p.project.name,sentAt:p.sentAt,due:p.reviewDue,to:p.to}));
}
