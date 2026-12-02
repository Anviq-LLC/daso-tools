# DaSo Datenqualität

One read-only page that lists data problems across the DaSo tools (Mitarbeiter, Nachunternehmer, Einteilung,
Aufmaß, Dashboard). Each finding has a severity, a text, the affected record names and a link to the tool where it
is fixed. The worker only runs `SELECT` statements; a test enforces that.

## Run

    pnpm install
    pnpm dev         # local worker with a dev identity (bindings need local D1 data or --remote)
    pnpm typecheck
    pnpm test
    pnpm build       # dry run, deploys nothing

## Checks

- Einteilung contractors without an active NU firm (name or alias, same matching as `apps/montageplanung/lib/nu-firms.ts`), and the reverse.
- Employees without email; duplicate names and emails in Mitarbeiter and Einteilung; same email with different names across both.
- Aufmaß projects without `planId`, two projects with the same `planId`, `planId` pointing nowhere, Einteilung projects without Aufmaß project.
- Duplicate names of firms, NU workers, contractors, projects; NU workers in two firms.
- Dashboard ingest warnings about unknown or unlinked firms.

A database that cannot be read becomes a finding itself; the checks that need it are skipped.

## Access

A Planer in the Einteilung (`users.access_role = 'planer'`) or an email in `DQ_ALLOWED_EMAILS`, verified through the
Cloudflare Access JWT (`CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD`).

## Setup and deploy

See the PR description for the Cloudflare steps. The `LINK_*` vars hold the base URLs of the other tools; without
them a finding only names the tool. Workers Builds: root directory `apps/datenqualitaet`, build watch path
`apps/datenqualitaet/*`, empty build command, deploy command `npx wrangler deploy`. No migrations, no writes.
