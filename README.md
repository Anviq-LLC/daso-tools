# Daso tools

Monorepo for the DaSo Lüftungsbau internal tools. Each app under `apps/` keeps its own
dependencies, Cloudflare Worker and deploy settings.

| App | Worker | Purpose |
| --- | --- | --- |
| `apps/montageplanung` | daso-montageplanung | Crew planning, time clock, expense reports |
| `apps/aufmass` | daso-aufmasstool | Quantity surveys and daily reports |
| `apps/lohn` | daso-lohntool | Payroll preparation |
| `apps/dashboard` | daso-admin-dashboard, daso-data-api | Revenue and cost reporting |
| `apps/nachunternehmer` | daso-nachunternehmer | Subcontractor handling |
| `apps/mitarbeiter` | daso-mitarbeiter | Employee master data |
| `apps/portal` | daso-portal | One start page and login for all staff, links to the tools per role |
| `apps/datenqualitaet` | daso-datenqualitaet | Read-only list of data problems across the tools |

Run and deploy commands are in each app's README. Deployment runs through Cloudflare Workers Builds (see below). GitHub Actions in
`.github/workflows` only run the tests, per app and only when files under that app change.

## Cloudflare Workers Builds

For every Worker, including the Montageplanung, set the root directory to `apps/<app>` and
the build watch path to `apps/<app>/*`. Build and deploy commands stay as documented in the
app's README.

Dashboard, Lohntool and Nachunternehmer import the revenue calculation from `apps/aufmass/lib` (Nachunternehmer also from `apps/dashboard/src/calc`) instead of keeping copies. Add `apps/aufmass/lib/*` to their build watch paths, and `apps/dashboard/src/calc/*` to the Nachunternehmer's, so a change there rebuilds them.

Builds for preview branches are switched off in every Worker. The default `wrangler preview` needs a separate `previews` block with its own databases per app, so branch builds only fail. Pushes to `main` build and deploy as usual.
