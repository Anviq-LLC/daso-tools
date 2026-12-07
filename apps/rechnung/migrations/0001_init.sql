CREATE TABLE configuration (key TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE batches (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, state TEXT NOT NULL, created_at TEXT NOT NULL, data TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0);
CREATE INDEX batches_by_project ON batches (project_id, created_at);
CREATE TABLE batch_reports (report_id TEXT PRIMARY KEY, batch_id TEXT NOT NULL REFERENCES batches(id) ON DELETE CASCADE);
CREATE TABLE report_marks (
  report_id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('sent', 'billed')),
  lines TEXT NOT NULL,
  actor TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX report_marks_by_project ON report_marks (project_id, state);
CREATE TRIGGER report_mark_requires_open_report BEFORE INSERT ON report_marks
WHEN EXISTS (SELECT 1 FROM batch_reports WHERE report_id = NEW.report_id)
BEGIN SELECT RAISE(ABORT, 'report_already_combined'); END;
CREATE TRIGGER batch_report_requires_unmarked_report BEFORE INSERT ON batch_reports
WHEN EXISTS (SELECT 1 FROM report_marks WHERE report_id = NEW.report_id)
BEGIN SELECT RAISE(ABORT, 'report_already_marked'); END;
