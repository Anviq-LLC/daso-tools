import { useEffect,useMemo,useState } from 'react';
import { api,dayLabel,download,hours,money,monthLabel } from '../api.ts';
import { PeriodCalendar } from '../PeriodCalendar.tsx';
import { daysOf } from '../../calc/report.ts';
import { billingLabels, billingRank } from '../../calc/billing.ts';
import { employeeAbsences, employeeMetrics, employeePeriod, type EmployeeCalendarRow } from '../../calc/employee-calendar.ts';
import type { MonthData } from '../types.ts';

const sourceLabels={stamp:'Stempeluhr',manual:'von Hand eingetragen'};
type Absences=ReturnType<typeof employeeMetrics>['absences'];
const absenceCodes=Object.entries(employeeAbsences) as [keyof Absences,string][];
const months=Array.from({length:12},(_,index)=>String(index+1).padStart(2,'0'));
const shortMonth=new Intl.DateTimeFormat('de-DE',{month:'short',timeZone:'UTC'});
const absenceLabels={vacation:'Urlaub',unpaid:'Unbezahlter Urlaub',sick:'Krank'};
type TodayAbsences={date:string;absences:{id:string;name:string;absence:keyof typeof absenceLabels}[]};

function absenceText(absences:Absences){
  return absenceCodes.flatMap(([key,code])=>absences[key]?[absences[key]+' '+code]:[]).join(' · ');
}

function EmployeeCalendar({people,period,year}:{people:EmployeeCalendarRow[];period:string|null;year:string}){
  const columns=period?daysOf(period):months.map(value=>year+'-'+value);
  return <section className="card">
    <h2>{period?'Tagesübersicht':'Monatsübersicht'}</h2>
    <div className="scroll"><table className="cal">
      <thead><tr><th scope="col">Mitarbeiter</th>{columns.map(key=><th scope="col" key={key}>
        {period?key.slice(8):shortMonth.format(new Date(key+'-15T12:00:00Z'))}
      </th>)}</tr></thead>
      <tbody>{people.map(person=>{
        const days=new Map(person.days.map(day=>[day.day,day]));
        return <tr key={person.id}><td>{person.code||person.name}</td>{columns.map(key=>{
          if(!period){
            const matching=person.days.filter(day=>day.day.startsWith(key+'-'));
            if(!matching.length)return <td key={key}>–</td>;
            const value=employeeMetrics(matching);
            return <td key={key}>{money(value.revenue)}
              {value.minutes!==null&&<small className="muted year-figure-detail">{hours(value.minutes)} h</small>}
              {absenceText(value.absences)&&<small className="muted year-figure-detail">{absenceText(value.absences)}</small>}
            </td>;
          }
          const day=days.get(key);
          const weekday=new Date(key+'T12:00:00Z').getUTCDay();
          // hours without revenue are marked like leave
          const away=day?.absence||(!day?.hasRevenue&&(day?.minutes??0)>0);
          return <td key={key} className={away?'abs':weekday===0||weekday===6?'sat':undefined}>
            {day?.hasRevenue&&<span className={day.billing&&'bill '+day.billing} title={money(day.revenue)+(day.billing?' · '+billingLabels[day.billing]:'')}>{Math.round(day.revenue/100)} €</span>}
            {day?.minutes!=null&&<small className="muted year-figure-detail">
              <span className={day.hoursSource&&'clock '+day.hoursSource} title={day.hoursSource&&sourceLabels[day.hoursSource]}>{hours(day.minutes)} h</span>
            </small>}
            {day?.absence&&<small className="year-figure-detail">{employeeAbsences[day.absence]}</small>}
          </td>;
        })}</tr>;
      })}</tbody>
    </table></div>
    {period&&<p className="muted legend">
      {billingRank.map(state=><span key={state} className={'bill '+state}>{billingLabels[state]}</span>)}
      <span className="clock stamp">Stunden per Stempeluhr</span><span className="clock manual">Stunden von Hand</span>
    </p>}
  </section>;
}

function EmployeeAbsencesToday({reload}:{reload:number}){
  const [today,setToday]=useState<TodayAbsences|null>(null);
  const [error,setError]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    setError('');
    setToday(null);
    api<TodayAbsences>('/api/employee-absences-today',{signal:controller.signal})
      .then(result=>{if(!controller.signal.aborted)setToday(result);})
      .catch(error=>{if(!controller.signal.aborted)setError(error.message);});
    return ()=>controller.abort();
  },[reload]);

  return <section className="card">
    <h2>Abwesenheiten heute{today?' · '+dayLabel(today.date):''}</h2>
    {error&&<p className="err" role="alert">Heutige Abwesenheiten konnten nicht geladen werden. {error}</p>}
    {!today&&!error&&<p role="status">Abwesenheiten werden geladen …</p>}
    {today&&(today.absences.length?<ul className="employee-absences-today">{today.absences.map(({id,name,absence})=>
      <li key={id}><strong>{name}</strong> <span className="chip">{absenceLabels[absence]}</span></li>
    )}</ul>:<p className="muted">Heute sind keine Abwesenheiten eingetragen.</p>)}
  </section>;
}

// Ausgleich, Bewertung and review flags exist per month only
function MonthEvaluation({month}:{month:string}){
  const [d,setD]=useState<{month:string;data:MonthData}|null>(null);
  useEffect(()=>{
    const controller=new AbortController();
    api<MonthData>('/api/month?month='+month,{signal:controller.signal}).then(data=>{if(!controller.signal.aborted)setD({month,data});}).catch(()=>{});
    return ()=>controller.abort();
  },[month]);
  if(d?.month!==month)return null;
  return <section className="card">
    <div className="row"><h2>Bewertung · {monthLabel(month)}</h2><span className="spacer"/><button className="btn" onClick={()=>download('/api/export?what=employees&month='+month)}>CSV</button></div>
    <div className="scroll"><table>
      <thead><tr><th>Mitarbeiter</th><th>Realer Umsatz 90 %</th><th>Fiktiver Ausgleich</th><th>Bewertungsumsatz</th><th>Samstag-Kennzahl 40 %</th><th>Prüfen</th></tr></thead>
      <tbody>{d.data.employees.map(e=><tr key={e.id}>
        <td>{e.name} {e.code&&<span className="chip">{e.code}</span>}</td><td>{money(e.real)}</td><td>{money(e.fiction)}</td><td>{money(e.valuation)}</td><td>{money(e.saturdayIndicator)}</td>
        <td className={e.reviewDays.length?'err':''}>{e.reviewDays.length?e.reviewDays.length+' Tag(e)':''}</td></tr>)}</tbody>
    </table></div>
    <small className="muted">Fiktiver Ausgleich ist nur eine interne Bewertung (kein Umsatz, kein Erlös) und fließt nicht in das Ranking. Samstag-Kennzahl = Samstags-Kundenumsatz × 0,9 × 0,4, Datenpunkt für das LohnTool.</small>
  </section>;
}

type LohnLine={code:string;label:string;cents:number;note?:string};
type LohnTier={from:number;to:number|null;eligible:number;rate:number;cents:number};
type LohnDay={day:string;workMinutes:number;travelMinutes?:number;absence:string;revenue:{label:string;cents:number}[];note:string};
type LohnMonth={month:string;status:string;name:string;lines:LohnLine[];calendar:LohnDay[];revenueBonus:{tiers:LohnTier[]}|null;warnings:string[]};

// Same figures as the Lohntool detail view, read from there.
function LohnDetail({month,id}:{month:string;id:string}){
  const [d,setD]=useState<LohnMonth|null>(null);
  const [error,setError]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    setD(null);setError('');
    api<LohnMonth>('/api/employee-month?month='+month+'&id='+encodeURIComponent(id),{signal:controller.signal})
      .then(r=>{if(!controller.signal.aborted)setD(r);})
      .catch(e=>{if(!controller.signal.aborted)setError(e.message);});
    return ()=>controller.abort();
  },[month,id]);
  if(error)return <section className="card"><p className="muted">{error}</p></section>;
  if(!d)return <section className="card"><p role="status">Lohndetails werden geladen …</p></section>;
  const total=d.lines.reduce((n,l)=>n+l.cents,0);
  const tiers=d.revenueBonus?.tiers??[];
  return <section className="card">
    <h2>{d.name} · {monthLabel(month)} · Lohnübersicht</h2>
    <div className="scroll"><table>
      <thead><tr><th scope="col">Position</th><th scope="col">Hinweis</th><th scope="col">Betrag</th></tr></thead>
      <tbody>{d.lines.map((l,i)=><tr key={i}><td>{l.label}</td><td>{l.note||''}</td><td>{money(l.cents)}</td></tr>)}
        <tr><th scope="row">Summe</th><td/><th>{money(total)}</th></tr></tbody>
    </table></div>
    {tiers.length>0&&<div className="scroll"><table aria-label="Bonusstaffel">
      <thead><tr><th scope="col">Umsatzstufe</th><th scope="col">Umsatz in Stufe</th><th scope="col">Satz</th><th scope="col">Bonus</th></tr></thead>
      <tbody>{tiers.map((t,i)=><tr key={i}><td>{t.to===null?'ab '+money(t.from):money(t.from)+' bis '+money(t.to)}</td><td>{money(t.eligible)}</td><td>{t.rate} %</td><td>{money(t.cents)}</td></tr>)}</tbody>
    </table></div>}
    <div className="scroll"><table aria-label="Tagesdetails">
      <thead><tr><th scope="col">Tag</th><th scope="col">Arbeitszeit</th><th scope="col">Anfahrt</th><th scope="col">Status</th><th scope="col">Projekt / Umsatz</th></tr></thead>
      <tbody>{d.calendar.map(day=><tr key={day.day}>
        <td>{dayLabel(day.day)}</td><td>{day.workMinutes?hours(day.workMinutes)+' h':'–'}</td><td>{day.travelMinutes?hours(day.travelMinutes)+' h':'–'}</td>
        <td>{day.absence||day.note||''}</td>
        <td>{day.revenue.map((r,i)=><div key={i}>{r.label} · {money(r.cents)}</div>)}</td>
      </tr>)}</tbody>
    </table></div>
    {d.warnings.length>0&&<ul className="muted">{d.warnings.map((w,i)=><li key={i}>{w}</li>)}</ul>}
  </section>;
}

export function People({initialMonth}:{initialMonth:string}){
  const [year,setYear]=useState(initialMonth.slice(0,4));
  const [month,setMonth]=useState(initialMonth.slice(5));
  const [selected,setSelected]=useState<string|null>(null);
  const [reload,setReload]=useState(0);
  const [loaded,setLoaded]=useState<{year:string;rows:EmployeeCalendarRow[]}|null>(null);
  const [error,setError]=useState('');
  const rows=loaded?.year===year?loaded.rows:null;
  const period=month?year+'-'+month:null;
  const people=useMemo(()=>employeePeriod(rows??[],period),[rows,period]);

  useEffect(()=>{
    const controller=new AbortController();
    setError('');
    api<EmployeeCalendarRow[]>('/api/employee-calendar?year='+year,{signal:controller.signal})
      .then(rows=>{if(!controller.signal.aborted)setLoaded({year,rows});})
      .catch(error=>{if(!controller.signal.aborted)setError(error.message);});
    return ()=>controller.abort();
  },[year,reload]);

  return <>
    <EmployeeAbsencesToday reload={reload}/>
    <PeriodCalendar title="Mitarbeiter-Kalender" year={year} month={month}
      onYear={value=>{setYear(value);setSelected(null);}} onMonth={value=>{setMonth(value);setSelected(null);}}
      onReload={()=>setReload(value=>value+1)}/>
    <section className="card sub-overview">
      <div className="row sub-calendar-header">
        <h2>Mitarbeiter · {period?monthLabel(period):year+' gesamt'}</h2><span className="spacer"/>
        {people.length>0&&<button type="button" className="btn" onClick={()=>
          download('/api/export?what=employee-calendar&year='+year+(period?'&month='+period:''))}>CSV</button>}
      </div>
      {error&&<p className="err" role="alert">{error}</p>}
      {rows===null&&!error&&<p role="status">Mitarbeiterdaten werden geladen …</p>}
      {rows!==null&&people.length===0&&<p>Für diesen Zeitraum liegen keine Mitarbeiterdaten vor.</p>}
      {people.length>0&&<>
        <div className="sub-table-scroll"><table>
          <thead><tr><th scope="col">Mitarbeiter</th><th scope="col">Umsatz 90 %</th><th scope="col">Ø realer Tagesumsatz</th>
            <th scope="col">Arbeitsstunden</th><th scope="col">Ø Arbeitsstunden pro Tag</th><th scope="col">Abwesenheit</th></tr></thead>
          <tbody>{people.map(person=>{
            const absence=absenceText(person.absences);
            return <tr key={person.id}>
              <th scope="row"><button type="button" className="sub-firm-toggle" aria-pressed={selected===person.id}
                onClick={()=>setSelected(selected===person.id?null:person.id)}>{person.name}</button> {person.code&&<span className="chip">{person.code}</span>}</th>
              <td>{money(person.revenue)}</td><td>{money(person.averageRevenue)}</td>
              <td>{person.minutes===null?'–':hours(person.minutes)+' h'}</td>
              <td>{person.averageMinutes===null?'–':hours(person.averageMinutes)+' h'}</td>
              <td>{absence||'–'}</td>
            </tr>;
          })}</tbody>
        </table></div>
        <p className="muted">Tagesumsatz über Tage mit Umsatzbuchung oder Arbeitszeit. Durchschnittsstunden über Tage mit Arbeitszeit. U = Urlaub, UU = unbezahlter Urlaub, K = krank.</p>
      </>}
    </section>
    {period&&selected&&<LohnDetail month={period} id={selected}/>}
    {period&&<MonthEvaluation month={period}/>}
    {people.length>0&&<EmployeeCalendar people={people.filter(person=>selected===null||person.id===selected)} period={period} year={year}/>}
  </>;
}
