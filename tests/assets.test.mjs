import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { repoRoot } from './helpers.mjs';

const html = fs.readFileSync(path.join(repoRoot, 'index.html'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(repoRoot, 'manifest.json'), 'utf8'));
const sw = fs.readFileSync(path.join(repoRoot, 'sw.js'), 'utf8');

function scriptSrcs() {
  return [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
}

test('setiap modul yang diindex ada di disk', () => {
  const srcs = scriptSrcs();
  assert.ok(srcs.length >= 6, 'harus memuat semua modul');
  srcs.forEach((src) => {
    assert.ok(fs.existsSync(path.join(repoRoot, src)), `hilang: ${src}`);
  });
});

test('urutan muat modul memenuhi dependensi', () => {
  const srcs = scriptSrcs();
  const at = (name) => srcs.findIndex((s) => s.endsWith(name));
  assert.ok(at('core.js') < at('model.js'));
  assert.ok(at('core.js') < at('csv.js'));
  assert.ok(at('core.js') < at('xlsx.js'));
  assert.ok(at('model.js') < at('store.js'));
  assert.ok(at('store.js') < at('app.js'));
});

test('semua modul dan aset ikon di-precache oleh service worker', () => {
  scriptSrcs().forEach((src) => {
    assert.match(sw, new RegExp(src.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), `tidak di-precache: ${src}`);
  });
  manifest.icons.forEach((icon) => {
    assert.match(sw, new RegExp(icon.src.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), `ikon tidak di-precache: ${icon.src}`);
    assert.ok(fs.existsSync(path.join(repoRoot, icon.src)), `file ikon hilang: ${icon.src}`);
  });
});

test('manifest PWA punya field wajib', () => {
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.lang, 'id');
  assert.ok(manifest.start_url);
  assert.ok(manifest.icons.some((i) => i.sizes === '192x192'));
  assert.ok(manifest.icons.some((i) => i.sizes === '512x512'));
  assert.ok(manifest.icons.some((i) => i.purpose === 'maskable'), 'butuh ikon maskable');
});

test('ikon yang dideklarasikan benar-benar PNG valid', () => {
  manifest.icons.forEach((icon) => {
    const bytes = fs.readFileSync(path.join(repoRoot, icon.src));
    assert.deepEqual([...bytes.slice(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], `${icon.src} bukan PNG`);
    // IHDR width/height ada di byte 16..24
    const size = Number(icon.sizes.split('x')[0]);
    assert.equal(bytes.readUInt32BE(16), size);
    assert.equal(bytes.readUInt32BE(20), size);
  });
});

test('index.html memakai manifest, ikon, dan meta viewport responsif', () => {
  assert.match(html, /<link rel="manifest" href="manifest\.json">/);
  assert.match(html, /viewport-fit=cover/);
  assert.match(html, /apple-touch-icon/);
});
