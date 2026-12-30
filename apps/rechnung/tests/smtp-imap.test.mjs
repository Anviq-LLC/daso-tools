import test from 'node:test';
import assert from 'node:assert/strict';
import { socketIO } from '../src/mail/io.mjs';
import { sendAndFile, readReplies } from '../src/mail/mailbox.mjs';
import { seal, open } from '../src/mail/secret.mjs';
import { mailboxName } from '../src/mail/imap.mjs';

const enc = new TextEncoder();
function pair() {
  const up = new TransformStream(), down = new TransformStream();
  return {
    client: socketIO({ readable: down.readable, writable: up.writable, close() {} }),
    server: socketIO({ readable: up.readable, writable: down.writable, close() {} }, 2000),
  };
}
const settings = { sender: 'aufmass@dasoluft.com', senderName: 'Daso Lüftungsbau GmbH', smtpHost: 's', smtpPort: 465, smtpSecurity: 'tls',
  imapHost: 'i', imapPort: 993, imapSecurity: 'tls', imapFolder: 'INBOX' };

async function smtpServer(io, log) {
  await io.write('220 ready\r\n');
  for (;;) {
    const line = await io.line().catch(() => null);
    if (line === null) return;
    log.push(line);
    if (line.startsWith('EHLO')) await io.write('250-host\r\n250 AUTH PLAIN LOGIN\r\n');
    else if (line.startsWith('AUTH PLAIN')) await io.write(Buffer.from(line.slice(11), 'base64').toString() === '\0u@x\0pw' ? '235 ok\r\n' : '535 no\r\n');
    else if (line.startsWith('MAIL') || line.startsWith('RCPT')) await io.write('250 ok\r\n');
    else if (line === 'DATA') {
      await io.write('354 go\r\n');
      const body = [];
      for (let l; (l = await io.line()) !== '.';) body.push(l);
      log.push('BODY:' + body.join('\n'));
      await io.write('250 queued\r\n');
    } else if (line === 'QUIT') { await io.write('221 bye\r\n'); return; }
  }
}

async function imapServer(io, state) {
  await io.write('* OK ready\r\n');
  for (;;) {
    const line = await io.line().catch(() => null);
    if (line === null) return;
    const [tag, cmd, ...rest] = line.split(' ');
    const args = rest.join(' ');
    state.commands.push(cmd + ' ' + args.slice(0, 40));
    if (cmd === 'LOGIN') await io.write(tag + ' OK logged in\r\n');
    else if (cmd === 'LIST' && args.startsWith('"" ""')) await io.write('* LIST (\\Noselect) "." ""\r\n' + tag + ' OK\r\n');
    else if (cmd === 'LIST') await io.write((state.folders.has(args.replace('"" ', '').replaceAll('"', '')) ? '* LIST () "." x\r\n' : '') + tag + ' OK\r\n');
    else if (cmd === 'CREATE') { state.folders.add(args.replaceAll('"', '')); await io.write(tag + ' OK\r\n'); }
    else if (cmd === 'EXAMINE' || cmd === 'SELECT') await io.write('* OK [UIDVALIDITY 99]\r\n' + tag + ' OK\r\n');
    else if (cmd === 'UID' && args.startsWith('SEARCH SINCE')) await io.write('* SEARCH 7\r\n' + tag + ' OK\r\n');
    else if (cmd === 'UID' && args.startsWith('SEARCH HEADER')) await io.write('* SEARCH\r\n' + tag + ' OK\r\n');
    else if (cmd === 'UID' && args.startsWith('FETCH')) {
      await io.write('* 1 FETCH (UID 7 BODY[]<0> {' + state.raw.length + '}\r\n');
      await io.write(state.raw);
      await io.write(')\r\n' + tag + ' OK\r\n');
    } else if (cmd === 'UID' && args.startsWith('COPY')) await io.write(tag + ' OK\r\n');
    else if (cmd === 'APPEND') {
      const size = Number(/\{(\d+)\}/.exec(args)[1]);
      await io.write('+ go\r\n');
      state.appended = new TextDecoder().decode(await io.bytes(size));
      await io.line();
      await io.write(tag + ' OK\r\n');
    } else if (cmd === 'LOGOUT') { await io.write('* BYE\r\n' + tag + ' OK\r\n'); return; }
    else await io.write(tag + ' BAD\r\n');
  }
}

test('sends through SMTP and files a copy in the project folder', async () => {
  const smtpLog = [], state = { commands: [], folders: new Set(), raw: new Uint8Array() };
  const open = ({ host }) => { const { client, server } = pair(); void (host === 's' ? smtpServer(server, smtpLog) : imapServer(server, state)); return client; };
  const result = await sendAndFile({ open, settings: { ...settings, smtpUser: 'u@x' }, password: 'pw', project: { id: 'p1', name: 'Hauptstraße 5' },
    mail: { key: 'k1', to: ['kunde@example.de'], cc: [], subject: 'Aufmaß für Köln', text: 'Hallo\n.\nPunkt', attachments: [{ name: 'a.pdf', type: 'application/pdf', content: btoa('PDF') }], submitted() {} } });
  assert.equal(result.messageId, '<av.k1@dasoluft.com>');
  assert.equal(result.filed, true);
  const body = smtpLog.find((l) => l.startsWith('BODY:'));
  assert.match(body, /Subject: =\?UTF-8\?B\?/);
  assert.match(body, /filename="a.pdf"/);
  assert.ok(smtpLog.includes('RCPT TO:<kunde@example.de>'));
  assert.match(state.appended, /Message-ID: <av.k1@dasoluft.com>/);
  assert.ok([...state.folders].some((f) => f.includes('Hauptstra&AN8-e 5')));
});

test('a refused SMTP login is reported in German', async () => {
  const open = () => { const { client, server } = pair(); void smtpServer(server, []); return client; };
  await assert.rejects(sendAndFile({ open, settings: { ...settings, smtpUser: 'u@x' }, password: 'wrong', project: null,
    mail: { key: 'k2', to: ['a@b.de'], subject: 's', text: 't', attachments: [], submitted() {} } }), /Anmeldung am SMTP-Server/);
});

test('reads a reply that points at a sent message and files it', async () => {
  const raw = enc.encode('From: Kunde <kunde@example.de>\r\nTo: aufmass@dasoluft.com\r\nSubject: Re: Aufmaß\r\nMessage-ID: <r1@example.de>\r\nIn-Reply-To: <av.k1@dasoluft.com>\r\nDate: Mon, 7 Dec 2026 10:00:00 +0000\r\nContent-Type: text/plain\r\n\r\nPasst so.\r\n');
  const state = { commands: [], folders: new Set(), raw };
  const open = () => { const { client, server } = pair(); void imapServer(server, state); return client; };
  const out = await readReplies({ open, settings, password: 'pw', batches: [{ id: 'b1', ref: 'AV-AAAAAAAAAAAA', project: { id: 'p1', name: 'Hauptstraße 5' }, messageIds: ['<av.k1@dasoluft.com>'], knownReplies: [] }] });
  assert.equal(out.messages.length, 1);
  assert.deepEqual([out.messages[0].packetId, out.messages[0].id, out.messages[0].text.trim()], ['b1', '<r1@example.de>', 'Passt so.']);
  assert.ok(state.commands.some((c) => c.startsWith('UID COPY') || c.startsWith('UID ')));
});

const withPdf = enc.encode('From: Kunde <kunde@example.de>\r\nTo: aufmass@dasoluft.com\r\nSubject: Re: Aufmaß\r\nMessage-ID: <r2@example.de>\r\nIn-Reply-To: <av.k1@dasoluft.com>\r\nDate: Mon, 7 Dec 2026 10:00:00 +0000\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary="B"\r\n\r\n--B\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nAnbei.\r\n--B\r\nContent-Type: application/pdf; name="korrektur.pdf"\r\nContent-Transfer-Encoding: base64\r\nContent-Disposition: attachment; filename="korrektur.pdf"\r\n\r\n' + btoa('%PDF-1.4 korrektur') + '\r\n--B--\r\n');
const sentBatch = (knownReplies) => [{ id: 'b1', ref: 'AV-AAAAAAAAAAAA', project: { id: 'p1', name: 'Hauptstraße 5' }, messageIds: ['<av.k1@dasoluft.com>'], knownReplies }];
const fetches = (state) => state.commands.filter((c) => c.startsWith('UID FETCH'));

test('a new reply is matched from the head of the mail, the attachment is loaded in full afterwards', async () => {
  const state = { commands: [], folders: new Set(), raw: withPdf };
  const open = () => { const { client, server } = pair(); void imapServer(server, state); return client; };
  const out = await readReplies({ open, settings, password: 'pw', batches: sentBatch([]) });
  assert.equal(out.messages.length, 1);
  assert.equal(out.messages[0].attachments.length, 1);
  assert.equal(out.messages[0].attachments[0].name, 'korrektur.pdf');
  assert.deepEqual(fetches(state).map((c) => /<0\.(\d+)>/.exec(c)?.[1]), ['65536', '16000000']);
});

test('a reply that is already stored is not downloaded again', async () => {
  const state = { commands: [], folders: new Set(), raw: withPdf };
  const open = () => { const { client, server } = pair(); void imapServer(server, state); return client; };
  const out = await readReplies({ open, settings, password: 'pw', batches: sentBatch(['<r2@example.de>']) });
  assert.equal(out.messages.length, 0);
  assert.equal(fetches(state).length, 1);
});

test('passwords round-trip encrypted with a generated key', async () => {
  const files = new Map();
  const env = { BUCKET: { get: async (k) => (files.has(k) ? { text: async () => files.get(k) } : null), put: async (k, v) => { files.set(k, v); } } };
  const sealed = await seal(env, 'geheim');
  assert.notEqual(sealed, 'geheim');
  assert.equal(files.size, 1);
  assert.equal(await open(env, sealed), 'geheim');
  assert.equal(await open({ ENCRYPTION_KEY: 'x'.repeat(32), BUCKET: env.BUCKET }, await seal({ ENCRYPTION_KEY: 'x'.repeat(32), BUCKET: env.BUCKET }, 'a')), 'a');
});

test('mailbox names use modified UTF-7', () => {
  assert.equal(mailboxName('Rücklauf'), '"R&APw-cklauf"');
});

import { readDocument } from '../src/mail/vision.mjs';

test('a custom provider is called with its own address and model', async () => {
  let seen;
  const fetcher = async (url, init) => { seen = { url, body: JSON.parse(init.body), auth: init.headers.Authorization }; return { ok: true, json: async () => ({ choices: [{ message: { content: '{"summary":"ok","proposals":[]}' } }] }) }; };
  const out = await readDocument({ provider: 'custom', key: 'k', model: 'm1', baseUrl: 'https://api.example.de/v1/', fetcher }, { attachment: { type: 'image/png', name: 'a.png', content: 'AAAA' }, positions: [] });
  assert.equal(out.summary, 'ok');
  assert.equal(seen.url, 'https://api.example.de/v1/chat/completions');
  assert.equal(seen.body.model, 'm1');
  assert.equal(seen.auth, 'Bearer k');
  await assert.rejects(readDocument({ provider: 'custom', key: 'k', model: 'm', baseUrl: 'http://x', fetcher }, { attachment: { type: 'image/png', name: 'a', content: 'A' }, positions: [] }), /HTTPS/);
});

test('files a confirmation for an invoice below the project folder', async () => {
  const raw = enc.encode('From: mailer@x\r\nMessage-ID: <dsn1@x>\r\nContent-Type: multipart/report; report-type=delivery-status; boundary=b\r\n\r\n--b\r\nContent-Type: message/delivery-status\r\n\r\nAction: delivered\r\n\r\n--b\r\nContent-Type: text/rfc822-headers\r\n\r\nMessage-ID: <av.b1-invoice-f-0@dasoluft.com>\r\n--b--\r\n');
  const state = { commands: [], folders: new Set(), raw };
  const open = () => { const { client, server } = pair(); void imapServer(server, state); return client; };
  const batch = { id: 'b1', ref: 'AV-AAAAAAAAAAAA', project: { id: 'p1', name: 'Hof' }, messageIds: [], knownReplies: [], receiptsOnly: true };
  const out = await readReplies({ open, settings, password: 'pw', batches: [batch] });
  assert.equal(out.messages[0].receipt, 'delivered');
  assert.equal(out.messages[0].about, 'Rechnung');
  assert.ok([...state.folders].some((f) => f.startsWith('INBOX.Hof.Best')));
  assert.ok(state.commands.some((c) => c.startsWith('UID COPY 7')));
});

