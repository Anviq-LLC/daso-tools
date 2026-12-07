# Daso tools

Internal tools for DaSo Lüftungsbau, a ventilation installer: crew planning, quantity surveys on site,
subcontractor billing, payroll preparation and management reporting. It is one monorepo with one
Cloudflare Worker per app. Everything runs on Cloudflare (Workers, D1, a little R2), and staff sign in
through Cloudflare Access with a one-time PIN sent to their company email.

The tools used to be separate islands that each kept their own copy of people, firms and teams, which led to
duplicates and mismatched names. Every kind of master data now has exactly one owner and the other tools read it
from there. This page describes that setup and how to work on it.

## Apps

| App | Worker | What it does |
| --- | --- | --- |
| `apps/portal` | daso-portal | One start page and one link for all staff. Shows tiles for the tools a person's role may open |
| `apps/mitarbeiter` | daso-mitarbeiter | **Master for employees**: name, role, login email, archive, delete. Time recording for office staff |
| `apps/nachunternehmer` | daso-nachunternehmer | **Master for subcontractors**: firms, teams, workers, rates. Obermonteure may add teams and workers |
| `apps/montageplanung` | daso-montageplanung | Crew planning (Einteilung), time clock, vacation. **Master for projects** |
| `apps/aufmass` | daso-aufmasstool | Quantity surveys and daily reports per project, revenue per crew |
| `apps/lohn` | daso-lohntool | Payroll preparation |
| `apps/rechnung` | daso-rechnungstool | Sends bundled Aufmaße to customers, tracks replies, invoices and payments |
| `apps/dashboard` | daso-admin-dashboard, daso-data-api | Revenue and cost reporting for management |
| `apps/datenqualitaet` | daso-datenqualitaet | Read-only list of data problems across all tools, with a hint how to fix each |

`design/` holds the shared design tokens that `design/sync.mjs` copies into the apps.

## Who owns which data

```mermaid
flowchart LR
  MA[Mitarbeiter<br/>employees] -->|same ids| PL[Montageplanung<br/>projects, assignments]
  NU[Nachunternehmer<br/>firms, teams, workers, rates] -->|names and aliases| PL
  PL -->|planId| AU[Aufmaß<br/>reports]
  NU -->|teams, rates| AU
  MA --> LO[Lohn]
  PL --> LO
  PL --> RE[Rechnungstool]
  AU --> RE
  AU --> DA[Dashboard]
  NU --> DA
  PL --> DA
  DQ[Datenqualität] -. reads .-> MA & NU & PL & AU & DA
  PO[Portal] -. reads .-> MA & PL
```

- **Employees** are created and edited only in Mitarbeiter. A new employee needs a `@dasoluft.com` email.
  Montageplanung mirrors them under the same id, Aufmaß and Lohn read them from there. Subcontractor
  workers are not employees and never get an email.
- **Subcontractor firms, teams and workers** live only in the Nachunternehmer tool. A team is named
  `Team N` plus a short firm tag, for example `Team 1 K`. The tag is the shortest unique prefix of the firm
  name. Cost rates come from there too, nothing is hard-coded in Aufmaß.
- **Projects** are created in Montageplanung. Aufmaß only reads them (`planId`) and syncs master data,
  crews and teams from them. Contractors in Montageplanung are matched to Nachunternehmer firms by name or alias.
- Aufmaß never accepts free-text teams or workers. Reports keep their own snapshot of the crew, so
  renaming or removing a team never changes a saved report.

### What an admin can do without touching code or SQL

| Task | Where |
| --- | --- |
| Archive, restore, delete (only after archiving, only if unreferenced) | Mitarbeiter, Montageplanung (firms, projects), Nachunternehmer (firms, workers, teams), Aufmaß (projects) |
| Rename a firm and keep old reports matching | Nachunternehmer adds the old name as an alias automatically; the Dashboard resolves firms through those aliases at read time |
| Merge duplicate firms | Nachunternehmer (preview, then confirm) |
| Merge duplicate projects | Montageplanung and Aufmaß (preview, then confirm by typing the project number) |
| Link an Aufmaß project to a planning project, or unlink it | Aufmaß, Planer only |
| See everything that is inconsistent | Datenqualität |

Deleting always asks you to archive first and refuses, with the reason, while anything still points at the record.

## Access and roles

Every Worker verifies the Cloudflare Access JWT itself and does not trust a header it has not checked. What
a person may do comes from two places: the access role in the Einteilung `users` table (`planer`, `obermonteur`,
`monteur`, `buchhaltung`) and the job text in Mitarbeiter (office, management). The Portal only shows or hides
links; each tool still enforces its own rules.

Access roles are edited in one place, the Mitarbeiter tool, and only by a Planer or an address in
`MA_ALLOWED_EMAILS`. The last Planer cannot be removed, nobody can demote themselves, and every change is
written to an audit log.

Sign-in is meant to happen once. The tool Workers (everything except the Dashboard) are destinations of one
Access application, so a PIN entered for one tool is accepted by the others. The Portal is simply the link
people bookmark.

## Working on it

Requirements: Node 22.13 or newer, pnpm. Each app has its own `package.json` and lockfile, so install inside the app.

```sh
cd apps/<app>
pnpm install
pnpm dev        # local Worker; the app README says how to fake the login
pnpm typecheck
pnpm test
pnpm build      # for the Workers apps a wrangler dry run
```

Tests use Miniflare or a fake D1, so they never touch real data. Do not point scripts at the production
databases; change master data through the apps instead.

### CI and deployment

- GitHub Actions in `.github/workflows` run typecheck, tests and build per app, only when files under that app change.
- Deployment is Cloudflare Workers Builds connected to this repository: a push to `main` builds and deploys the
  affected Workers. Branch preview builds are off, because the default preview needs its own databases per app.
- D1 migrations are additive and applied by the build on `main` (see each app's `scripts/migrate.mjs`).
  Never edit an applied migration, add a new file.
- For every Worker set the root directory to `apps/<app>` and the build watch path to `apps/<app>/*`.
  Dashboard, Lohn, Nachunternehmer and Rechnung import code from `apps/aufmass/lib` (Nachunternehmer also from
  `apps/dashboard/src/calc`, Rechnung also from `apps/aufmass/public` and `apps/lohn/src/worker/auth.ts` and `apps/portal/src/roles.js`), so add
  those paths to their watch paths.

### Adding a new app

Copy the layout of a small app such as `apps/portal` (`src/worker.js`, `dist/`, `wrangler.jsonc`, tests, CI
workflow). In Cloudflare create the Worker with Workers Builds, add it as a destination of the shared Access
application and fill `CF_ACCESS_AUD`. The app README lists the exact bindings it needs.

## Setup notes and known limits

- **One-time login** depends on Cloudflare Access, not on code. Every tool Worker, including the Portal and
  Datenqualität, has to be a destination of the same Access application (same identity provider, same
  policy). The Dashboard has its own Access application; align it if planners should not sign in twice.
- **Mitarbeiter to Einteilung** is a pull: the planning tool copies employee changes every two minutes while
  Mitarbeiter is switched to "führend". It never deletes or archives a person that is missing, never copies
  office staff, and never archives a planner's own resource. Office staff therefore have a login but no
  planning resource, so `users.resource_id` stays empty for them.
- **Merging** moves records but does not clean up after you: two subcontractor agreements for the same
  project stay two agreements, and merged Aufmaß projects keep duplicate position numbers. Check the
  preview and the result.
- **Email changes** on an employee are not copied to the planning `users` row yet.
- The deploy pipeline builds only the apps whose files changed. A change to shared code in `apps/aufmass/lib`
  rebuilds Dashboard, Lohn and Nachunternehmer through their watch paths.

## Conventions

- UI text is German, code and commit messages are English.
- One owner per kind of data. If a tool needs people, firms or projects, it reads them, it does not keep a copy.
- Changes to shared records (merge, link, delete, role change) go through an action with a preview or a
  confirmation, and where the app has an audit log they are written to it. No ad hoc SQL.
- A change is done when its tests, typecheck and build are green and the app README still matches.
