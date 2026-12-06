import test from 'node:test';
import assert from 'node:assert/strict';
import { loadRD } from './helpers.mjs';

const RD = loadRD();
const M = RD.model;

const rule = {
  id: 'rec-1', title: 'Gaji', amount: 8000000, type: 'income',
  categoryId: 'cat-gaji', accountId: 'acc-bca', note: '', day: 25,
  active: true, lastRun: null
};

test('generateRecurring membuat transaksi sampai tanggal batas', () => {
  const out = M.generateRecurring([rule], '2026-03-26', { startMonth: '2026-01' });
  assert.deepEqual(out.created.map((t) => t.date), ['2026-01-25', '2026-02-25', '2026-03-25']);
  assert.equal(out.created[0].recurringId, 'rec-1');
  assert.equal(out.created[0].amount, 8000000);
});

test('generateRecurring memulai rule baru dari bulan berjalan, bukan mundur setahun', () => {
  const out = M.generateRecurring([rule], '2026-03-26');
  assert.deepEqual(out.created.map((t) => t.date), ['2026-03-25']);
});

test('generateRecurring melanjutkan setelah lastRun tanpa duplikat', () => {
  const out = M.generateRecurring([{ ...rule, lastRun: '2026-02-25' }], '2026-04-30');
  assert.deepEqual(out.created.map((t) => t.date), ['2026-03-25', '2026-04-25']);
  assert.equal(out.rules[0].lastRun, '2026-04-25');
});

test('generateRecurring tidak membuat apa pun jika belum jatuh tempo', () => {
  const out = M.generateRecurring([{ ...rule, day: 28 }], '2026-01-10');
  assert.equal(out.created.length, 0);
});

test('generateRecurring tidak membuat tanggal sebelum bulan berjalan untuk rule baru', () => {
  const out = M.generateRecurring([{ ...rule, day: 5 }], '2026-06-20');
  assert.deepEqual(out.created.map((t) => t.date), ['2026-06-05']);
});

test('generateRecurring melewati rule nonaktif atau nominal nol', () => {
  const out = M.generateRecurring([{ ...rule, active: false }, { ...rule, id: 'rec-2', amount: 0 }], '2026-05-01');
  assert.equal(out.created.length, 0);
});

test('dueDate di-clamp ke akhir bulan untuk tanggal 31', () => {
  assert.equal(M.dueDate({ day: 31 }, '2026-02'), '2026-02-28');
  assert.equal(M.dueDate({ day: 31 }, '2026-04'), '2026-04-30');
});

test('nextDueDate memberi tanggal jatuh tempo berikutnya', () => {
  const next = M.nextDueDate({ ...rule, lastRun: '2026-01-25' });
  assert.ok(next > '2026-01-25');
  assert.match(next, /-25$/);
});
