# Portal

One Worker, one link and one login (Cloudflare Access email) for all staff. It looks the email up in the
Einteilung `users` table (`PLAN`, access_role planer / obermonteur / monteur) and the Mitarbeiter
`employees` table (`MA_DB`) and shows a personal start page with link tiles to the tools that role may open.
Read only, no migrations, no writes.

Roles (first match wins): Planer, Geschäftsführung (role text or `PORTAL_GF_EMAILS`), Büro (same rule as
Mitarbeiter/Lohn), Obermonteur, Monteur. Tiles per role are in `src/roles.js` (`ROLE_TOOLS`).
Tool links default to `https://daso-<name>.dasoluft.workers.dev`; override with `PORTAL_URLS` (JSON).

    pnpm install
    pnpm test
    pnpm dev      # local, acts as the DEV_EMAIL from package.json

No own login: the portal only verifies the Cloudflare Access token. For one login for portal and tools, the portal Worker must be a destination of the same Access app as the tools (same AUD, see wrangler.jsonc). Tiles are plain links.
