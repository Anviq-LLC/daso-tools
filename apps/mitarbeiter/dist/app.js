const $ = (id) => document.getElementById(id);
const state = { me: null, tab: '', month: new Date().toISOString().slice(0, 7) };

async function api(path, body) {
  const res = await fetch('/api/' + path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const out = await res.json().catch(() => ({}));
  $('msg').textContent = res.ok ? out.cloudflare || '' : out.error || 'Fehler';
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
    const mark = !a ? '' : a.type === 'away' ? '•' : a.type === 'other' ? (a.label || '?').slice(0, 4) : SHORT[a.type];
    const time = cal.times[e.id]?.[d];
    const hours = !time ? '' : time.minutes ? (time.minutes / 60).toLocaleString('de-DE', { maximumFractionDigits: 1 }) : '…';
    const title = [a ? (a.type === 'away' ? 'abwesend' : (TYPE_LABEL[a.type] || '') + (a.label ? ': ' + a.label : '')) : '', ...(time?.notes || [])].filter(Boolean).join('\n');
    const text = [mark, hours].filter(Boolean).join(' ');
    return h('td', { title, style: `padding:8px 5px;text-align:center;${wd === 0 || wd === 6 ? 'background:#fafbfe;' : ''}${a ? 'background:var(--soft);color:var(--accent);font-weight:600' : ''}` }, text);
  };
  return [
    monthNav(),
    card('Bürokalender',
      table(['Mitarbeiter', ...days.map((d) => d.slice(8))], cal.employees.map((e) => h('tr', {}, h('td', {}, e.name), days.map((d) => cell(e, d)))), 'Noch keine Büromitarbeiter. Die Funktion muss „Büro“ enthalten.'),
      pad(h('p', { class: 'muted', style: 'margin:0' }, 'Zahlen = gestempelte Stunden, mit der Maus darüber erscheinen Zeiten und Bericht. K = krank, U = Urlaub, UU = unbezahlter Urlaub, HO = Homeoffice. Kollegen sehen nur „•“ (abwesend), nie den Grund.'))),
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
const AUDIT_TEXT = { access_role: 'Zugriffsrolle geändert', access_created: 'Zugang angelegt', app_access: 'App-Zugang geändert', app_role: 'Rolle gesetzt', cloudflare_email: 'Cloudflare-Anmeldeliste' };

function cloudflareCard(d) {
  if (!d) return null;
  const token = h('input', { type: 'password', autocomplete: 'off', placeholder: 'Cloudflare API-Token' });
  if (!d.configured) return card(null, h('div', { class: 'cardhead' }, h('h2', {}, 'Anmeldeliste bei Cloudflare')),
    h('div', { style: 'padding:18px 21px' }, h('p', { class: 'muted', style: 'margin:0 0 10px' }, 'Hier lassen sich E-Mail-Adressen außerhalb der Firmendomain zur Cloudflare-Anmeldung hinzufügen oder entfernen. Dafür braucht diese Seite einen Token mit „Access: Apps und Richtlinien“ (Lesen und Bearbeiten).'),
      h('div', { class: 'actions' }, token, btn('Speichern und prüfen', async () => { if (await api('cloudflare/token', { token: token.value })) render(); }, true))));
  const rows = d.apps.flatMap((app) => app.policies.map((p) => {
    const mail = h('input', { type: 'email', placeholder: 'E-Mail hinzufügen' });
    const editable = p.decision === 'allow';
    const change = async (email, add) => { if (await api('cloudflare/email', { appId: app.id, policyId: p.id, email, add })) render(); };
    return h('tr', {}, h('td', { style: 'white-space:normal' }, h('b', {}, app.name), h('div', { class: 'muted small' }, app.domains.join(', '))),
      h('td', { style: 'white-space:normal' }, p.name + (p.shared ? ` (gilt für ${p.apps} Apps)` : '')),
      h('td', { style: 'white-space:normal' }, p.emails.map((e) => h('span', { class: 'pill', style: 'margin:0 5px 4px 0;display:inline-block' }, e, editable && e !== d.you && !d.protectedEmails.includes(e) ? h('button', { class: 'textlink', style: 'margin-left:6px', onclick: () => { if (confirm(`${e} den Zugang entziehen?`)) change(e, false); } }, '×') : null)),
        p.otherRules ? h('div', { class: 'muted small' }, `Dazu ${p.otherRules} weitere Regel(n), hier nicht änderbar.`) : null),
      h('td', {}, editable ? h('div', { class: 'actions' }, mail, btn('Hinzufügen', () => mail.value && change(mail.value, true))) : null));
  }));
  return card(null, h('div', { class: 'cardhead' }, h('h2', {}, 'Anmeldeliste bei Cloudflare'), d.viaSecret ? h('small', { class: 'muted' }, 'Token als Secret hinterlegt') : btn('Token entfernen', async () => { if (confirm('Cloudflare-Token entfernen?') && await api('cloudflare/token', {})) render(); })),
    h('p', { class: 'muted', style: 'margin:0;padding:14px 21px 0' }, 'Wer hier oder über die Firmendomain zugelassen ist, kommt bis zur Anmeldung der Tools. Welche App jemand öffnen darf, steht oben bei den Zugängen.'),
    table(['App', 'Richtlinie', 'Zugelassene Adressen', ''], rows, 'Keine Richtlinien gefunden.'));
}

async function viewAccess() {
  const [grants, data, log, cf] = await Promise.all([api('access'), api('employees'), api('employees/audit'), api('cloudflare')]);
  if (!grants || !data) return [];
  const cloud = cloudflareCard(cf);
  const apps = Object.entries(grants.apps);
  const mineOf = (email) => grants.grants[(email || '').toLowerCase()] || {};
  const known = new Set(data.employees.map((e) => (e.email || '').toLowerCase()));
  // Logins without an employee record (shared mailboxes, the owner) stay visible and editable.
  const people = [...data.employees, ...Object.keys(grants.grants).filter((m) => !known.has(m)).map((m) => ({ id: '', name: m, role: '', email: m, loginOnly: true }))];

  const f = { id: h('input', { type: 'hidden' }), name: h('input', { maxlength: 100, placeholder: 'Vor- und Nachname', required: true }), role: h('input', { maxlength: 60, placeholder: 'z. B. Monteur oder Büro', list: 'roles' }), email: h('input', { type: 'email', placeholder: 'Login-E-Mail' }) };
  const bulk = h('textarea', { rows: 6, style: 'width:100%', placeholder: 'Max Mustermann; Monteur; max@example.com' });
  const title = h('h2', { style: 'margin:0;font-size:15px' }, 'Person hinzufügen');
  const form = h('details', { class: 'card', open: !!state.showForm },
    h('summary', { style: 'padding:16px 21px;cursor:pointer;font-weight:600' }, 'Person hinzufügen oder bearbeiten'),
    h('div', { class: 'formgrid', style: 'padding:6px 21px 20px;align-items:end' }, f.id, field('Name', f.name), field('Funktion', f.role), field('E-Mail', f.email),
      h('div', { class: 'actions' }, btn('Speichern', async () => {
        const creating = !f.id.value, mail = f.email.value.trim().toLowerCase();
        const out = await api('employees', { id: f.id.value, name: f.name.value, role: f.role.value, email: f.email.value });
        if (!out) return;
        state.showForm = false;
        if (creating && mail) state.openAccess = mail;
        render();
      }, true), btn('Abbrechen', () => { for (const i of Object.values(f)) i.value = ''; form.open = false; state.showForm = false; }))),
    h('datalist', { id: 'roles' }, ['Monteur', 'Obermonteur', 'Büro'].map((r) => h('option', {}, r))));

  const edit = (e) => { f.id.value = e.id; f.name.value = e.name; f.role.value = e.role; f.email.value = e.email || ''; form.open = true; state.showForm = true; f.name.focus(); };
  const linked = state.person && data.employees.find((e) => e.id === state.person);
  // After render, so the field is on the page and can take the focus.
  if (linked) { state.person = ''; setTimeout(() => edit(linked)); }

  const panel = (e) => {
    const mine = mineOf(e.email);
    const cells = apps.map(([key, def]) => {
      const on = h('input', { type: 'checkbox', checked: key in mine, 'aria-label': def.label });
      const sel = def.roles.length ? h('select', { class: 'pick', 'aria-label': 'Rolle in ' + def.label, style: 'margin-left:auto' }, def.roles.map((r) => h('option', { value: r, selected: r === mine[key] }, r))) : null;
      if (sel && !on.checked) sel.disabled = true;
      const save = async () => { const ok = await api('access', { id: e.id, email: e.email, app: key, enabled: on.checked, role: sel ? sel.value : '' }); if (ok) render(); else { on.checked = !on.checked; if (sel) sel.disabled = !on.checked; } };
      on.onchange = save;
      if (sel) sel.onchange = () => { if (on.checked) save(); };
      return h('label', { class: 'checkrow', style: 'align-items:center;border:1px solid var(--line);border-radius:8px;padding:10px 12px' }, on, h('span', {}, def.label), sel);
    });
    return h('tr', {}, h('td', { colspan: 6, style: 'background:#fcfbff;white-space:normal' }, h('div', { class: 'formgrid', style: 'grid-template-columns:repeat(3,minmax(0,1fr))' }, cells)));
  };


  // Whether a login address gets past the Cloudflare sign-in: listed by address, covered by a domain rule, or not at all.
  const signIn = (email) => {
    if (!cf?.configured || !email) return h('span', { class: 'muted' }, '-');
    const m = email.toLowerCase(), pol = cf.apps.flatMap((a) => a.policies).filter((p) => p.decision === 'allow');
    if (pol.some((p) => p.emails.includes(m))) return h('span', { class: 'pill green' }, 'Eingetragen');
    if (pol.some((p) => p.domains.includes(m.split('@')[1]))) return h('span', { class: 'pill green' }, 'Über Domain');
    return h('span', { class: 'pill amber' }, 'Nicht freigegeben');
  };
  const roleCell = (e, matched) => {
    if (e.archived_at) return h('span', { class: 'muted' }, 'Kein Zugang');
    const sel = h('select', { class: 'pick', 'aria-label': 'Rolle von ' + (e.loginOnly ? e.email : e.name), disabled: !e.email },
      h('option', { value: '' }, 'Kein Zugang'),
      Object.entries(grants.roles).map(([k, v]) => h('option', { value: k, selected: k === matched }, v)),
      matched === 'individuell' ? h('option', { value: 'individuell', selected: true, disabled: true }, 'Individuell') : null);
    sel.onchange = async () => {
      if (sel.value === 'individuell') return;
      const label = sel.value ? grants.roles[sel.value] : 'Kein Zugang';
      if (!confirm(`${e.name} auf „${label}“ setzen? Alle App-Zugänge werden danach durch diese Rolle bestimmt.`)) { render(); return; }
      if (await api('access/role', { id: e.id, email: e.email, role: sel.value })) render(); else render();
    };
    return sel;
  };

  const rows = people.flatMap((e) => {
    const mine = mineOf(e.email), archived = !!e.archived_at, open = state.openAccess === (e.email || '').toLowerCase();
    const matched = grants.matched[(e.email || '').toLowerCase()] ?? '';
    const row = h('tr', { style: archived ? 'opacity:.6' : '' },
      h('td', {}, h('b', { style: 'font-weight:500;display:block' }, e.loginOnly ? 'Ohne Mitarbeiterdatensatz' : e.name), h('small', { class: 'muted' }, e.email || 'E-Mail fehlt')),
      h('td', {}, e.role || ''),
      h('td', {}, roleCell(e, matched)),
      h('td', {}, signIn(e.email)),
      h('td', {}, e.id ? h('span', { class: 'pill ' + (archived ? 'amber' : 'green') }, archived ? 'Archiviert' : 'Aktiv') : h('span', { class: 'pill' }, 'Nur Zugang')),
      h('td', {}, h('div', { class: 'actions', style: 'justify-content:flex-end' },
        e.email && !archived ? btn(open ? 'Schließen' : 'Anpassen', () => { state.openAccess = open ? null : e.email.toLowerCase(); render(); }) : null,
        e.id ? h('button', { class: 'btn quiet', type: 'button', onclick: () => edit(e) }, 'Bearbeiten') : null,
        e.id ? h('button', { class: 'btn quiet', type: 'button', onclick: async () => { if (archived || confirm(`${e.name} archivieren? Der Zugang zu allen Apps wird entzogen.`)) if (await api('employees/archive', { id: e.id, archived: !archived })) render(); } }, archived ? 'Wiederherstellen' : 'Archivieren') : null,
        e.id && archived ? h('button', { class: 'btn quiet danger', type: 'button', onclick: async () => { if (confirm(`${e.name} endgültig löschen? Das kann nicht rückgängig gemacht werden.`) && await api('employees/delete', { id: e.id })) render(); } }, 'Löschen') : null,
        e.loginOnly ? h('button', { class: 'btn quiet danger', type: 'button', onclick: async () => { if (!confirm(`Alle Zugänge von ${e.email} entziehen?`)) return; for (const k of Object.keys(mine)) if (!(await api('access', { id: '', email: e.email, app: k, enabled: false, role: '' }))) break; render(); } }, 'Entziehen') : null)));
    return open && !archived ? [row, panel(e)] : [row];
  });
  const changeText = (a) => a.action === 'cloudflare_email' ? (a.new_value || a.old_value) : a.action === 'app_role' ? a.old_value + ' → ' + a.new_value : a.action === 'app_access' ? (a.new_value ? 'Zugang: ' + a.new_value : 'Zugang entzogen: ' + a.old_value) : (ACCESS[a.old_value] || 'Kein Zugang') + ' → ' + (ACCESS[a.new_value] || a.new_value);
  const more = (label, ...nodes) => h('details', { class: 'card' }, h('summary', { style: 'padding:16px 21px;cursor:pointer;font-weight:600' }, label), ...nodes);
  return [
    card(null, h('div', { class: 'cardhead' }, h('p', { class: 'muted', style: 'margin:0' }, 'Jede Person hat eine Rolle, die festlegt, welche Apps sie öffnen darf. Die Cloudflare-Anmeldung wird dabei automatisch mitgepflegt. Unter „Anpassen“ lassen sich einzelne Apps abweichend setzen. Archivieren entzieht den Zugang überall.')),
      table(['Person', 'Funktion', 'Rolle', 'Anmeldung', 'Status', ''], rows, 'Noch keine Personen.')),
    form,
    more('Import und Führend-Schalter', card(null, h('div', { class: 'cardhead' },
      h('div', {}, h('strong', {}, data.master ? 'Dieses Tool ist führend.' : 'Dieses Tool ist noch nicht führend.'),
        h('p', { class: 'muted', style: 'margin:6px 0 0' }, data.master ? 'Die Einteilung übernimmt Name und Funktion von hier und legt keine Mitarbeiter mehr selbst an.' : 'Solange das aus ist, werden Mitarbeiter wie bisher in der Einteilung gepflegt. Zeiten und Abwesenheiten aus diesem Tool erreichen die Lohnabrechnung erst, wenn es führend ist.')),
      h('div', { class: 'actions' }, btn('Aus der Einteilung übernehmen', async () => { if (await api('import', {})) render(); }), btn(data.master ? 'Wieder ausschalten' : 'Als führend einschalten', async () => { if (await api('master', { on: !data.master })) render(); })))), card(null, h('div', { class: 'cardhead' }, h('h2', { style: 'margin:0;font-size:15px' }, 'Liste importieren')),
      h('div', { style: 'padding:18px 21px' }, h('p', { class: 'muted', style: 'margin:0 0 8px' }, 'Eine Zeile pro Person: Name; Funktion; E-Mail. Bekannte Namen und E-Mail-Adressen werden übersprungen.'), bulk,
        h('div', { class: 'actions', style: 'margin-top:10px' }, btn('Importieren', async () => { const r = await api('employees/bulk', { text: bulk.value }); if (r) { $('msg').textContent = `${r.added} neu, ${r.skipped} übersprungen.` + (r.errors.length ? ' ' + r.errors.slice(0, 3).join(' ') : ''); render(); } }, true))))),
    cloud ? more('Cloudflare-Richtlinien im Detail', cloud) : null,
    more(`Verlauf der Zugänge (${log?.entries.length ?? 0})`,
      table(['Zeitpunkt', 'Von', 'Aktion', 'Person', 'Änderung'], (log?.entries || []).map((a) => h('tr', {}, h('td', {}, fmtTime(a.at)), h('td', {}, a.actor), h('td', {}, AUDIT_TEXT[a.action] || a.action), h('td', {}, a.employee_name), h('td', {}, changeText(a)))), 'Noch keine Änderungen.')),
  ];
}

const VIEWS = { today: ['Heute', viewToday, (s) => s.me?.office], calendar: ['Kalender', viewCalendar, () => true], vacation: ['Urlaub', viewVacation, () => true], times: ['Zeiten', viewTimes, (s) => s.admin], access: ['Zugänge', viewAccess, (s) => s.admin] };

// Embedded in the portal: only the requested view, without the app frame.
const embed = new URLSearchParams(location.search).get('embed');
if (embed) document.body.classList.add('embed');
const embedViews = { stempeluhr: 'today', urlaub: 'vacation' };
async function renderEmbed() {
  const view = VIEWS[embedViews[embed]];
  $('view').replaceChildren(...(view && view[2](state.me) ? await view[1]() : [h('p', { class: 'muted' }, 'Hier nicht verfügbar.')]));
}

async function render() {
  if (embed) return renderEmbed();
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
if (state.me && embed) {
  new ResizeObserver(() => parent.postMessage({ daso: 'height', embed, height: document.documentElement.scrollHeight }, 'https://app.dasoluft.com')).observe(document.body);
  renderEmbed();
} else if (state.me) {
  $('user').replaceChildren(state.me.email, h('small', {}, state.me.roleLabel || (state.me.admin ? 'Planer' : 'Mitarbeiter')));
  state.person = new URLSearchParams(location.search).get('mitarbeiter') || '';
  if (state.person) state.tab = 'access';
  render();
}
