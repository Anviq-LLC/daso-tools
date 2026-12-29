// Site time counts from 06:45 (Europe/Berlin). Starts before 04:00 are night shifts and stay as stamped.
const clock = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export function countFromEarliest<P extends { started: string; ended: string | null }>(p: P): P {
  const [h, m] = clock.format(new Date(p.started)).split(':').map(Number);
  const early = 6 * 60 + 45 - (h * 60 + m);
  if (early <= 0 || h < 4) return p;
  const started = new Date((Math.floor(Date.parse(p.started) / 60000) + early) * 60000).toISOString();
  return { ...p, started, ended: p.ended && Date.parse(p.ended) < Date.parse(started) ? started : p.ended };
}
