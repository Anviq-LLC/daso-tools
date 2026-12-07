# Portal

One Worker, one link and one login (Cloudflare Access email) for all staff. It looks the email up in the
Einteilung `users` table (`PLAN`, access_role planer / obermonteur / monteur) and the Mitarbeiter
`employees` table (`MA_DB`) and shows a personal start page with link tiles to the tools that role may open.
Read only, no migrations, no writes.

Roles (first match wins): Planer, Geschäftsführung (role text or `PORTAL_GF_EMAILS`), Büro (same rule as
Mitarbeiter/Lohn), Obermonteur, Monteur. Tiles per role are in `src/roles.js` (`ROLE_TOOLS`).
Tool links default to `https://daso-<name>.dasoluft.workers.dev`; override with `PORTAL_URLS` (JSON).

The start page is a portal plus a small dashboard per role: tiles for the tools and a few read-only key figures,
read server side (no iframes, the tools are other origins). Every card links to its tool; a failing or unbound
query leaves only that card empty ("Keine Daten verfügbar" on the Planer cards).

Planer has access to everything: tiles for all tools (Einteilung, Aufmaß, Nachunternehmer, Mitarbeiter, Lohn,
Rechnungen, Dashboard, Datenqualität) and a high level overview only (the deep analysis lives in the admin dashboard):
assignments today / this week per project and open vacation requests (`PLAN`, `MA_DB`), employees without email
(`MA_DB`), active subcontractor firms and teams (`NU_DB`), Aufmaß reports in draft and created today (`AUFMASS_DB`).
`NU_DB` and `AUFMASS_DB` are extra bindings, only ever used with SELECT. The Datenqualität tile (default
`https://daso-datenqualitaet.dasoluft.workers.dev`, overridable via `PORTAL_URLS` key `datenqualitaet`) is Planer only.

| Role | Tiles | Cards |
| --- | --- | --- |
| Monteur | Einteilung | eigene Einteilung, eigener Urlaub |
| Obermonteur | Einteilung, Aufmaß, Nachunternehmer | wie Monteur |
| Büro | Mitarbeiter, Einteilung, Aufmaß, Nachunternehmer, Lohn, Rechnungen | wie Monteur, Anwesenheit, offene Urlaubsanträge, Mitarbeiter ohne E-Mail |
| Geschäftsführung | Dashboard, Einteilung, Aufmaß, Nachunternehmer, Mitarbeiter, Lohn, Rechnungen | offene Urlaubsanträge, Mitarbeiter ohne E-Mail |
| Planer | alle acht inkl. Datenqualität | Einsätze je Projekt, Mitarbeiter, Nachunternehmer, Aufmaß |

    pnpm install
    pnpm test
    pnpm dev      # local, acts as the DEV_EMAIL from package.json

No own login: the portal only verifies the Cloudflare Access token. For one login for portal and tools, the portal Worker must be a destination of the same Access app as the tools (same AUD, see wrangler.jsonc). Tiles are plain links.
