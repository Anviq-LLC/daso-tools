import { ROLE_LABEL } from './roles.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
export const fmtDay = (d) => { const t = new Date(d + 'T00:00:00Z'); return `${WD[t.getUTCDay()]}, ${String(t.getUTCDate()).padStart(2, '0')}.${String(t.getUTCMonth() + 1).padStart(2, '0')}.`; };
const TYPE = { vacation: 'Urlaub', unpaid: 'Unbezahlt frei', sick: 'Krank', homeoffice: 'Homeoffice', other: 'Sonstiges', school: 'Schule' };
const STATUS = { pending: 'Offen', approved: 'Genehmigt', rejected: 'Abgelehnt', declined: 'Abgelehnt' };

const page = (title, body) => `<!doctype html><html lang="de"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#492ade"><meta name="robots" content="noindex"><title>${esc(title)}</title><link rel="icon" type="image/png" href="/favicon.png"><link rel="stylesheet" href="/daso-tokens.css"><link rel="stylesheet" href="/daso-ui.css"><style>
@font-face{font-family:"IBM Plex Sans";font-weight:400;font-display:swap;src:url(/vendor/ibm-plex-sans-latin-400-normal.woff2) format("woff2")}
@font-face{font-family:"IBM Plex Sans";font-weight:600;font-display:swap;src:url(/vendor/ibm-plex-sans-latin-600-normal.woff2) format("woff2")}
@font-face{font-family:"IBM Plex Sans";font-weight:700;font-display:swap;src:url(/vendor/ibm-plex-sans-latin-700-normal.woff2) format("woff2")}
.cardlink{display:block;color:inherit;text-decoration:none}.cardlink:active .card,.cardlink:hover .card{border-color:var(--accent)}
.sums{display:grid;grid-template-columns:1fr;gap:12px}@media(min-width:560px){.sums{grid-template-columns:1fr 1fr}}
.sum{display:block;background:var(--panel);border:1px solid var(--line);border-radius:var(--radius-lg);padding:14px 16px;text-decoration:none;color:var(--ink)}.sum:active,.sum:hover{border-color:var(--accent)}.sum>b{display:block;margin-bottom:6px}.sum .line{display:flex;gap:6px;align-items:baseline;padding:4px 0;border-top:1px solid var(--line)}.sum .line>span:first-child{flex:1;min-width:0;overflow-wrap:anywhere}.sum .stat{display:block;color:var(--muted)}.sum .stat em{font-style:normal;font-weight:700;font-size:20px;color:var(--ink)}
.center{text-align:center;padding:60px 8px}.center h1{margin-bottom:12px}
.job h3{margin:0 0 2px;font-size:20px}.job .addr{color:var(--muted);margin:0 0 12px}.job dl{margin:12px 0 0;display:grid;grid-template-columns:auto 1fr;gap:6px 14px;font-size:14px}.job dt{color:var(--muted)}.job dd{margin:0}.job a{color:var(--accent);font-weight:600;text-decoration:none}
.embed{padding:0;overflow:hidden}.embed>*{display:block;width:100%;height:210px;border:0}
.todo{border-left:4px solid #f5a845}.todo .row{align-items:center}
</style></head><body>${body}${body.includes('<iframe') ? `<script>addEventListener('message',function(e){var d=e.data;if(!d||d.daso!=='height'||!/^https:\\/\\/[\\w-]+\\.dasoluft\\.com$/.test(e.origin))return;var f=document.querySelectorAll('iframe');for(var i=0;i<f.length;i++)if(f[i].contentWindow===e.source)f[i].style.height=Math.max(120,+d.height||0)+'px'})</script>` : ''}</body></html>`;

const top = (name, role, label) => `<header class="dh"><img src="/daso-logo.png" alt="Daso Lüftungsbau"><div class="who"><b>${esc(name || '')}</b>${esc(label || (role ? ROLE_LABEL[role] : ''))}</div><a class="out" href="/cdn-cgi/access/logout">Abmelden</a></header>`;
const tiles = (list) => `<h2>Werkzeuge</h2><nav class="tiles">${list.map((t) => `<a class="tile" href="${esc(t.url)}"><strong>${esc(t.name)}</strong><span>${esc(t.text)}</span></a>`).join('')}</nav>`;

export const noAccess = (email) => page('Kein Zugriff', `${top('', null)}<main class="dmain center"><h1>Kein Zugriff</h1><p>Für ${email ? '<b>' + esc(email) + '</b>' : 'diese Anmeldung'} ist noch kein Zugang eingerichtet.</p><p class="sub">Bitte melde dich im Büro, damit deine E-Mail-Adresse freigeschaltet wird.</p></main>`);

const link = (url, inner) => url ? `<a class="cardlink" href="${esc(url)}">${inner}</a>` : inner;
const sumCard = (url, title, lines) => `<a class="sum" href="${esc(url)}"><b>${esc(title)}</b>${lines.length ? lines.join('') : '<span class="empty">Keine Daten verfügbar.</span>'}</a>`;
const stat = (n, label) => `<span class="stat"><em>${esc(n)}</em> ${esc(label)}</span>`;

// c: { name, from, tiles, plan, requests, noEmail, nu, aufmass, urls }. A null value (failed query) leaves only its card empty.
export function planerPage(c) {
  const u = Object.fromEntries(c.tiles.map((t) => [t.key, t.url]));
  const planLines = c.plan == null ? [] : c.plan.length
    ? c.plan.map((r) => `<span class="line"><span>${esc(r.project)}</span><span class="pill">heute ${esc(r.today)}</span> <span class="pill">Woche ${esc(r.week)}</span></span>`)
    : ['<span class="empty">Diese Woche sind keine Einsätze geplant.</span>'];
  const cards = [
    sumCard(u.einteilung, 'Einsätze nach Projekt', planLines),
    sumCard(u.mitarbeiter, 'Mitarbeiter', [c.requests == null ? '' : stat(c.requests, 'offene Urlaubsanträge'), c.noEmail == null ? '' : stat(c.noEmail, 'ohne E-Mail-Adresse')].filter(Boolean)),
    sumCard(u.nachunternehmer, 'Nachunternehmer', c.nu ? [stat(c.nu.firms, 'aktive Firmen'), stat(c.nu.teams, 'Teams')] : []),
    sumCard(u.aufmass, 'Aufmaß', c.aufmass ? [stat(c.aufmass.drafts, 'Berichte im Entwurf'), stat(c.aufmass.created, 'heute erstellt')] : []),
  ];
  return page('Daso Portal', `${top(c.name, 'planer', c.roleLabel)}<main class="dmain"><h1>Hallo ${esc(c.name.split(' ')[0] || '')}</h1><p class="sub">${esc(fmtDay(c.from))} · ${esc(c.roleLabel || 'Planer')} · Überblick und alle Werkzeuge</p><h2>Überblick</h2><div class="sums">${cards.join('')}</div>${tiles(c.tiles)}</main>`);
}

function einteilungBlock(rows, url) {
  const body = rows.length ? rows.map((r) => {
    const abs = r.type && r.type !== 'project';
    const label = abs ? (TYPE[r.type] || r.type) : (r.project || 'Einsatz');
    return `<div class="row"><span class="day">${esc(fmtDay(r.day))}</span><span style="flex:1"><b>${esc(label)}</b>${!abs && r.address ? `<small>${esc(r.address)}</small>` : ''}</span></div>`;
  }).join('') : '<div class="empty">In den nächsten 7 Tagen bist du nicht eingeteilt.</div>';
  return `<h2>Meine Einteilung · nächste 7 Tage</h2>${link(url, `<div class="card">${body}</div>`)}`;
}

function leaveBlock(leave, url) {
  if (!leave) return '';
  const rows = [
    ...leave.requests.map((r) => `<div class="row"><span><b>Urlaub ${esc(fmtDay(r.start_day))}${r.end_day !== r.start_day ? ' – ' + esc(fmtDay(r.end_day)) : ''}</b></span><span class="pill ${r.status === 'approved' ? 'ok' : r.status === 'pending' ? '' : 'no'}">${esc(STATUS[r.status] || r.status)}</span></div>`),
    ...leave.absences.map((a) => `<div class="row"><span><b>${esc(a.type === 'other' && a.label ? a.label : TYPE[a.type] || a.type)}</b></span><span class="day">${esc(fmtDay(a.day))}</span></div>`),
  ];
  return `<h2>Urlaub und Abwesenheit</h2>${link(url, `<div class="card">${rows.join('') || '<div class="empty">Keine offenen Anträge oder Abwesenheiten.</div>'}</div>`)}`;
}

const frame = (title, url, height = 210) => `<div class="card embed"><iframe title="${esc(title)}" src="${esc(url)}" allow="geolocation" loading="lazy" style="height:${height}px"></iframe></div>`;
// Büro clock and leave run inside the Mitarbeiter app itself, so entries land there.
const punchBlock = (p, url) => p === undefined || !url ? '' : `<h2>Anwesenheit</h2>${frame('Stempeluhr', url + '/?embed=stempeluhr', 260)}`;
const officeLeaveBlock = (url) => `<h2>Urlaub</h2>${frame('Urlaub', url + '/?embed=urlaub', 420)}`;

const pendingBlock = (n, noEmail, url) => n === undefined ? '' : `<h2>Zu erledigen</h2>${link(url, `<div class="card"><div class="row"><b>Offene Urlaubsanträge</b><span class="pill ${n ? '' : 'ok'}">${n}</span></div>${noEmail == null ? '' : `<div class="row"><b>Mitarbeiter ohne E-Mail-Adresse</b><span class="pill ${noEmail ? '' : 'ok'}">${noEmail}</span></div>`}</div>`)}`;

const mapUrl = (a) => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(a);
const clock = (iso) => new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' });

function jobBlock(jobs, url) {
  if (jobs == null) return '';
  if (!jobs.length) return '<h2>Heute</h2><div class="card"><div class="empty">Heute bist du auf keiner Baustelle eingeteilt.</div></div>';
  const cards = jobs.map((j) => {
    const facts = [
      j.team.length ? `<dt>Team</dt><dd>${esc(j.team.join(', '))}</dd>` : '',
      ...j.contacts.map((c) => { const tel = c.mobile || c.phone; return `<dt>Ansprechpartner</dt><dd>${esc(c.name)}${c.role ? ' (' + esc(c.role) + ')' : ''}${tel ? ` · <a href="tel:${esc(tel.replace(/[^+\d]/g, ''))}">${esc(tel)}</a>` : ''}</dd>`; }),
      j.docs.length ? `<dt>Unterlagen</dt><dd><a href="${esc(url || '#')}">${esc(j.docs.map((d) => d.name).join(', '))}</a></dd>` : '',
    ].filter(Boolean).join('');
    return `<div class="card pad job"><h3>${esc(j.name)}</h3>${j.address ? `<p class="addr">${esc(j.address)}</p><div class="btns"><a class="btn primary" href="${esc(mapUrl(j.address))}">Route öffnen</a></div>` : ''}${facts ? `<dl>${facts}</dl>` : ''}</div>`;
  }).join('');
  return `<h2>Heute auf der Baustelle</h2>${cards}`;
}

// Things the person still has to do, so nothing has to be searched for.
function todoBlock(items) {
  if (!items?.length) return '';
  return `<h2>Offen für dich</h2><div class="card todo">${items.map((i) => `<div class="row"><span><b>${esc(i.text)}</b>${i.hint ? `<small>${esc(i.hint)}</small>` : ''}</span><a class="btn" href="${esc(i.url)}">${esc(i.action)}</a></div>`).join('')}</div>`;
}

const quickBlock = (links) => links.length ? `<h2>Schnellzugriff</h2><div class="btns">${links.map((l) => `<a class="btn" href="${esc(l.url)}">${esc(l.text)}</a>`).join('')}</div>` : '';

const fieldPunchBlock = (p, url) => p === undefined || !url ? '' : `<h2>Stempeluhr</h2><div class="card embed"><iframe title="Stempeluhr" src="${esc(url)}/embed/stempeluhr" allow="geolocation" loading="lazy"></iframe></div>`;

// c: { name, role, from, rows, leave, punch, pending, tiles }. Blocks that are null/undefined are left out.
export function startPage(c) {
  const first = c.name.split(' ')[0] || '';
  const field = c.job !== undefined;
  const quick = [c.urls?.einteilung && field ? { url: c.urls.einteilung, text: 'Stempeluhr und Spesen' } : null, c.urls?.mitarbeiter && c.leave ? { url: c.urls.mitarbeiter, text: 'Urlaub beantragen' } : null].filter(Boolean);
  return page('Daso Portal', `${top(c.name, c.role, c.roleLabel)}<main class="dmain"><h1>Hallo ${esc(first)}</h1><p class="sub">${esc(fmtDay(c.from))} · ${esc(c.roleLabel || ROLE_LABEL[c.role])}</p>${todoBlock(c.todo)}${jobBlock(c.job, c.urls?.einteilung)}${field ? fieldPunchBlock(c.fieldPunch, c.urls?.einteilung) : ''}${quickBlock(quick)}${pendingBlock(c.pending, c.noEmail, c.urls?.mitarbeiter)}${c.rows ? einteilungBlock(c.rows, c.urls?.einteilung) : ''}${punchBlock(c.punch, c.urls?.mitarbeiter)}${c.punch !== undefined && c.urls?.mitarbeiter ? officeLeaveBlock(c.urls.mitarbeiter) : leaveBlock(c.leave, c.urls?.mitarbeiter)}${tiles(c.tiles)}</main>`);
}
