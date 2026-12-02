// Statements that fold one contractor entry into another: plannings move over (same project, day and type add up), then the duplicate is archived.
export type Stmt = { sql: string; args: unknown[] }
export function mergeContractorStatements(fromId: string, intoId: string, now: string): Stmt[] {
  const match = 'f.resource_id=? AND f.day=assignments.day AND f.project_id IS assignments.project_id AND f.assignment_type=assignments.assignment_type'
  return [
    { sql: `UPDATE assignments SET count=count+(SELECT f.count FROM assignments f WHERE ${match}) WHERE resource_id=? AND EXISTS (SELECT 1 FROM assignments f WHERE ${match})`, args: [fromId, intoId, fromId] },
    { sql: 'DELETE FROM assignments WHERE resource_id=? AND EXISTS (SELECT 1 FROM assignments t WHERE t.resource_id=? AND t.day=assignments.day AND t.project_id IS assignments.project_id AND t.assignment_type=assignments.assignment_type)', args: [fromId, intoId] },
    { sql: 'UPDATE assignments SET resource_id=? WHERE resource_id=?', args: [intoId, fromId] },
    { sql: 'UPDATE resources SET archived_at=? WHERE id=?', args: [now, fromId] },
  ]
}
