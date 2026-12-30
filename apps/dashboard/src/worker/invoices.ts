// Open customer invoices from the Rechnungstool, read-only, with the same dunning rules it uses.
import { buildOpenItems } from '../../../rechnung/src/calc/open-items.mjs';
import { dunningRules, stageLabels } from '../../../rechnung/src/calc/dunning.mjs';
import { reportBillings, type BatchRow } from '../calc/billing.ts';
import { HttpError, readOnly, type Env } from './auth.ts';

export async function openInvoices(env: Env, today: string) {
  if (!env.RECHNUNG_DB) throw new HttpError(503, 'Rechnungsdaten nicht verfügbar.');
  const db = readOnly(env.RECHNUNG_DB);
  const [rows, cfg, records] = await Promise.all([
    db.prepare("SELECT id, project_id, state, data FROM batches WHERE state IN ('billed','sent','received','corrected','approved') ORDER BY created_at").all<{ id: string; project_id: string; state: string; data: string }>(),
    db.prepare("SELECT data FROM configuration WHERE key = 'dunning'").first<{ data: string }>(),
    readOnly(env.AUFMASS).prepare("SELECT data FROM records WHERE kind = 'project'").all<{ data: string }>(),
  ]);
  const projects = new Map(records.results.map((r) => { const p = JSON.parse(r.data); return [p.id, { customer: p.customer || '', invoiceTo: '' }]; }));
  const packets = rows.results.map((r) => ({ ...JSON.parse(r.data), id: r.id, projectId: r.project_id, status: r.state }));
  const rules = dunningRules(cfg ? JSON.parse(cfg.data) : {});
  return { rules, today, labels: stageLabels, ...buildOpenItems(packets, projects, rules, today) };
}

// Without the Rechnungstool data the calendar stays uncoloured instead of showing everything as open.
export async function billingByReport(env: Env) {
  if (!env.RECHNUNG_DB) return null;
  const db = readOnly(env.RECHNUNG_DB);
  try {
    const [batches, links, marks] = await Promise.all([
      db.prepare('SELECT id, state, data FROM batches').all<BatchRow>(),
      db.prepare('SELECT report_id, batch_id FROM batch_reports').all<{ report_id: string; batch_id: string }>(),
      db.prepare('SELECT report_id, state FROM report_marks').all<{ report_id: string; state: string }>(),
    ]);
    return reportBillings(batches.results, links.results, marks.results);
  } catch (error) {
    console.error('billing states unavailable', error);
    return null;
  }
}
