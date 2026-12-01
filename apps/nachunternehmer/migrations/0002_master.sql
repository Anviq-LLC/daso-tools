CREATE TABLE nu_firms(id TEXT PRIMARY KEY, name TEXT NOT NULL, aliases TEXT NOT NULL DEFAULT '[]', archived INTEGER NOT NULL DEFAULT 0);
CREATE TABLE nu_teams(id TEXT PRIMARY KEY, company_id TEXT NOT NULL, name TEXT NOT NULL);
CREATE TABLE nu_workers(id TEXT PRIMARY KEY, company_id TEXT NOT NULL, team_id TEXT, name TEXT NOT NULL, role TEXT NOT NULL DEFAULT '', archived INTEGER NOT NULL DEFAULT 0);
CREATE TABLE nu_agreements(id TEXT PRIMARY KEY, company_id TEXT NOT NULL, project_id TEXT, project TEXT, all_projects INTEGER NOT NULL DEFAULT 0, fitter_rate_cents INTEGER, foreman_rate_cents INTEGER);
CREATE TABLE nu_settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);

INSERT OR IGNORE INTO nu_firms SELECT json_extract(c.value,'$.id'), COALESCE(json_extract(c.value,'$.name'),''), COALESCE(json_extract(c.value,'$.aliases'),'[]'), COALESCE(json_extract(c.value,'$.archived') OR json_extract(c.value,'$.inactive'),0)
  FROM state s, json_each(s.data,'$.companies') c WHERE s.id = 'main' AND json_extract(c.value,'$.id') IS NOT NULL;
INSERT OR IGNORE INTO nu_teams SELECT json_extract(t.value,'$.id'), json_extract(t.value,'$.companyId'), COALESCE(json_extract(t.value,'$.name'),'')
  FROM state s, json_each(s.data,'$.teams') t WHERE s.id = 'main' AND json_extract(t.value,'$.id') IS NOT NULL AND json_extract(t.value,'$.companyId') IS NOT NULL;
INSERT OR IGNORE INTO nu_workers SELECT json_extract(w.value,'$.id'), json_extract(w.value,'$.companyId'), json_extract(w.value,'$.teamId'), COALESCE(json_extract(w.value,'$.name'),''), COALESCE(json_extract(w.value,'$.role'),''), COALESCE(json_extract(w.value,'$.archived') OR json_extract(w.value,'$.inactive'),0)
  FROM state s, json_each(s.data,'$.workers') w WHERE s.id = 'main' AND json_extract(w.value,'$.id') IS NOT NULL AND json_extract(w.value,'$.companyId') IS NOT NULL;
INSERT OR IGNORE INTO nu_agreements SELECT json_extract(a.value,'$.id'), json_extract(a.value,'$.companyId'), json_extract(a.value,'$.projectId'), json_extract(a.value,'$.project'), COALESCE(json_extract(a.value,'$.allProjects'),0), json_extract(a.value,'$.fitterRateCents'), json_extract(a.value,'$.foremanRateCents')
  FROM state s, json_each(s.data,'$.projectAgreements') a WHERE s.id = 'main' AND json_extract(a.value,'$.id') IS NOT NULL AND json_extract(a.value,'$.companyId') IS NOT NULL;
INSERT OR IGNORE INTO nu_settings SELECT 'nuMaster', CASE WHEN json_extract(data,'$.settings.nuMaster') THEN '1' ELSE '0' END FROM state WHERE id = 'main';
