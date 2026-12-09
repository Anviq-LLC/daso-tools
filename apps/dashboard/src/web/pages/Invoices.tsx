import { useEffect,useState } from 'react';
import { api,money } from '../api.ts';

type Item={id:string;customer:string;project:string;period:string;reference:string;date:string;amount:number;open:number;daysOpen:number;daysOverdue:number;stage:string;sent:{stage:string;at:string}[]};
type Pending={id:string;customer:string;project:string;period:string;status:string;net:number};
type Data={rules:Record<string,number>;labels:Record<string,string>;items:Item[];pending:Pending[]};
const state:Record<string,string>={sent:'Versendet',received:'Rücklauf prüfen',corrected:'Korrektur in Prüfung',approved:'Freigegeben'};
const day=(d:string)=>d.split('-').reverse().join('.');

export function Invoices(){
  const [d,setD]=useState<Data|null>(null);
  const [error,setError]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    api<Data>('/api/open-invoices',{signal:controller.signal}).then(r=>{if(!controller.signal.aborted)setD(r);}).catch(e=>{if(!controller.signal.aborted)setError(e.message);});
    return ()=>controller.abort();
  },[]);
  if(error)return <section className="card"><p className="err" role="alert">{error}</p></section>;
  if(!d)return <section className="card"><p role="status">Rechnungen werden geladen …</p></section>;
  const customers=[...new Set([...d.items,...d.pending].map(r=>r.customer||'Ohne Kunde'))].sort();
  const total=d.items.reduce((n,r)=>n+r.open,0);
  return <>
    <section className="card"><h2>Offene Rechnungen · {money(total)}</h2>
      <p className="muted">Zahlungsziel {d.rules.dueDays} Tage. Zahlungserinnerung ab {d.rules.reminderAfter}, 1. Mahnung ab {d.rules.firstAfter}, 2. Mahnung ab {d.rules.secondAfter} Tagen nach Fälligkeit. Versand der Mahnungen im Rechnungstool.</p>
    </section>
    {customers.map(customer=>{
      const items=d.items.filter(r=>(r.customer||'Ohne Kunde')===customer),pending=d.pending.filter(r=>(r.customer||'Ohne Kunde')===customer);
      return <section className="card" key={customer}>
        <h2>{customer} · {money(items.reduce((n,r)=>n+r.open,0))} offen</h2>
        {items.length>0&&<div className="scroll"><table>
          <thead><tr><th scope="col">Rechnung</th><th scope="col">Datum</th><th scope="col">Betrag</th><th scope="col">Offen</th><th scope="col">Tage offen</th><th scope="col">Mahnstatus</th></tr></thead>
          <tbody>{items.map(r=><tr key={r.id}>
            <td>{r.reference||r.project}<small className="muted year-figure-detail">{r.project} · {r.period}</small></td>
            <td>{day(r.date)}</td><td>{money(r.amount)}</td><td>{money(r.open)}</td><td>{r.daysOpen}</td>
            <td className={r.stage==='ok'?'':'err'}>{d.labels[r.stage]}{r.sent.length>0&&<small className="muted year-figure-detail">Gesendet: {r.sent.map(s=>d.labels[s.stage]+' '+day(s.at.slice(0,10))).join(', ')}</small>}</td>
          </tr>)}</tbody>
        </table></div>}
        {pending.length>0&&<p className="muted">Noch nicht abgerechnet: {pending.map(p=>`${p.project} (${p.period}, ${state[p.status]??p.status})`).join('; ')}</p>}
      </section>;
    })}
    {customers.length===0&&<section className="card"><p>Keine offenen Rechnungen.</p></section>}
  </>;
}
