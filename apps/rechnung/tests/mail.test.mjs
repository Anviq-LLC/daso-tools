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

test('model list is fetched from the provider address with the key', async () => {
  const {listModels}=await import('../src/mail/vision.mjs');
  const calls=[];
  const fetcher=async(url,options)=>{calls.push([url,options.headers]);return Response.json(url.includes('anthropic')?{data:[{id:'claude-b'},{id:'claude-a'}]}:{data:[{id:'anthropic/claude-sonnet'},{id:'openai/gpt-4o'},{id:'openai/gpt-4o'}]});};
  assert.deepEqual(await listModels({provider:'custom',key:'k',baseUrl:'https://router.requesty.ai/v1/',fetcher}),['anthropic/claude-sonnet','openai/gpt-4o']);
  assert.equal(calls[0][0],'https://router.requesty.ai/v1/models');
  assert.equal(calls[0][1].Authorization,'Bearer k');
  assert.deepEqual(await listModels({provider:'anthropic',key:'k',fetcher}),['claude-a','claude-b']);
  assert.equal(calls[1][1]['x-api-key'],'k');
  await assert.rejects(listModels({provider:'custom',key:'k',baseUrl:'http://x',fetcher}),/HTTPS/);
  await assert.rejects(listModels({provider:'openai',key:'',fetcher}),/Schlüssel/);
  await assert.rejects(listModels({provider:'openai',key:'k',fetcher:async()=>Response.json({error:{message:'bad key'}},{status:401})}),/bad key/);
});
