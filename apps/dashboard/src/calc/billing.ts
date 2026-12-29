// How far the Rechnungstool got with each Aufmaß, for the colours in the daily overview.
import { invoiceAccount } from '../../../rechnung/src/calc/invoice-account.mjs';
import { invoiceLines, sum } from '../../../rechnung/src/calc/model.mjs';

export const billingLabels = {
  written: 'Aufmaß geschrieben', sent: 'Aufmaß versendet', corrected: 'mit Korrekturen bezahlt', paid: 'vollständig bezahlt',
} as const;
export type Billing = keyof typeof billingLabels;
// A day shows its least advanced Aufmaß.
export const billingRank = Object.keys(billingLabels) as Billing[];

export type BatchRow = { id: string; state: string; data: string };

export function reportBillings(batches: BatchRow[], links: { report_id: string; batch_id: string }[], marks: { report_id: string }[]) {
  const packets = new Map(batches.map((b) => [b.id, { ...JSON.parse(b.data), id: b.id, status: b.state }]));
  const corrected = new Set<string>();
  for (const p of packets.values()) if (p.originalLines || p.invoice?.correction || p.invoice?.credits?.some((c: { voidedAt?: string }) => !c.voidedAt)) corrected.add(p.mergedInto ?? p.id);
  const state = (id: string): Billing => {
    const packet = packets.get(id);
    if (!packet || packet.status === 'draft' || packet.status === 'sending') return 'written';
    const lead = packets.get(packet.mergedInto) ?? packet;
    if (lead.status !== 'billed' || !lead.invoice) return 'sent';
    const { status } = invoiceAccount(lead.invoice, sum(invoiceLines(lead)));
    if (status !== 'Bezahlt' && status !== 'Guthaben') return 'sent';
    return corrected.has(lead.id) ? 'corrected' : 'paid';
  };
  // Aufmaße marked by hand carry no invoice, so they count as sent.
  return new Map<string, Billing>([...marks.map((m) => [m.report_id, 'sent'] as const), ...links.map((l) => [l.report_id, state(l.batch_id)] as const)]);
}
