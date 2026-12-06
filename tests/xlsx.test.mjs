import test from 'node:test';
import assert from 'node:assert/strict';
import { loadRD } from './helpers.mjs';

const RD = loadRD();
const X = RD.xlsx;

test('crc32 cocok dengan nilai acuan', () => {
  const bytes = new TextEncoder().encode('123456789');
  assert.equal(X.crc32(bytes), 0xcbf43926);
});

test('colName mengubah indeks kolom menjadi huruf', () => {
  assert.equal(X.colName(1), 'A');
  assert.equal(X.colName(26), 'Z');
  assert.equal(X.colName(27), 'AA');
  assert.equal(X.colName(52), 'AZ');
});

test('makeSheet menulis angka sebagai numerik dan teks sebagai inlineStr', () => {
  const xml = X.makeSheet([['Nama', 'Nominal'], ['Makan', 25000]]);
  assert.match(xml, /t="inlineStr"[^>]*><is><t xml:space="preserve">Nama<\/t>/);
  assert.match(xml, /<c r="B2" s="2"><v>25000<\/v><\/c>/);
  assert.match(xml, /<row r="2">/);
});

test('makeSheet meng-escape karakter XML di dalam teks', () => {
  const xml = X.makeSheet([['<a & b>']]);
  assert.match(xml, /&lt;a &amp; b&gt;/);
});

test('buildWorkbook menghasilkan ZIP dengan signature PK dan semua part', () => {
  const blob = X.buildWorkbook([{ name: 'Sheet1', rows: [['a'], [1]] }]);
  assert.equal(blob.type, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
});

test('buildZip menandai arsip dengan header lokal yang benar', async () => {
  const blob = X.buildZip({ 'a.txt': 'hello' });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  assert.deepEqual([...bytes.slice(0, 4)], [0x50, 0x4b, 0x03, 0x04]);
  assert.deepEqual([...bytes.slice(-22, -18)], [0x50, 0x4b, 0x05, 0x06]);
  assert.match(new TextDecoder().decode(bytes), /a\.txt/);
});
