// One table model for the printed Stundenzettel and the PDF, so both show the same rows.
const known = (rows, f) => (rows.length && rows.every((r) => f(r) !== null && f(r) !== undefined) ? rows.reduce((s, r) => s + f(r), 0) : null);
const perHead = (r) => (r.persons > 0 && r.minutes != null ? r.minutes / r.persons : null);

export function teamTable(rows, days, membersOf = () => []) {
  const day = (r) => r.day || r.date;
  return [...new Set(rows.map((r) => r.team))].map((team) => {
    const rr = rows.filter((r) => r.team === team);
    const at = (d) => rr.filter((r) => day(r) === d);
    return {
      team,
      estimated: rr.some((r) => r.estimated),
      manual: rr.some((r) => r.manual),
      days: days.map((d) => known(at(d), (r) => r.minutes)),
      minutes: known(rr, (r) => r.minutes),
      costCents: known(rr, (r) => r.costCents),
      members: membersOf(team).map((name) => ({ name, days: days.map((d) => (at(d).length ? known(at(d), perHead) : null)), total: known(rr, perHead) })),
    };
  });
}
