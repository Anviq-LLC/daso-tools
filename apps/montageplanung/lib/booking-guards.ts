export const futureBookingsSql = (kind: 'project' | 'resource', id: string, today: string) =>
  kind === 'project'
    ? { sql: 'SELECT COUNT(*) AS n FROM assignments WHERE project_id = ? AND day > ?', args: [id, today] }
    : { sql: "SELECT COUNT(*) AS n FROM assignments WHERE resource_id = ? AND assignment_type = 'project' AND day > ?", args: [id, today] }

export const absenceConflictSql = (resourceIds: string[], start: string, end: string) => ({
  sql: `SELECT resource_id, day FROM assignments WHERE resource_id IN (${resourceIds.map(() => '?').join(',')}) AND day >= ? AND day <= ? AND assignment_type IN ('vacation','sick','unpaid') ORDER BY day LIMIT 1`,
  args: [...resourceIds, start, end],
})

export const germanDay = (day: string) => day.split('-').reverse().join('.')

// Archiving or deleting a project is for its own Obermonteur and for planners.
export const mayEndProject = (role: string, ownResourceId: string | null | undefined, foremanId: string | null | undefined) =>
  role === 'planer' || (role === 'obermonteur' && !!ownResourceId && ownResourceId === foremanId)
