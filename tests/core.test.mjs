import test from 'node:test';
import assert from 'node:assert/strict';
import { loadRD } from './helpers.mjs';

const RD = loadRD();

test('tanggal ISO divalidasi ketat', () => {
  assert.equal(RD.isValidISODate('2026-02-28'), true);
  assert.equal(RD.isValidISODate('2026-02-30'), false);
  assert.equal(RD.isValidISODate('2026-2-3'), false);
  assert.equal(RD.isValidISODate(''), false);
});

test('shiftMonth melewati batas tahun', () => {
  assert.equal(RD.shiftMonth('2026-01', -1), '2025-12');
  assert.equal(RD.shiftMonth('2026-12', 1), '2027-01');
});

test('daysInMonth menangani tahun kabisat', () => {
  assert.equal(RD.daysInMonth('2024-02'), 29);
  assert.equal(RD.daysInMonth('2026-02'), 28);
});

test('shortMoney memakai skala Indonesia', () => {
  assert.equal(RD.shortMoney(1500000), 'Rp1,5jt');
  assert.equal(RD.shortMoney(2000), 'Rp2rb');
  assert.equal(RD.shortMoney(-3000000000), '−Rp3,0M');
});

test('monthKeysBetween menghasilkan rentang inklusif', () => {
  assert.deepEqual(RD.monthKeysBetween('2025-11-15', '2026-02-02'), ['2025-11', '2025-12', '2026-01', '2026-02']);
});

test('escapeHtml menetralkan markup', () => {
  assert.equal(RD.escapeHtml(`<b>"a"&'`), '&lt;b&gt;&quot;a&quot;&amp;&#39;');
});
