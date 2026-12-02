CREATE TABLE deleted_employees (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  deleted_at TEXT NOT NULL,
  deleted_by TEXT NOT NULL DEFAULT ''
);
