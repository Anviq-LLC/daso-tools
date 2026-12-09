import test from 'node:test';
import assert from 'node:assert/strict';
import { deliver } from '../src/worker/index.mjs';
import { measurementSubject } from '../src/calc/model.mjs';

test('subject follows the agreed format', () => {
  assert.equal(measurementSubject({ fromWeek: '2026-W49', toWeek: '2026-W49', project: { name: '3635 Aachen Exyte' } }), 'Daso Lüftungsbau GmbH - Aufmaß 3635 Aachen Exyte KW 49');
  assert.equal(measurementSubject({ fromWeek: '2026-W48', toWeek: '2026-W49', project: { name: 'P' } }), 'Daso Lüftungsbau GmbH - Aufmaß P KW 48-49');
});

test('Resend gets sender name, reply-to and attachments', async () => {
  const old = globalThis.fetch;
  let call;
  globalThis.fetch = async (url, o) => { call = { url, headers: o.headers, body: JSON.parse(o.body) }; return Response.json({ id: 'msg_1' }); };
  try {
    const out = await deliver({ RESEND_API_KEY: 'k' }, { sender: 'aufmass@dasoluft.com', senderName: 'Daso Lüftungsbau GmbH' }, { key: 'k1', to: ['a@x.de'], cc: [], subject: 'S', text: 'T', attachments: [{ name: 'a.pdf', type: 'application/pdf', content: 'QQ==' }] });
    assert.equal(out.messageId, 'msg_1');
    assert.equal(call.url, 'https://api.resend.com/emails');
    assert.equal(call.headers['Idempotency-Key'], 'k1');
    assert.equal(call.body.from, 'Daso Lüftungsbau GmbH <aufmass@dasoluft.com>');
    assert.equal(call.body.reply_to, 'aufmass@dasoluft.com');
    assert.deepEqual(call.body.attachments, [{ filename: 'a.pdf', content: 'QQ==' }]);
    await assert.rejects(deliver({ RESEND_API_KEY: 'k' }, { sender: 'x@gmail.com' }, { key: 'k2', to: ['a@x.de'], subject: 'S', text: 'T', attachments: [] }), /dasoluft\.com/);
  } finally { globalThis.fetch = old; }
});
