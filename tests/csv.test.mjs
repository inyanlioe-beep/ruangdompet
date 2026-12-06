import test from 'node:test';
import assert from 'node:assert/strict';
import { loadRD } from './helpers.mjs';

const RD = loadRD();
const C = RD.csv;

test('parseAmount menangani format Indonesia dan internasional', () => {
  assert.equal(C.parseAmount('1.234.567'), 1234567);
  assert.equal(C.parseAmount('1,234,567.89'), 1234567.89);
  assert.equal(C.parseAmount('1.234,56'), 1234.56);
  assert.equal(C.parseAmount('Rp 250.000'), 250000);
  assert.equal(C.parseAmount('(150.000)'), -150000);
  assert.equal(C.parseAmount('-75,500'), -75500);
  assert.equal(C.parseAmount(''), 0);
  assert.equal(C.parseAmount('abc'), 0);
});

test('parseDate mendukung beberapa format', () => {
  assert.equal(C.parseDate('2026-03-15'), '2026-03-15');
  assert.equal(C.parseDate('15/03/2026'), '2026-03-15');
  assert.equal(C.parseDate('15-03-2026'), '2026-03-15');
  assert.equal(C.parseDate('15.03.26'), '2026-03-15');
  assert.equal(C.parseDate('2026/03/15'), null);
  assert.equal(C.parseDate('31/02/2026'), null);
});

test('parseCSV menangani kutip dan newline dalam sel', () => {
  const rows = C.parseCSV('a,b\n"x,1","y\nz"\n');
  assert.deepEqual(rows, [['a', 'b'], ['x,1', 'y\nz']]);
});

test('detectDelimiter memilih titik koma untuk file Indonesia', () => {
  assert.equal(C.detectDelimiter('Tanggal;Keterangan;Nominal\n01/03/2026;Makan;25.000'), ';');
  assert.equal(C.detectDelimiter('Tanggal,Keterangan,Nominal\n01/03/2026,Makan,25000'), ',');
});

test('rowsToTransactions memetakan kolom debit/kredit', () => {
  const csv = 'Tanggal;Keterangan;Debit;Kredit\n01/03/2026;Makan siang;25.000;\n02/03/2026;Gaji;;8.000.000';
  const rows = C.parseCSV(csv);
  const headerIndex = C.detectHeader(rows);
  const mapping = C.mapColumns(rows[headerIndex]);
  const result = C.rowsToTransactions(rows, { ...mapping, headerIndex }, {});
  assert.equal(result.transactions.length, 2);
  assert.deepEqual(
    result.transactions.map((t) => [t.date, t.type, t.amount]),
    [['2026-03-01', 'expense', 25000], ['2026-03-02', 'income', 8000000]]
  );
});

test('rowsToTransactions memakai tanda pada kolom nominal', () => {
  const csv = 'Tanggal,Keterangan,Nominal\n2026-03-01,Belanja,-120000\n2026-03-02,Refund,50000';
  const rows = C.parseCSV(csv);
  const headerIndex = C.detectHeader(rows);
  const mapping = C.mapColumns(rows[headerIndex]);
  const result = C.rowsToTransactions(rows, { ...mapping, headerIndex }, { accountId: 'acc-bca' });
  assert.equal(result.transactions[0].type, 'expense');
  assert.equal(result.transactions[0].amount, 120000);
  assert.equal(result.transactions[0].accountId, 'acc-bca');
});

test('rowsToTransactions mencatat baris yang dilewati', () => {
  const csv = 'Tanggal,Keterangan,Nominal\nbukan tanggal,Salah,10000\n2026-03-02,Benar,20000';
  const rows = C.parseCSV(csv);
  const mapping = C.mapColumns(rows[0]);
  const result = C.rowsToTransactions(rows, { ...mapping, headerIndex: 0 }, {});
  assert.equal(result.transactions.length, 1);
  assert.equal(result.skipped.length, 1);
  assert.match(result.skipped[0].reason, /tanggal/);
});

test('dedupeAgainst membuang transaksi kembar', () => {
  const existing = [{ date: '2026-03-01', type: 'expense', amount: 25000, title: 'Makan Siang' }];
  const candidates = [
    { date: '2026-03-01', type: 'expense', amount: 25000, title: 'makan siang' },
    { date: '2026-03-02', type: 'expense', amount: 25000, title: 'Makan siang' }
  ];
  const out = C.dedupeAgainst(candidates, existing);
  assert.equal(out.duplicates, 1);
  assert.equal(out.unique.length, 1);
});

test('buildCSV meng-escape sel berisi pemisah', () => {
  assert.equal(C.buildCSV(['a', 'b'], [['x,y', 'z"q']]), 'a,b\r\n"x,y","z""q"');
});
