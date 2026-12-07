import type { Stmt } from './merge-contractors'

// Counts shown before two projects are merged. Read-only.
export type ProjectMergePreview = { moved: number; summed: number; dropped: number; documents: number; punches: number; fields: string[] }

const clash = (a: string) => `EXISTS (SELECT 1 FROM assignments t WHERE t.project_id=? AND t.resource_id=${a}.resource_id AND t.day=${a}.day)`
const contractor = "a.resource_id IN (SELECT id FROM resources WHERE kind='contractor')"
// Master data the target takes over from the source when it has none of its own.
const fillable = [['address', 'Adresse'], ['customer_id', 'Kunde'], ['foreman_id', 'Obermonteur'], ['project_email', 'Projekt-E-Mail'], ['measurement_email', 'Aufmaß-E-Mail'], ['invoice_email', 'Rechnungs-E-Mail'], ['order_number', 'Bestellnummer'], ['project_number', 'Projektnummer'], ['hourly_rate', 'Stundenverrechnungssatz']] as const

export function projectMergeCountsSql(fromId: string, intoId: string): Stmt {
  return {
    sql: `SELECT
      (SELECT COUNT(*) FROM assignments a WHERE a.project_id=? AND NOT ${clash('a')}) AS moved,
      (SELECT COUNT(*) FROM assignments a WHERE a.project_id=? AND ${clash('a')} AND ${contractor}) AS summed,
      (SELECT COUNT(*) FROM assignments a WHERE a.project_id=? AND ${clash('a')} AND NOT ${contractor}) AS dropped,
      (SELECT COUNT(*) FROM documents WHERE project_id=?) AS documents,
      (SELECT COUNT(*) FROM punches WHERE project_id=?) AS punches`,
    args: [fromId, intoId, fromId, intoId, fromId, intoId, fromId, fromId],
  }
}
export function projectMergePreview(counts: Record<string, number>, from: Record<string, unknown>, into: Record<string, unknown>): ProjectMergePreview {
  const empty = (v: unknown) => v === null || v === undefined || v === ''
  return {
    moved: Number(counts.moved), summed: Number(counts.summed), dropped: Number(counts.dropped), documents: Number(counts.documents), punches: Number(counts.punches),
    fields: fillable.filter(([c]) => empty(into[c]) && !empty(from[c])).map(([, label]) => label),
  }
}

// Statements that fold one project into another: plannings, documents and punches move over, empty master data is filled
// from the source, then the source is archived. Same resource and day on both projects: contractor counts add up; an
// employee cannot be on two projects a day (one_employee_per_day), so a duplicate row there is just dropped.
export function mergeProjectStatements(fromId: string, intoId: string, now: string): Stmt[] {
  const same = 'f.project_id=? AND f.resource_id=assignments.resource_id AND f.day=assignments.day'
  const fill = fillable.map(([c]) => `${c}=COALESCE(NULLIF(${c},''),NULLIF((SELECT ${c} FROM projects WHERE id=?),''),${c})`).join(',')
  const src = "(SELECT notes FROM projects WHERE id=?)"
  return [
    { sql: `UPDATE assignments SET count=count+(SELECT f.count FROM assignments f WHERE ${same}) WHERE project_id=? AND resource_id IN (SELECT id FROM resources WHERE kind='contractor') AND EXISTS (SELECT 1 FROM assignments f WHERE ${same})`, args: [fromId, intoId, fromId] },
    { sql: `DELETE FROM assignments WHERE project_id=? AND ${clash('assignments')}`, args: [fromId, intoId] },
    { sql: 'UPDATE assignments SET project_id=? WHERE project_id=?', args: [intoId, fromId] },
    { sql: 'UPDATE documents SET project_id=? WHERE project_id=?', args: [intoId, fromId] },
    { sql: 'UPDATE punches SET project_id=? WHERE project_id=?', args: [intoId, fromId] },
    {
      sql: `UPDATE projects SET ${fill},notes=CASE WHEN COALESCE(${src},'')='' OR COALESCE(notes,'')=${src} THEN notes WHEN COALESCE(notes,'')='' THEN ${src} ELSE notes||char(10)||'Aus „'||(SELECT name FROM projects WHERE id=?)||'“: '||${src} END WHERE id=?`,
      args: [...fillable.map(() => fromId), fromId, fromId, fromId, fromId, fromId, intoId],
    },
    { sql: 'UPDATE projects SET archived_at=? WHERE id=?', args: [now, fromId] },
  ]
}
