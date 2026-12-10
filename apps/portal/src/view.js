import { ROLE_LABEL } from './roles.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
export const fmtDay = (d) => { const t = new Date(d + 'T00:00:00Z'); return `${WD[t.getUTCDay()]}, ${String(t.getUTCDate()).padStart(2, '0')}.${String(t.getUTCMonth() + 1).padStart(2, '0')}.`; };
const TYPE = { vacation: 'Urlaub', unpaid: 'Unbezahlt frei', sick: 'Krank', homeoffice: 'Homeoffice', other: 'Sonstiges', school: 'Schule' };
const STATUS = { pending: 'Offen', approved: 'Genehmigt', rejected: 'Abgelehnt', declined: 'Abgelehnt' };

const page = (title, body) => `<!doctype html><html lang="de"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#492ade"><meta name="robots" content="noindex"><title>${esc(title)}</title><link rel="icon" type="image/png" href="/favicon.png"><link rel="stylesheet" href="/daso-tokens.css"><style>
@font-face{font-family:"IBM Plex Sans";font-weight:400;font-display:swap;src:url(/vendor/ibm-plex-sans-latin-400-normal.woff2) format("woff2")}
@font-face{font-family:"IBM Plex Sans";font-weight:600;font-display:swap;src:url(/vendor/ibm-plex-sans-latin-600-normal.woff2) format("woff2")}
@font-face{font-family:"IBM Plex Sans";font-weight:700;font-display:swap;src:url(/vendor/ibm-plex-sans-latin-700-normal.woff2) format("woff2")}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 var(--font)}
header{background:#fff;border-bottom:1px solid var(--line);padding:10px 16px;display:flex;align-items:center;gap:12px}header img{height:40px;width:auto}header div{margin-left:auto;text-align:right;font-size:13px;color:var(--muted);line-height:1.3}header b{display:block;color:var(--ink)}header a.logout{color:var(--accent);font-size:13px;font-weight:600;text-decoration:none;white-space:nowrap;display:inline-flex;align-items:center;min-height:44px;padding:0 4px}header a.logout:hover{text-decoration:underline}
main{max-width:760px;margin:0 auto;padding:18px 16px 40px}h1{font-size:24px;margin:4px 0 4px;letter-spacing:-.4px}h2{font-size:13px;text-transform:uppercase;letter-spacing:1.4px;color:var(--muted);margin:26px 0 10px}
.sub{color:var(--muted);margin:0 0 12px}.tiles{display:grid;grid-template-columns:1fr;gap:12px}@media(min-width:560px){.tiles{grid-template-columns:1fr 1fr}}
.tile{display:block;background:#fff;border:1px solid var(--line);border-radius:var(--radius-lg);padding:20px 18px;min-height:96px;text-decoration:none;color:var(--ink);box-shadow:var(--shadow)}.tile:active,.tile:hover{border-color:var(--accent)}.tile strong{display:block;font-size:20px;color:var(--accent)}.tile span{color:var(--muted);font-size:14px}
.card{background:#fff;border:1px solid var(--line);border-radius:var(--radius-lg);padding:6px 16px}.row{padding:12px 0;border-top:1px solid var(--line);display:flex;gap:12px;justify-content:space-between;align-items:baseline}.row:first-child{border-top:0}.row b{font-weight:600}.row small{display:block;color:var(--muted)}.day{white-space:nowrap;font-weight:600;min-width:74px}
.empty{padding:14px 0;color:var(--muted)}.pill{font-size:12px;border-radius:6px;padding:3px 8px;background:var(--soft);color:var(--accent);white-space:nowrap}.pill.ok{background:#eaf6f0;color:var(--ok)}.pill.no{background:#fcefee;color:var(--err)}
.cardlink{display:block;color:inherit;text-decoration:none}.cardlink:active .card,.cardlink:hover .card{border-color:var(--accent)}.sums{display:grid;grid-template-columns:1fr;gap:12px}@media(min-width:560px){.sums{grid-template-columns:1fr 1fr}}.sum{display:block;background:#fff;border:1px solid var(--line);border-radius:var(--radius-lg);padding:14px 16px;text-decoration:none;color:var(--ink)}.sum:active,.sum:hover{border-color:var(--accent)}.sum>b{display:block;margin-bottom:6px}.sum .line{display:flex;gap:6px;align-items:baseline;padding:4px 0;border-top:1px solid var(--line)}.sum .line>span:first-child{flex:1;min-width:0;overflow-wrap:anywhere}.sum .stat{display:block;color:var(--muted)}.sum .stat em{font-style:normal;font-weight:700;font-size:20px;color:var(--ink)}
.center{text-align:center;padding:60px 8px}.center h1{margin-bottom:12px}
</style></head><body>${body}</body></html>`;

const top = (name, role, label) => `<header><img src="/daso-logo.png" alt="Daso Lüftungsbau"><div><b>${esc(name || '')}</b>${esc(label || (role ? ROLE_LABEL[role] : ''))}</div><a class="logout" href="/cdn-cgi/access/logout">Abmelden</a></header>`;
const tiles = (list) => `<h2>Werkzeuge</h2><nav class="tiles">${list.map((t) => `<a class="tile" href="${esc(t.url)}"><strong>${esc(t.name)}</strong><span>${esc(t.text)}</span></a>`).join('')}</nav>`;

export const noAccess = (email) => page('Kein Zugriff', `${top('', null)}<main class="center"><h1>Kein Zugriff</h1><p>Für ${email ? '<b>' + esc(email) + '</b>' : 'diese Anmeldung'} ist noch kein Zugang eingerichtet.</p><p class="sub">Bitte melde dich im Büro, damit deine E-Mail-Adresse freigeschaltet wird.</p></main>`);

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
  return page('Daso Portal', `${top(c.name, 'planer', c.roleLabel)}<main><h1>Hallo ${esc(c.name.split(' ')[0] || '')}</h1><p class="sub">${esc(fmtDay(c.from))} · ${esc(c.roleLabel || 'Planer')} · Überblick und alle Werkzeuge</p><h2>Überblick</h2><div class="sums">${cards.join('')}</div>${tiles(c.tiles)}</main>`);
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

const punchBlock = (p) => p === undefined ? '' : `<h2>Anwesenheit</h2><div class="card"><div class="row"><b>${p ? 'Eingestempelt seit ' + esc(new Date(p.started).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' })) + ' Uhr' : 'Nicht eingestempelt'}</b><span class="pill ${p ? 'ok' : ''}">${p ? 'Aktiv' : 'Aus'}</span></div></div>`;

const pendingBlock = (n, noEmail, url) => n === undefined ? '' : `<h2>Zu erledigen</h2>${link(url, `<div class="card"><div class="row"><b>Offene Urlaubsanträge</b><span class="pill ${n ? '' : 'ok'}">${n}</span></div>${noEmail == null ? '' : `<div class="row"><b>Mitarbeiter ohne E-Mail-Adresse</b><span class="pill ${noEmail ? '' : 'ok'}">${noEmail}</span></div>`}</div>`)}`;

// c: { name, role, from, rows, leave, punch, pending, tiles }. Blocks that are null/undefined are left out.
export function startPage(c) {
  const first = c.name.split(' ')[0] || '';
  return page('Daso Portal', `${top(c.name, c.role, c.roleLabel)}<main><h1>Hallo ${esc(first)}</h1><p class="sub">${esc(fmtDay(c.from))} · ${esc(c.roleLabel || ROLE_LABEL[c.role])}</p>${tiles(c.tiles)}${pendingBlock(c.pending, c.noEmail, c.urls?.mitarbeiter)}${c.rows ? einteilungBlock(c.rows, c.urls?.einteilung) : ''}${punchBlock(c.punch)}${leaveBlock(c.leave, c.urls?.mitarbeiter)}</main>`);
}
