const $ = (id) => document.getElementById(id);
const SEV = { hoch: 'Hoch', mittel: 'Mittel', niedrig: 'Niedrig' };
const state = { data: null, severity: '', tool: '' };

function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) k === 'class' ? (n.className = v) : n.setAttribute(k, v);
  for (const k of kids.flat()) n.append(k);
  return n;
}

function badge(label, count, cls, onClick) {
  const b = el('button', { type: 'button', class: 'badge ' + cls, 'aria-label': `${label}: ${count}` }, el('strong', {}, String(count)), el('span', {}, label));
  b.onclick = onClick;
  return b;
}

function render() {
  const { summary, findings } = state.data;
  const total = badge('Befunde gesamt', summary.total, summary.total ? '' : 'ok', () => { state.severity = ''; state.tool = ''; render(); });
  $('badges').replaceChildren(total, ...Object.entries(SEV).map(([k, label]) => badge(label, summary.bySeverity[k] || 0, k, () => { state.severity = k; render(); })));

  const tools = [...new Set(findings.map((f) => f.link.tool))].sort();
  const sev = el('select', { 'aria-label': 'Schwere' }, el('option', { value: '' }, 'Alle Schweregrade'), ...Object.entries(SEV).map(([k, v]) => el('option', { value: k }, v)));
  sev.value = state.severity;
  sev.onchange = () => { state.severity = sev.value; render(); };
  const tool = el('select', { 'aria-label': 'Tool' }, el('option', { value: '' }, 'Alle Tools'), ...tools.map((t) => el('option', { value: t }, `${t} (${findings.filter((f) => f.link.tool === t).length})`)));
  tool.value = state.tool;
  tool.onchange = () => { state.tool = tool.value; render(); };
  $('filters').replaceChildren(sev, tool);

  const shown = findings.filter((f) => (!state.severity || f.severity === state.severity) && (!state.tool || f.link.tool === state.tool));
  $('list').replaceChildren(...(shown.length ? shown.map(item) : [el('p', { class: 'empty' }, findings.length ? 'Keine Befunde für diesen Filter.' : 'Keine Datenprobleme gefunden.')]));
  $('stamp').textContent = 'Geprüft am ' + new Date(state.data.generatedAt).toLocaleString('de-DE');
}

async function send(a, value, button) {
  if (a.input && !value) { $('msg').textContent = 'Bitte zuerst etwas eingeben oder auswählen.'; return; }
  if (a.confirm && !window.confirm(a.confirm)) return;
  button.disabled = true;
  $('msg').textContent = '';
  try {
    const res = await fetch('/api/fix', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: a.op, id: a.id, value }) });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Nicht gespeichert.');
    await load();
  } catch (e) {
    button.disabled = false;
    button.closest('li').querySelector('.error').textContent = e.message;
  }
}

function control(a, name) {
  let field = null;
  if (a.input?.type === 'select') {
    field = el('select', { 'aria-label': `${a.label}: ${name}` }, el('option', { value: '' }, a.input.placeholder), a.input.options.map((o) => el('option', { value: o.value }, o.label)));
    field.value = a.input.value || '';
  } else if (a.input) {
    field = el('input', { type: a.input.type, 'aria-label': `${a.label}: ${name}`, placeholder: a.input.placeholder || '' });
    field.value = a.input.value || '';
  }
  const button = el('button', { type: field ? 'submit' : 'button' }, a.label);
  const form = el('form', { novalidate: '' }, field || [], button);
  form.onsubmit = (e) => { e.preventDefault(); send(a, field.value.trim(), button); };
  if (!field) button.onclick = () => send(a, '', button);
  return form;
}

function record(r) {
  return el('li', {},
    el('div', { class: 'who' }, el('strong', {}, r.name), r.detail ? el('span', { class: 'muted' }, r.detail) : [], r.link ? el('a', { href: r.link.url, target: '_blank', rel: 'noopener' }, `${r.link.label} →`) : []),
    el('div', { class: 'actions' }, (r.actions || []).map((a) => control(a, r.name))),
    el('p', { class: 'error', role: 'alert' }));
}

function item(f) {
  const link = f.link.url ? el('a', { href: f.link.url, target: '_blank', rel: 'noopener' }, `${f.link.label} →`) : el('span', { class: 'muted' }, `Zu finden in: ${f.link.tool}`);
  return el('article', { class: 'item ' + f.severity },
    el('h2', {}, el('span', { class: 'tag ' + f.severity }, SEV[f.severity]), f.category),
    el('p', { class: 'what' }, f.text),
    el('p', { class: 'muted' }, 'Folge: ' + f.impact),
    el('p', { class: 'fix' }, 'So lösen: ' + f.fix),
    el('ul', {}, f.records.map(record)),
    f.records.some((r) => r.link) ? [] : link);
}

async function load() {
  $('msg').textContent = '';
  try {
    const res = await fetch('/api/findings', { cache: 'no-store' });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Nicht geladen.');
    state.data = await res.json();
    render();
  } catch (e) { $('msg').textContent = e.message; }
}

$('reload').onclick = load;
load();
