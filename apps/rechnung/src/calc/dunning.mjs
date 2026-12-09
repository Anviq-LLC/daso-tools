export const DUNNING_DEFAULTS={dueDays:14,reminderAfter:7,firstAfter:21,secondAfter:35};
export const stageLabels={ok:'Nicht fällig',overdue:'Überfällig',reminder:'Zahlungserinnerung',first:'1. Mahnung',second:'2. Mahnung'};
const rank=['ok','overdue','reminder','first','second'];
const dayMs=864e5;
const days=(from,to)=>Math.round((Date.parse(to)-Date.parse(from))/dayMs);
const addDays=(day,n)=>new Date(Date.parse(day)+n*dayMs).toISOString().slice(0,10);

export function dunningRules(input={}) {
  const rules={...DUNNING_DEFAULTS};
  for(const key of Object.keys(rules)) if(Number.isInteger(input[key])&&input[key]>=0&&input[key]<=365) rules[key]=input[key];
  return rules;
}

// Stage is counted from the due date. `next` is the stage to send now, null when it was already sent or nothing is due.
export function dunningStatus({date,open,today,rules=DUNNING_DEFAULTS,sent=[]}) {
  const due=addDays(date,rules.dueDays), late=days(due,today);
  const stage=open<=0?'ok':late<=0?'ok':late>=rules.secondAfter?'second':late>=rules.firstAfter?'first':late>=rules.reminderAfter?'reminder':'overdue';
  const last=sent.reduce((m,entry)=>Math.max(m,rank.indexOf(entry.stage)),-1);
  return {dueDate:due,daysOpen:days(date,today),daysOverdue:Math.max(0,late),stage,
    next:open>0&&rank.indexOf(stage)>=2&&rank.indexOf(stage)>last?stage:null};
}
