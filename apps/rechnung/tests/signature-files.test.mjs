import test from 'node:test';
import assert from 'node:assert/strict';
import { isSignatureFile } from '../src/mail/mailbox.mjs';

test('signature images are not shown as customer returns', () => {
  for (const name of ['lp_logo_2026.jpg', 'facebook_32x32.png', 'xing_32x32.png', 'tuev_hessen_iso_siegel_small.png', 'lp_email_banner_karriere.jpg', 'image001.jpg'])
    assert.equal(isSignatureFile({ name, type: name.endsWith('png') ? 'image/png' : 'image/jpeg', size: 400000 }), true, name);
  assert.equal(isSignatureFile({ name: 'x.png', type: 'image/png', size: 282 }), true);
  assert.equal(isSignatureFile({ name: 'x.jpg', type: 'image/jpeg', size: 60000, inline: true }), true);
});

test('photos, scans and PDFs stay visible', () => {
  assert.equal(isSignatureFile({ name: 'IMG_2041.jpeg', type: 'image/jpeg', size: 2400000, inline: true }), false);
  assert.equal(isSignatureFile({ name: 'Silicon Dichtung.jpg', type: 'image/jpeg', size: 300000 }), false);
  assert.equal(isSignatureFile({ name: 'Aufmaß geprüft.pdf', type: 'application/pdf', size: 5000 }), false);
  assert.equal(isSignatureFile({ name: 'logo.pdf', type: 'application/pdf', size: 90000 }), false);
});
