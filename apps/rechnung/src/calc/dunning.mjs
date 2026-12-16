import {onWorkday} from './review.mjs';
const AFTER={reminder:'reminderAfter',first:'firstAfter',second:'secondAfter'};
export const DUNNING_DEFAULTS={dueDays:14,reminderAfter:7,firstAfter:21,secondAfter:35};
export const stageLabels={ok:'Nicht fällig',overdue:'Überfällig',reminder:'Zahlungserinnerung',first:'1. Mahnung',second:'2. Mahnung'};
const rank=['ok','overdue','reminder','first','second'];
const dayMs=864e5;
const days=(from,to)=>Math.round((Date.parse(to)-Date.parse(from))/dayMs);
const addDays=(day,n)=>new Date(Date.parse(day)+n*dayMs).toISOString().slice(0,10);

export function dunningRules(input={}) {
  const rules={...DUNNING_DEFAULTS};
  for(const key of Object.keys(rules)) if(Number.isInteger(input[key])&&input[key]>=0&&input[key]<=365) rules[key]=input[key];
  return {...rules,auto:Object.fromEntries(Object.keys(AFTER).map(stage=>[stage,input.auto?.[stage]===true]))};
}

// Stage is counted from the due date. `next` is the stage to send now, null when it was already sent or nothing is due.
export function dunningStatus({date,open,today,rules=DUNNING_DEFAULTS,sent=[]}) {
  const due=onWorkday(addDays(date,rules.dueDays)), late=days(due,today);
  const stage=open<=0?'ok':late<=0?'ok':late>=rules.secondAfter?'second':late>=rules.firstAfter?'first':late>=rules.reminderAfter?'reminder':'overdue';
  const last=sent.reduce((m,entry)=>Math.max(m,rank.indexOf(entry.stage)),-1);
  return {dueDate:due,daysOpen:days(date,today),daysOverdue:Math.max(0,late),stage,
    next:open>0&&rank.indexOf(stage)>=2&&rank.indexOf(stage)>last?stage:null};
}

// Automatic sending only covers a stage that began within the last 5 days, so switching it on never mails old overdue invoices.
export const dunningFresh=({next,daysOverdue},rules)=>!!AFTER[next]&&daysOverdue-rules[AFTER[next]]<=5;

const signature = '\n\nViele Grüße\nDaso Lüftungsbau GmbH';
export const DUNNING_TEXTS = {
  reminder: 'Guten Tag,\n\nzu unserer Rechnung {rechnung} für {projekt} über {betrag} konnten wir noch keinen Zahlungseingang feststellen. Vielleicht hat sich die Zahlung mit diesem Schreiben überschnitten. Andernfalls bitten wir um Überweisung des offenen Betrags.' + signature,
  first: 'Guten Tag,\n\ntrotz unserer Zahlungserinnerung ist die Rechnung {rechnung} für {projekt} über {betrag} weiterhin offen. Wir bitten um Zahlung bis zum {frist}.' + signature,
  second: 'Guten Tag,\n\ndie Rechnung {rechnung} für {projekt} über {betrag} ist trotz Erinnerung und Mahnung weiterhin offen. Wir fordern Sie auf, den offenen Betrag umgehend zu überweisen.' + signature
};
export function dunningTexts(input = {}) {
  const texts = { ...DUNNING_TEXTS };
  for (const key of Object.keys(texts)) if (typeof input[key] === 'string' && input[key].trim()) texts[key] = input[key].trim().slice(0, 4000);
  return texts;
}
// A new deadline given in a letter: at least 7 days, ending on a working day.
export const letterDeadline=today=>onWorkday(addDays(today,7));

// Placeholders: {projekt} {rechnung} {betrag} {faellig} {frist}
export const fillText = (template, values) => template.replace(/\{(projekt|rechnung|betrag|faellig|frist)\}/g, (_, key) => values[key] ?? '');
