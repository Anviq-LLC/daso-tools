# Rechnungstool

Bundles finished Aufmaße per project into one PDF, sends it to the customer, tracks the reply and corrections,
and records invoices, payments, retentions and the draft final invoice. Separate from the Aufmaß tool and from
the incoming invoices in the Nachunternehmer tool.

Projects, recipients and foremen are read from the Einteilung, reports and attachments from the Aufmaß tool
(SELECT and file reads only). Original PDFs are built in the browser with the Aufmaß export from `apps/aufmass/lib`.
Only dispatch, replies, invoices and payments are stored here (`DB`, `BUCKET`).

Access: Buchhaltung (Einteilung access role), Büro and Geschäftsführung (Mitarbeiter role) and the addresses in
`RECHNUNG_ALLOWED_EMAILS`.

## Run

    pnpm install
    pnpm test
    pnpm build
    pnpm exec wrangler d1 migrations apply DB --local
    pnpm dev

`pnpm dev` signs in as `daso@dasoluft.com`. The source databases are empty locally.

## Deploy

Workers Builds on `main` with root directory `apps/rechnung`. The build applies the migrations. Add
`rechnung.dasoluft.com` as a destination of the shared Access application, otherwise every request is refused.

## Mail

Sending and fetching replies need `integration/bridge.py` running on a host with HTTPS, and the secrets
`MAIL_BRIDGE_URL` and `MAIL_BRIDGE_TOKEN` on the Worker. The mailbox itself is configured under Einstellungen.
Until then a dispatch can be recorded by hand. Optional reading of returned documents uses `OCR_BRIDGE_URL`
and `OCR_BRIDGE_TOKEN`.
