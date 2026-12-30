// Same rule Lohn uses to decide who is office staff. Keep both in step.
export const isOfficeRole = (role) => /büro|buero|office|verwaltung|geschäftsführ|geschaeftsfuehr|buchhalt|assistenz/i.test(role || '');

export const TYPES = ['vacation', 'unpaid', 'sick', 'homeoffice', 'other'];
export const SELF_TYPES = ['sick', 'homeoffice', 'other'];
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function validDay(s) {
  return DAY.test(s) && !isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
}

// Public holidays of Rheinland-Pfalz, as in the Einteilung.
function isHoliday(day) {
  const y = +day.slice(0, 4), a = y % 19, b = Math.floor(y / 100), c = y % 100, f = Math.floor((b + 8) / 25);
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - f + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const easter = Date.UTC(y, Math.floor((h + l - 7 * m + 114) / 31) - 1, ((h + l - 7 * m + 114) % 31) + 1);
  const moving = [-2, 1, 39, 50, 60].map((n) => new Date(easter + n * 86400000).toISOString().slice(5, 10));
  return ['01-01', '05-01', '10-03', '11-01', '12-25', '12-26', ...moving].includes(day.slice(5));
}

export function workdays(start, end) {
  const days = [];
  for (let t = Date.parse(start); t <= Date.parse(end) && days.length < 400; t += 86400000) {
    const wd = new Date(t).getUTCDay();
    const day = new Date(t).toISOString().slice(0, 10);
    if (wd !== 0 && wd !== 6 && !isHoliday(day)) days.push(day);
  }
  return days;
}

export function cleanAbsence(v, allowed) {
  const type = String(v?.type ?? '');
  const label = String(v?.label ?? '').trim().slice(0, 60);
  if (!validDay(v?.day)) throw new Error('Bitte ein gültiges Datum angeben.');
  if (!allowed.includes(type)) throw new Error('Diese Art von Eintrag darfst du nicht anlegen.');
  if (type === 'other' && !label) throw new Error('Bitte eine Bezeichnung eingeben, z. B. Seminar.');
  return { day: v.day, type, label: type === 'other' ? label : '' };
}

const berlinDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' });
const berlinTime = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' });

// Stamped hours and reports per person and day, for the office calendar. A running entry adds no hours yet.
export function punchDays(rows) {
  const out = {};
  for (const p of rows) {
    const day = berlinDay.format(new Date(p.started));
    const cell = ((out[p.employee_id] ||= {})[day] ||= { minutes: 0, notes: [] });
    const pause = Number(p.pause) || 0;
    if (p.ended) cell.minutes += Math.max(0, Math.round((Date.parse(p.ended) - Date.parse(p.started)) / 60000) - pause);
    cell.notes.push(berlinTime.format(new Date(p.started)) + ' bis ' + (p.ended ? berlinTime.format(new Date(p.ended)) : 'läuft') +
      (pause ? ', Pause ' + pause + ' Min.' : '') + (p.report ? ': ' + p.report : ''));
  }
  return out;
}

// Pause in minutes; it can never be longer than the shift itself.
export function cleanPause(pause, started, ended) {
  if (pause === null || pause === undefined || pause === '') return null;
  const n = Number(pause);
  if (!Number.isFinite(n) || n < 0 || n > 10080) throw new Error('Bitte eine gültige Pause in Minuten angeben.');
  if (n * 60000 > Date.parse(ended) - Date.parse(started)) throw new Error('Die Pause darf nicht länger als die Anwesenheit sein.');
  return n;
}

export function cleanVacation(v, today, existingOverlap) {
  if (!validDay(v?.start) || !validDay(v?.end)) throw new Error('Bitte gültige Daten angeben.');
  if (v.end < v.start) throw new Error('Das Ende liegt vor dem Beginn.');
  if (v.start < today) throw new Error('Der Beginn liegt in der Vergangenheit.');
  if (Date.parse(v.end) - Date.parse(v.start) > 59 * 86400000) throw new Error('Bitte höchstens 60 Tage pro Antrag wählen.');
  if (!workdays(v.start, v.end).length) throw new Error('Im Zeitraum liegt kein Arbeitstag.');
  if (existingOverlap) throw new Error('Für diesen Zeitraum gibt es schon einen Antrag.');
  return { start: v.start, end: v.end, note: String(v.note ?? '').trim().slice(0, 200) };
}
