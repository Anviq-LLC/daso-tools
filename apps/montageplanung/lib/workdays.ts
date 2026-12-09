// 24 and 31 December are half working days, so vacation on them uses half a day.
export const vacationWeight = (day: string) => (/-12-(24|31)$/.test(day) ? 0.5 : 1);
export const vacationDays = (start: string, end: string) => workdays(start, end).reduce((n, day) => n + vacationWeight(day), 0);

export function workdays(start: string, end: string) {
  const days: string[] = [];
  for (let t = Date.parse(start); t <= Date.parse(end) && days.length < 400; t += 86400000) {
    const wd = new Date(t).getUTCDay();
    if (wd !== 0 && wd !== 6) days.push(new Date(t).toISOString().slice(0, 10));
  }
  return days;
}
