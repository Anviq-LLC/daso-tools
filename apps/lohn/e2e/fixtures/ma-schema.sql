CREATE TABLE app_access (
  email TEXT NOT NULL,
  app TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT '',
  granted_by TEXT NOT NULL DEFAULT '',
  granted_at TEXT NOT NULL,
  PRIMARY KEY (email, app)
);
