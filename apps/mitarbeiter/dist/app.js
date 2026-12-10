const $ = (id) => document.getElementById(id);
const state = { me: null, tab: '', month: new Date().toISOString().slice(0, 7) };

async function api(path, body) {
  const res = await fetch('/api/' + path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const out = await res.json().catch(() => ({}));
  $('msg').textContent = res.ok ? '' : out.error || 'Fehler';
  return res.ok ? out : null;
}

// Small DOM helper: text is always set as text, never as HTML.
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el[k] = v;
    else if (v !== false && v !== undefined) el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}
const btn = (label, onclick, primary = false) => h('button', { class: 'btn' + (primary ? ' primary' : ''), type: 'button', onclick }, label);
const field = (label, input) => h('label', { class: 'field' }, h('span', {}, label), input);
// Break times are typed in hours (free value, comma allowed) and sent in minutes.
const pauseInput = (minutes = 0) => h('input', { type: 'text', inputmode: 'decimal', placeholder: 'Std. (0,5) oder Min. (45 min)', value: minutes ? String(Math.round(minutes / 60 * 1e4) / 1e4).replace('.', ',') : '' });
const pauseMinutes = (el) => {
  const t = el.value.trim().toLowerCase().replace(',', '.');
  if (!t) return 0;
  const min = /^(\d+\.?\d*|\.\d+)\s*(m|min|min\.|minuten?)$/.exec(t);
  const hm = /^(\d*):([0-5]?\d)$/.exec(t);
  const minutes = min ? Number(min[1]) : hm ? Number(hm[1] || 0) * 60 + Number(hm[2]) : /^(\d+\.?\d*|\.\d+)\s*(h|std\.?)?$/.test(t) ? parseFloat(t) * 60 : NaN;
  if (!Number.isFinite(minutes)) return el.value; // rejected by the server with a clear message
  return Math.round(minutes * 1e6) / 1e6;
};
const card = (title, ...kids) => h('section', { class: 'card' }, title ? h('div', { class: 'cardhead' }, h('h2', { style: 'margin:0;font-size:15px' }, title)) : null, ...kids);
const pad = (...kids) => h('div', { style: 'padding:18px 21px' }, ...kids);
const table = (head, rows, empty) => h('div', { class: 'tablewrap' }, rows.length
  ? h('table', {}, h('thead', {}, h('tr', {}, head.map((t) => h('th', { scope: 'col' }, t)))), h('tbody', {}, rows))
  : h('div', { class: 'empty' }, empty));
const fmtTime = (iso) => new Date(iso).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const fmtDay = (d) => d.split('-').reverse().join('.');
const TYPE_LABEL = { vacation: 'Urlaub', unpaid: 'Unbezahlter Urlaub', sick: 'Krank', homeoffice: 'Homeoffice', other: 'Sonstiges' };
const SHORT = { vacation: 'U', unpaid: 'UU', sick: 'K', homeoffice: 'HO' };

function monthNav() {
  const shift = (n) => { const [y, m] = state.month.split('-').map(Number); state.month = new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7); render(); };
  return h('div', { class: 'actions', style: 'margin-bottom:14px' }, btn('‹', () => shift(-1)), h('strong', {}, state.month.split('-').reverse().join('/')), btn('›', () => shift(1)));
}

// Backdated entry, or a correction of `entry` (admins only).
function punchForm({ entry, employees }) {
  const local = (iso) => iso ? new Date(new Date(iso).getTime() - new Date(iso).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '';
  const emp = employees && !entry ? h('select', {}, employees.map((e) => h('option', { value: e.id }, e.name))) : null;
  const started = h('input', { type: 'datetime-local', value: local(entry?.started) });
  const ended = h('input', { type: 'datetime-local', value: local(entry?.ended) });
  const pause = pauseInput(entry?.pause ?? 0);
  const report = h('textarea', { rows: 2, maxlength: 2000 });
  report.value = entry?.report ?? '';
  const save = async () => {
    if (!started.value || !ended.value) { $('msg').textContent = 'Bitte Beginn und Ende angeben.'; return; }
    const body = { id: entry?.id, employeeId: emp?.value, started: new Date(started.value).toISOString(), ended: new Date(ended.value).toISOString(), pause: pauseMinutes(pause), report: report.value };
    if (await api(entry ? 'punch/edit' : 'punch/add', body)) { state.edit = null; render(); }
  };
  return card(entry ? 'Eintrag bearbeiten: ' + entry.name : 'Nachstempeln', pad(
    h('div', { class: 'formgrid' }, emp ? field('Mitarbeiter', emp) : null, field('Beginn', started), field('Ende', ended), field('Pause in Stunden', pause), field('Bericht', report)),
    h('div', { class: 'actions', style: 'margin-top:14px' }, btn('Speichern', save, true), entry ? btn('Abbrechen', () => { state.edit = null; render(); }) : null)));
}

// ---- views ----
async function viewToday() {
  const me = await api('me');
  state.me = me || state.me;
  const open = me?.open;
  const report = h('textarea', { rows: 3, maxlength: 2000, placeholder: 'Was hast du gemacht?' });
  const pause = pauseInput();
  const punches = await api('punches?month=' + new Date().toISOString().slice(0, 7));
  const list = (punches?.punches || []).map((p) => h('tr', {}, h('td', {}, fmtTime(p.started)), h('td', {}, p.ended ? fmtTime(p.ended) : 'läuft'), h('td', {}, p.pause ?? ''), h('td', { style: 'white-space:normal' }, p.report)));
  return [
    card(open ? 'Eingestempelt seit ' + fmtTime(open.started) : 'Nicht eingestempelt',
      pad(open
        ? [h('div', { class: 'formgrid' }, field('Bericht (Pflicht)', report), field('Pause in Stunden', pause)), h('div', { class: 'actions', style: 'margin-top:14px' }, btn('Ausstempeln', async () => { if (await api('punch/out', { report: report.value, pause: pauseMinutes(pause) })) render(); }, true))]
        : btn('Einstempeln', async () => { if (await api('punch/in', {})) render(); }, true))),
    punchForm({}),
    card('Meine Zeiten (laufender Monat)', table(['Beginn', 'Ende', 'Pause (Min.)', 'Bericht'], list, 'Noch keine Einträge.')),
  ];
}

async function viewCalendar() {
  const cal = await api('calendar?month=' + state.month);
  if (!cal) return [];
  const [y, m] = state.month.split('-').map(Number);
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const days = Array.from({ length: count }, (_, i) => `${state.month}-${String(i + 1).padStart(2, '0')}`);
  const admin = state.me.admin;
  const emp = h('select', {}, cal.employees.map((e) => h('option', { value: e.id }, e.name)));
  const day = h('input', { type: 'date', value: days[0] });
  const type = h('select', {}, Object.entries(TYPE_LABEL).filter(([k]) => admin || ['sick', 'homeoffice', 'other'].includes(k)).map(([k, v]) => h('option', { value: k }, v)));
  const label = h('input', { maxlength: 60, placeholder: 'z. B. Seminar, Berufsschule' });
  if (!admin) emp.value = state.me.me.id;
  const save = async () => { if (await api('absence', { employeeId: emp.value, day: day.value, type: type.value, label: label.value })) render(); };
  const remove = async () => { if (await api('absence/delete', { employeeId: emp.value, day: day.value })) render(); };
  const cell = (e, d) => {
    const a = cal.days[e.id]?.[d];
    const wd = new Date(d).getUTCDay();
    const text = !a ? '' : a.type === 'away' ? '•' : a.type === 'other' ? (a.label || '?').slice(0, 4) : SHORT[a.type];
    return h('td', { title: a ? (a.type === 'away' ? 'abwesend' : (TYPE_LABEL[a.type] || '') + (a.label ? ': ' + a.label : '')) : '', style: `padding:8px 5px;text-align:center;${wd === 0 || wd === 6 ? 'background:#fafbfe;' : ''}${a ? 'background:var(--soft);color:var(--accent);font-weight:600' : ''}` }, text);
  };
  return [
    monthNav(),
    card('Bürokalender',
      table(['Mitarbeiter', ...days.map((d) => d.slice(8))], cal.employees.map((e) => h('tr', {}, h('td', {}, e.name), days.map((d) => cell(e, d)))), 'Noch keine Büromitarbeiter. Die Funktion muss „Büro“ enthalten.'),
      pad(h('p', { class: 'muted', style: 'margin:0' }, 'K = krank, U = Urlaub, UU = unbezahlter Urlaub, HO = Homeoffice. Kollegen sehen nur „•“ (abwesend), nie den Grund.'))),
    card('Eintrag setzen',
      h('div', { class: 'formgrid', style: 'padding:18px 21px;align-items:end' },
        admin ? field('Mitarbeiter', emp) : null, field('Tag', day), field('Art', type), field('Bezeichnung (bei „Sonstiges“)', label),
        h('div', { class: 'actions' }, btn('Speichern', save, true), btn('Entfernen', remove)))),
  ];
}

async function viewVacation() {
  const data = await api('vacation');
  const admin = state.me.admin;
  const start = h('input', { type: 'date' }), end = h('input', { type: 'date' }), note = h('input', { maxlength: 200 });
  const status = { pending: 'Offen', approved: 'Genehmigt', rejected: 'Abgelehnt', withdrawn: 'Zurückgezogen' };
  const rows = (data?.requests || []).map((r) => h('tr', {},
    admin ? h('td', {}, r.name) : null, h('td', {}, fmtDay(r.start_day) + ' – ' + fmtDay(r.end_day)), h('td', {}, r.note), h('td', {}, status[r.status] || r.status),
    h('td', {}, h('div', { class: 'actions' },
      r.status === 'pending' && admin ? [btn('Genehmigen', async () => { if (await api('vacation/decide', { id: r.id, approve: true })) render(); }, true), btn('Ablehnen', async () => { if (await api('vacation/decide', { id: r.id, approve: false })) render(); })] : null,
      r.status === 'pending' && !admin ? btn('Zurückziehen', async () => { if (await api('vacation/withdraw', { id: r.id })) render(); }) : null))));
  return [
    state.me.me?.office ? card('Urlaub beantragen', h('div', { class: 'formgrid', style: 'padding:18px 21px;align-items:end' }, field('Von', start), field('Bis', end), field('Notiz', note), h('div', { class: 'actions' }, btn('Beantragen', async () => { if (await api('vacation/request', { start: start.value, end: end.value, note: note.value })) render(); }, true)))) : null,
    card('Anträge', table([admin ? 'Mitarbeiter' : null, 'Zeitraum', 'Notiz', 'Status', ''].filter(Boolean), rows, 'Keine Anträge.')),
  ];
}

async function viewTimes() {
  const data = await api('punches?month=' + state.month);
  const rows = (data?.punches || []).map((p) => h('tr', {}, h('td', {}, p.name), h('td', {}, fmtTime(p.started)), h('td', {}, p.ended ? fmtTime(p.ended) : 'läuft'), h('td', {}, p.pause ?? ''), h('td', { style: 'white-space:normal' }, p.report),
    h('td', {}, btn('Bearbeiten', () => { state.edit = p; render(); }), btn('Löschen', async () => { if (confirm('Eintrag von ' + p.name + ' löschen?') && await api('punch/delete', { id: p.id })) render(); }))));
  const office = (await api('calendar?month=' + state.month))?.employees || [];
  return [monthNav(), punchForm({ entry: state.edit, employees: office }), card('Zeiten der Büromitarbeiter', table(['Mitarbeiter', 'Beginn', 'Ende', 'Pause (Min.)', 'Bericht', ''], rows, 'Keine Einträge in diesem Monat.'))];
}

const ACCESS = { planer: 'Planer', obermonteur: 'Obermonteur', monteur: 'Monteur', buchhaltung: 'Buchhaltung' };
const AUDIT_TEXT = { access_role: 'Zugriffsrolle geändert', access_created: 'Zugang angelegt', app_access: 'App-Zugang geändert' };

// Tool access (Planer, Obermonteur, ...) is separate from the job text. Only admins reach this view, the server checks again.
function accessCell(e, data) {
  if (!data.accessAvailable) return h('span', { class: 'muted' }, 'Nicht verfügbar');
  if (!e.email) return h('span', { class: 'muted' }, 'E-Mail fehlt');
  if (e.archived_at) return h('span', { class: 'muted' }, e.access ? ACCESS[e.access] || e.access : 'Kein Zugang');
  if (e.accessConflict) return h('span', { class: 'muted' }, 'E-Mail in der Einteilung vergeben');
  const sel = h('select', { 'aria-label': 'Zugriffsrolle von ' + e.name },
    e.access ? null : h('option', { value: '' }, 'Kein Zugang'),
    Object.entries(ACCESS).map(([k, v]) => h('option', { value: k, selected: k === e.access }, v)));
  const save = btn('Speichern', async () => {
    if (!sel.value) return;
    if (!confirm(`Zugriffsrolle von ${e.name} auf ${ACCESS[sel.value]} setzen?`)) return;
    if (await api('employees/access', { id: e.id, accessRole: sel.value })) render();
  });
  // Only a hint: the job text never changes the access role by itself.
  const hint = /obermonteur/i.test(e.role) && !['obermonteur', 'planer'].includes(e.access) ? h('small', { class: 'muted' }, 'Funktion Obermonteur, Zugriffsrolle weicht ab.') : null;
  return h('div', { class: 'actions' }, sel, save, hint);
}

async function viewStaff() {
  const data = await api('employees');
  if (!data) return [];
  const log = await api('employees/audit');
  const f = { id: h('input', { type: 'hidden' }), name: h('input', { maxlength: 100, placeholder: 'Vor- und Nachname', required: true }), role: h('input', { maxlength: 60, placeholder: 'z. B. Monteur oder Büro', list: 'roles' }), email: h('input', { type: 'email', placeholder: 'Login-E-Mail (nur für Büro)' }) };
  const bulk = h('textarea', { rows: 6, style: 'width:100%', placeholder: 'Max Mustermann; Monteur; max@example.com' });
  const title = h('h2', { style: 'margin:0;font-size:15px' }, 'Mitarbeiter hinzufügen');
  const reset = () => { for (const i of Object.values(f)) i.value = ''; title.textContent = 'Mitarbeiter hinzufügen'; };
  const rows = data.employees.map((e) => h('tr', {},
    h('td', {}, e.name), h('td', {}, e.role), h('td', {}, e.email || 'E-Mail fehlt'), h('td', {}, accessCell(e, data)),
    h('td', {}, h('span', { class: 'pill ' + (e.archived_at ? 'amber' : 'green') }, e.archived_at ? 'Archiviert' : 'Aktiv')),
    h('td', {}, h('div', { class: 'actions' },
      btn('Bearbeiten', () => { f.id.value = e.id; f.name.value = e.name; f.role.value = e.role; f.email.value = e.email || ''; title.textContent = 'Mitarbeiter bearbeiten'; f.name.focus(); }),
      btn(e.archived_at ? 'Wiederherstellen' : 'Archivieren', async () => { if (await api('employees/archive', { id: e.id, archived: !e.archived_at })) render(); }),
      e.archived_at ? btn('Endgültig löschen', async () => { if (confirm(`${e.name} endgültig löschen? Das kann nicht rückgängig gemacht werden.`) && await api('employees/delete', { id: e.id })) render(); }) : null))));
  return [
    card(null, h('div', { class: 'cardhead' },
      h('div', {}, h('strong', {}, data.master ? 'Dieses Tool ist führend.' : 'Dieses Tool ist noch nicht führend.'),
        h('p', { class: 'muted', style: 'margin:6px 0 0' }, data.master ? 'Die Einteilung übernimmt Name und Funktion von hier und legt keine Mitarbeiter mehr selbst an.' : 'Solange das aus ist, werden Mitarbeiter wie bisher in der Einteilung gepflegt. Zeiten und Abwesenheiten aus diesem Tool erreichen die Lohnabrechnung erst, wenn es führend ist.')),
      h('div', { class: 'actions' }, btn('Aus der Einteilung übernehmen', async () => { if (await api('import', {})) render(); }), btn(data.master ? 'Wieder ausschalten' : 'Als führend einschalten', async () => { if (await api('master', { on: !data.master })) render(); })))),
    card(null, h('div', { class: 'cardhead' }, title),
      h('div', { class: 'formgrid', style: 'padding:18px 21px;align-items:end' }, f.id, field('Name', f.name), field('Funktion', f.role), field('E-Mail', f.email),
        h('div', { class: 'actions' }, btn('Speichern', async () => { if (await api('employees', { id: f.id.value, name: f.name.value, role: f.role.value, email: f.email.value })) { render(); } }, true), btn('Abbrechen', reset))),
      h('datalist', { id: 'roles' }, ['Monteur', 'Obermonteur', 'Büro'].map((r) => h('option', {}, r)))),
    card(null, h('div', { class: 'cardhead' }, h('h2', { style: 'margin:0;font-size:15px' }, 'Liste importieren')),
      h('div', { style: 'padding:18px 21px' }, h('p', { class: 'muted', style: 'margin:0 0 8px' }, 'Eine Zeile pro Person: Name; Funktion; E-Mail. Bekannte Namen und E-Mail-Adressen werden übersprungen.'), bulk,
        h('div', { class: 'actions', style: 'margin-top:10px' }, btn('Importieren', async () => { const r = await api('employees/bulk', { text: bulk.value }); if (r) { $('msg').textContent = `${r.added} neu, ${r.skipped} übersprungen.` + (r.errors.length ? ' ' + r.errors.slice(0, 3).join(' ') : ''); render(); } }, true)))),
    card(null, h('p', { class: 'muted', style: 'margin:0;padding:14px 21px 0' }, 'Die Funktion beschreibt die Tätigkeit. Die Zugriffsrolle bestimmt, was jemand in Portal, Einteilung, Aufmaß und Nachunternehmer öffnen darf. Sie wird nur hier vergeben.'),
      table(['Name', 'Funktion', 'E-Mail', 'Zugriffsrolle', 'Status', ''], rows, 'Noch keine Mitarbeiter. Mit „Aus der Einteilung übernehmen“ die vorhandenen laden.')),
    card(null, h('details', { style: 'padding:14px 21px' }, h('summary', {}, `Verlauf der Zugriffsrollen (${log?.entries.length ?? 0})`),
      table(['Zeitpunkt', 'Von', 'Aktion', 'Mitarbeiter', 'Änderung'], (log?.entries || []).map((a) => h('tr', {}, h('td', {}, fmtTime(a.at)), h('td', {}, a.actor), h('td', {}, AUDIT_TEXT[a.action] || a.action), h('td', {}, a.employee_name), h('td', {}, (ACCESS[a.old_value] || 'Kein Zugang') + ' → ' + (ACCESS[a.new_value] || a.new_value)))), 'Noch keine Änderungen.'))),
  ];
}

async function viewAccess() {
  const [grants, data] = await Promise.all([api('access'), api('employees')]);
  if (!grants || !data) return [];
  const apps = Object.entries(grants.apps);
  const known = new Set(data.employees.map((e) => (e.email || '').toLowerCase()));
  // Logins without an employee record (shared mailboxes, the owner) stay visible and editable.
  const extra = Object.keys(grants.grants).filter((m) => !known.has(m)).map((m) => ({ id: '', name: 'Ohne Mitarbeiterdatensatz', email: m }));
  const rows = [...data.employees.filter((e) => !e.archived_at), ...extra].map((e) => {
    const mine = grants.grants[(e.email || '').toLowerCase()] || {};
    const cells = apps.map(([key, def]) => {
      if (!e.email) return h('td', {}, h('span', { class: 'muted' }, '–'));
      const on = h('input', { type: 'checkbox', checked: key in mine, 'aria-label': def.label + ' für ' + e.name });
      const sel = def.roles.length ? h('select', { 'aria-label': 'Rolle in ' + def.label }, def.roles.map((r) => h('option', { value: r, selected: r === mine[key] }, r))) : null;
      const save = async () => { if (!(await api('access', { id: e.id, email: e.email, app: key, enabled: on.checked, role: sel ? sel.value : '' }))) on.checked = !on.checked; };
      on.onchange = save;
      if (sel) sel.onchange = () => { if (on.checked) save(); };
      return h('td', {}, h('div', { class: 'actions' }, on, sel));
    });
    return h('tr', {}, h('td', {}, e.name), h('td', {}, e.email || 'E-Mail fehlt'), ...cells);
  });
  return [card(null, h('p', { class: 'muted', style: 'margin:0;padding:14px 21px 0' }, 'Hier wird pro Person festgelegt, welche Apps sie öffnen dürfen. Archivieren oder Löschen entzieht den Zugang überall.'),
    table(['Name', 'E-Mail', ...apps.map(([, d]) => d.label)], rows, 'Noch keine Mitarbeiter.'))];
}

const VIEWS = { today: ['Heute', viewToday, (s) => s.me?.office], calendar: ['Kalender', viewCalendar, () => true], vacation: ['Urlaub', viewVacation, () => true], times: ['Zeiten', viewTimes, (s) => s.admin], staff: ['Stammdaten', viewStaff, (s) => s.admin], access: ['Zugänge', viewAccess, (s) => s.admin] };

async function render() {
  const available = Object.entries(VIEWS).filter(([, v]) => v[2]({ ...state.me, me: state.me?.me }));
  if (!available.some(([k]) => k === state.tab)) state.tab = available[0]?.[0] || '';
  $('tabs').replaceChildren(...available.map(([k, v]) => h('button', { class: 'navbtn' + (k === state.tab ? ' active' : ''), type: 'button', onclick: () => { state.tab = k; render(); } }, v[0])));
  $('crumb').textContent = state.tab ? '/ ' + VIEWS[state.tab][0] : '';
  const nodes = state.tab ? await VIEWS[state.tab][1]() : [];
  // Every page starts with a small label and its title, as in Aufmass and Montageplanung.
  const heading = state.tab ? h('div', { class: 'heading' }, h('div', {}, h('div', { class: 'eyebrow' }, 'DASO · MITARBEITER'), h('h1', {}, VIEWS[state.tab][0]))) : null;
  $('view').replaceChildren(...[heading, ...nodes].filter(Boolean));
}

state.me = await api('me');
if (state.me) {
  $('user').replaceChildren(state.me.email, h('small', {}, state.me.admin ? 'Planer' : 'Mitarbeiter'));
  render();
}
