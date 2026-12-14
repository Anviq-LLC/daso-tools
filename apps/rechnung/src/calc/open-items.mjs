import {invoiceAccount} from './invoice-account.mjs';
import {dunningStatus} from './dunning.mjs';
import {invoiceLines,invoiceSpan,sum,weekLabel} from './model.mjs';

// packets: parsed batch rows ({id,status,fromWeek,toWeek,lines,project,projectId,invoice}); projects: Map of project id to {customer,invoiceTo}.
export function buildOpenItems(packets,projects,rules,now) {
  const items=[], pending=[];
  for(const packet of packets) {
    const project=projects.get(packet.projectId), customer=project?.customer||'', net=sum(invoiceLines(packet)), span=invoiceSpan(packet);
    const period=weekLabel(span.fromWeek)+(span.fromWeek===span.toWeek?'':' bis '+weekLabel(span.toWeek));
    if(packet.status==='billed'&&packet.invoice) {
      const account=invoiceAccount(packet.invoice,net), date=packet.invoice.date??packet.invoice.at.slice(0,10);
      if(account.open<=0) continue;
      const sent=packet.invoice.dunning??[];
      items.push({id:packet.id,customer,project:packet.project.name,period,reference:packet.invoice.reference,date,amount:account.amount,open:account.open,
        sent,...dunningStatus({date,open:account.open,today:now,rules,sent}),invoiceTo:project?.invoiceTo||''});
    } else if(packet.status!=='billed') pending.push({id:packet.id,customer,project:packet.project.name,period,status:packet.status,net});
  }
  return {items,pending};
}
