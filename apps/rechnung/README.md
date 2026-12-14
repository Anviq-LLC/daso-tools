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

Customer mails go out through Resend. Set the secret `RESEND_API_KEY` on the Worker
(`pnpm wrangler secret put RESEND_API_KEY`); the sender must be an address of the verified domain dasoluft.com
and is set under Einstellungen together with the sender name. Customer replies reach that mailbox.
With an IMAP server set, the mailbox is read every 15 minutes. Reading returned documents uses the AI access
stored under Einstellungen. It is shared with the Admin Dashboard through the `DocumentAi` service binding.
The bridge in `integration/bridge.py` (`MAIL_BRIDGE_URL`, `OCR_BRIDGE_URL` and their tokens) is only a fallback.

## Review period

Each send takes a review period in working days (weekends and Rheinland-Pfalz holidays do not count). The last value is
suggested next time. The send text names the deadline date. A sent Aufmaß with no reply after the deadline appears under
Offene Posten and gets one reminder with a further period. Texts, periods and the switch for sending the reminder
automatically are under Einstellungen.
