import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { PDFDocument, PDFName } from 'pdf-lib';
import { invoiceLines, invoiceSpan } from '../src/calc/model.mjs';
import { stampExpired } from '../src/calc/documents.mjs';
import { receiptOf } from '../src/mail/mailbox.mjs';

const line = quantity => ({ number: '1', unit: 'm', price: 100, description: 'Kanal', quantity, value: quantity * 100 });

test('merged Aufmaße add up on one invoice', () => {
  const lead = { fromWeek: '2026-W50', toWeek: '2026-W50', lines: [line(2)], includes: [{ fromWeek: '2026-W48', toWeek: '2026-W49', lines: [line(3)] }] };
  assert.deepEqual(invoiceLines(lead), [line(5)]);
  assert.deepEqual(invoiceSpan(lead), { fromWeek: '2026-W48', toWeek: '2026-W50' });
});

test('the expiry sentence goes into the signature fields, or onto every page of older files', async () => {
  const build = async field => {
    const doc = await PDFDocument.create();
    doc.addPage([842, 595]);
    const second = doc.addPage([842, 595]);
    if (field) second.node.set(PDFName.of('DasoSign'), doc.context.obj([36, 200]));
    return doc.save();
  };
  const written = async bytes => (await PDFDocument.load(bytes)).getPages().map(page => !!page.node.Contents());
  assert.deepEqual(await written((await stampExpired([await build(true)]))[0]), [false, true]);
  assert.deepEqual(await written((await stampExpired([await build(false)]))[0]), [true, true]);
});

test('read and delivery confirmations are told apart from replies', () => {
  const report = type => ({ headers: [{ key: 'content-type', value: 'multipart/report; report-type=' + type }] });
  assert.equal(receiptOf(report('disposition-notification'), '').kind, 'read');
  assert.equal(receiptOf(report('delivery-status'), 'Action: failed\r\n').kind, 'failed');
  assert.equal(receiptOf(report('delivery-status'), 'Action: delivered\r\n').kind, 'delivered');
  assert.equal(receiptOf({ headers: [{ key: 'content-type', value: 'text/plain' }] }, ''), null);
});

test('Prüfzeit überschritten, one invoice for two Aufmaße, and back again', async () => {
  const { default: worker } = await import('../src/worker/index.mjs');
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync('migrations/0001_init.sql', 'utf8'));
  db.exec('CREATE TABLE app_access (email TEXT, app TEXT, role TEXT)');
  db.prepare('INSERT INTO app_access VALUES (?,?,?)').run('buero@example.test', 'rechnung', '');
  const prepare = (sql, values = []) => ({ bind: (...v) => prepare(sql, v), first: async () => db.prepare(sql).get(...values) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...values) }), run: async () => ({ meta: { changes: db.prepare(sql).run(...values).changes } }) });
  const sheet = await PDFDocument.create();
  sheet.addPage([842, 595]).node.set(PDFName.of('DasoSign'), sheet.context.obj([36, 200]));
  const files = new Map([['pakete/a/0', await sheet.save()]]);
  const env = { DEV_IDENTITY: '1', DEV_EMAIL: 'buero@example.test', DB: { prepare }, AUFMASS: { prepare }, PLAN: { prepare }, MA_DB: { prepare }, BUCKET: {
    get: async key => (files.has(key) ? { arrayBuffer: async () => files.get(key) } : null),
    put: async (key, value) => { files.set(key, value); }, delete: async key => { files.delete(key); } } };
  const id = n => '00000000-0000-4000-8000-00000000000' + n;
  const add = (n, state, extra = {}) => db.prepare('INSERT INTO batches (id,project_id,state,created_at,data) VALUES (?,?,?,?,?)').run(id(n), 'p1', state, '2026-12-0' + n,
    JSON.stringify({ ref: 'AV-' + n, project: { id: 'p1', name: 'Halle' }, fromWeek: '2026-W50', toWeek: '2026-W50', lines: [line(n)], parts: [], ...extra }));
  add(1, 'sent', { parts: [{ key: 'pakete/a/0', size: 1 }], reviewDue: '2020-01-01' });
  add(2, 'approved');
  const act = async (n, action, extra = {}) => {
    const response = await worker.fetch(new Request('https://localhost/api/packets/' + id(n) + '/status',
      { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://localhost' }, body: JSON.stringify({ action, ...extra }) }), env, {});
    return { code: response.status, ...await response.json() };

  };
  const state = n => db.prepare('SELECT state FROM batches WHERE id=?').get(id(n)).state;

  assert.equal((await act(1, 'expired')).code, 409, 'no reminder with a further period yet');
  db.prepare("UPDATE batches SET data=json_set(data,'$.reviewReminder',json(?)) WHERE id=?").run('{"until":"2020-01-09"}', id(1));
  const expired = await act(1, 'expired');
  assert.deepEqual([expired.status, expired.expired], ['approved', true]);
  assert.ok(files.has('pakete/' + id(1) + '/fristablauf-0') && files.has('pakete/a/0'), 'the original stays');

  assert.equal((await act(1, 'merge', { ids: [id(2)] })).includes.length, 1);
  assert.equal((await act(2, 'billed', { note: 'R-1' })).code, 409, 'members are billed through the leading Aufmaß');
  assert.equal((await act(1, 'billed', { note: 'R-1' })).status, 'billed');
  assert.equal(state(2), 'billed');
  await act(1, 'unbill');
  assert.equal(state(2), 'approved');
  assert.equal((await act(1, 'unmerge')).includes, undefined);
  assert.equal((await act(1, 'undo-expired')).status, 'sent');
});
