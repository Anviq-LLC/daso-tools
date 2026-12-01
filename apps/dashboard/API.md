# Data API

Read-only access to the figures and raw data of the DaSo tools, for scripts and outside tools. It is served by
the `daso-data-api` Worker; its address is shown under the Worker in Cloudflare.
The machine-readable description is always current at `/openapi.json`.

Amounts are in euros, net. Wages, personnel costs, worker names and GPS positions are never returned.

## Access

Create a key in the dashboard (settings, API keys). It is shown once and only its hash is stored. Send it as a Bearer token:

    curl -H "Authorization: Bearer <key>" "https://<worker-address>/api/summary?month=2026-11"

Keys can be revoked in the same place. A missing or revoked key returns 401.

## Endpoints

All are `GET` unless noted. `month` is `YYYY-MM`.

| Path | Parameters | Returns |
| --- | --- | --- |
| `/api/summary` | `month` | Month overview: own and subcontractor revenue, pipeline, overhead, forecast |
| `/api/revenue` | `month` | Revenue per day |
| `/api/subs` | `month` | Subcontractors with revenue, cost and profit |
| `/api/sub-teams` | `month` | Subcontractor teams per day and project: revenue, cost, persons, hours, `estimated` |
| `/api/projects` | `month` | Projects with revenue and profit |
| `/api/catalog` | none | Projects (with the planning ids) and subcontractors |
| `/api/plan` | `table`, `from`, `to`, `limit`, `offset` | Raw planning data. `table` is one of projects, resources, customers, contacts, assignments, punches, day_entries, vacation_requests. `from` and `to` (`YYYY-MM-DD`) apply to assignments, punches and day_entries |
| `/api/aufmass` | `kind` (project or report), `month`, `limit`, `offset` | Raw Aufmass records. With `month`, only reports of that month |
| `/api/query` (`POST`) | body `{"sql": "SELECT ..."}` | A SELECT on the views `v_revenue_day`, `v_sub_day` and `v_project_day` |

`limit` defaults to 1000 (planning, maximum 5000) and 200 (Aufmass, maximum 1000).

## Notes

- Revenue is counted per service day. Drafts are reported as pipeline, not as revenue.
- Values that are not known stay `null`, they are never returned as 0.
- The calculation is the same code the dashboard, Lohntool and Nachunternehmer tool use, taken from `apps/aufmass/lib`.

## Deploy

    pnpm exec wrangler deploy -c wrangler.api.jsonc
