export const entryLabels={payment:'Zahlungseingang',discount:'Skonto',retention:'Sicherheitseinbehalt',release:'Auszahlung Sicherheit',shortfall:'Fehlbetrag gemeldet'};

export function euroCents(value) {
  // German thousands dots are fine when the cents are written with a comma.
  const text=String(value??'').trim().replace(/^\d{1,3}(\.\d{3})+(?=,)/,whole=>whole.replaceAll('.',''));
  if(!/^\d{1,10}([.,]\d{1,2})?$/.test(text)) return null;
  const [whole,fraction='']=text.split(/[.,]/);
  return Number(whole)*100+Number(fraction.padEnd(2,'0'));
}

export function invoiceAccount(invoice,net) {
  const amount=invoice?.amount??net;
  const entries=(invoice?.entries??[]).filter(entry=>!entry.voidedAt);
  const totals={payment:0,discount:0,retention:0,release:0,shortfall:0};
  for(const entry of entries) totals[entry.type]+=entry.amount;
  const paid=totals.payment+totals.release;
  const credit=(invoice?.credits??[]).filter(row=>!row.voidedAt).reduce((sum,row)=>sum+row.amount,0);
  const held=totals.retention-totals.release;
  const open=amount-paid-totals.discount-held-credit;
  const status=open<0?'Guthaben':open>0?(paid?'Teilbezahlt':'Offen'):held>0?'Sicherheit offen':paid||totals.discount||credit?'Bezahlt':'Offen';
  return {amount,paid,held,open,discount:totals.discount,credit,status};
}
