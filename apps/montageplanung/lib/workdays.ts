import { holiday } from './hours';

// Half working days (MM-TT) come from the Lohn settings; these are the defaults.
export const DEFAULT_HALF_DAYS = ['12-24', '12-31'];
export const vacationWeight = (day: string, halfDays: readonly string[] = DEFAULT_HALF_DAYS) => (halfDays.includes(day.slice(5)) ? 0.5 : 1);
export const vacationDays = (start: string, end: string, halfDays: readonly string[] = DEFAULT_HALF_DAYS) => workdays(start, end).reduce((n, day) => n + vacationWeight(day, halfDays), 0);

export function workdays(start: string, end: string) {
  const days: string[] = [];
  for (let t = Date.parse(start); t <= Date.parse(end) && days.length < 400; t += 86400000) {
    const wd = new Date(t).getUTCDay();
    const day = new Date(t).toISOString().slice(0, 10);
    if (wd !== 0 && wd !== 6 && !holiday(day)) days.push(day);
  }
  return days;
}
