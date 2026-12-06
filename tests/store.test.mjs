import test from 'node:test';
import assert from 'node:assert/strict';
import { loadRD } from './helpers.mjs';

const RD = loadRD();
const S = RD.store;
const M = RD.model;

function freshState() {
  localStorage.clear();
  S.load();
  return S.state;
}

test('load memakai default saat penyimpanan kosong', () => {
  const state = freshState();
  assert.equal(state.transactions.length, 0);
  assert.ok(state.accounts.length >= 1);
  assert.ok(state.categories.length >= 1);
  assert.equal(state.settings.theme, 'light');
  assert.equal(state.settings.rollover, false);
});

test('upsertTransaction menyimpan, memperbarui, dan membaca ulang dari localStorage', () => {
  freshState();
  S.upsertTransaction({ id: 'tx-1', type: 'expense', title: 'Kopi', amount: 20000, date: '2026-03-01', accountId: 'acc-tunai' });
  S.upsertTransaction({ id: 'tx-1', type: 'expense', title: 'Kopi susu', amount: 25000, date: '2026-03-01', accountId: 'acc-tunai' });

  assert.equal(S.state.transactions.length, 1);
  assert.equal(S.state.transactions[0].title, 'Kopi susu');

  S.load();
  assert.equal(S.state.transactions.length, 1);
  assert.equal(S.state.transactions[0].amount, 25000);
});

test('removeTransaction + restoreTransaction mengembalikan posisi semula', () => {
  freshState();
  ['a', 'b', 'c'].forEach((id, i) => {
    S.upsertTransaction({ id, type: 'expense', title: id, amount: 1000 * (i + 1), date: '2026-03-01', accountId: 'acc-tunai' });
  });
  const snapshot = S.removeTransaction('b');
  assert.equal(snapshot.index, 1);
  assert.deepEqual(S.state.transactions.map((t) => t.id), ['a', 'c']);

  assert.equal(S.restoreTransaction(snapshot), true);
  assert.deepEqual(S.state.transactions.map((t) => t.id), ['a', 'b', 'c']);
  assert.equal(S.restoreTransaction(snapshot), false, 'tidak boleh menduplikasi');
});

test('removeCategory melepas kategori dari transaksi, budget, dan jadwal', () => {
  const state = freshState();
  S.addCategory({ id: 'cat-x', name: 'Uji', color: '#123456', icon: '🧪', type: 'expense', monthlyBudget: 100000 });
  S.upsertTransaction({ id: 'tx-1', type: 'expense', title: 'a', amount: 5000, date: '2026-03-01', categoryId: 'cat-x', accountId: 'acc-tunai' });
  S.setBudget('2026-03', 'cat-x', 250000);
  S.upsertRecurring({ id: 'rec-1', title: 'Bulanan', amount: 10000, type: 'expense', categoryId: 'cat-x', day: 5, active: true, lastRun: null });

  const result = S.removeCategory('cat-x');
  assert.equal(result.affected, 1);
  assert.equal(state.transactions[0].categoryId, null);
  assert.equal(state.budgets['2026-03'], undefined);
  assert.equal(state.recurring[0].categoryId, null);
  assert.equal(state.categories.some((c) => c.id === 'cat-x'), false);
});

test('removeAccount memblokir dompet yang masih dipakai dan dompet terakhir', () => {
  const state = freshState();
  S.upsertTransaction({ id: 'tx-1', type: 'expense', title: 'a', amount: 5000, date: '2026-03-01', accountId: 'acc-tunai' });
  const blocked = S.removeAccount('acc-tunai');
  assert.equal(blocked.blocked, true);
  assert.equal(blocked.used, 1);
  assert.equal(state.accounts.some((a) => a.id === 'acc-tunai'), true);

  S.addAccount({ id: 'acc-free', name: 'Kosong', color: '#111111', icon: '💳', type: 'bank', openingBalance: 0 });
  assert.equal(S.removeAccount('acc-free').blocked, undefined);
  assert.equal(state.accounts.some((a) => a.id === 'acc-free'), false);
});

test('setBudget menghapus entri nol dan membersihkan bulan kosong', () => {
  const state = freshState();
  S.setBudget('2026-05', 'cat-makan', 500000);
  assert.equal(state.budgets['2026-05']['cat-makan'], 500000);

  S.setBudget('2026-05', 'cat-makan', 0);
  assert.equal(state.budgets['2026-05'], undefined);
});

test('runRecurring membuat transaksi baru sekali saja', () => {
  const state = freshState();
  S.upsertRecurring({ id: 'rec-gaji', title: 'Gaji', amount: 5000000, type: 'income', categoryId: 'cat-gaji', accountId: 'acc-tunai', day: 1, active: true, lastRun: null });

  const first = S.runRecurring('2026-03-15');
  assert.equal(first.created.length, 1);
  assert.equal(state.transactions.length, 1);

  const second = S.runRecurring('2026-03-20');
  assert.equal(second.created.length, 0, 'tidak boleh membuat transaksi ganda');
  assert.equal(state.transactions.length, 1);
});

test('importSnapshot menormalkan data yang tidak valid', () => {
  freshState();
  const counts = S.importSnapshot({
    transactions: [{ id: 'x', type: 'aneh', amount: 'abc', date: 'salah' }],
    categories: [],
    accounts: 'bukan array',
    budgets: { '2026-03': { a: 1000 } }
  });
  assert.equal(counts.transactions, 0, 'tipe tidak dikenal dibuang');
  assert.ok(counts.categories >= 1, 'kategori kosong jatuh ke default');
  assert.ok(counts.accounts >= 1, 'akun tidak valid jatuh ke default');
  assert.throws(() => S.importSnapshot({ nope: true }), /invalid/);
});

test('exportSnapshot memuat semua bagian data', () => {
  freshState();
  const snap = S.exportSnapshot();
  ['transactions', 'categories', 'accounts', 'budgets', 'recurring', 'settings'].forEach((key) => {
    assert.ok(key in snap, `snapshot kurang: ${key}`);
  });
  assert.equal(snap.app, 'ruangdompet');
  assert.equal(snap.version, 2);
});

test('resetAll mengembalikan state ke default', () => {
  freshState();
  S.upsertTransaction({ id: 'tx-1', type: 'expense', title: 'a', amount: 5000, date: '2026-03-01', accountId: 'acc-tunai' });
  S.addCategory({ id: 'cat-y', name: 'Hapus', color: '#123456', icon: '🧪', type: 'expense', monthlyBudget: 0 });
  S.resetAll();

  assert.equal(S.state.transactions.length, 0);
  assert.equal(S.state.categories.some((c) => c.id === 'cat-y'), false);
  assert.equal(S.state.budgets['2026-03'], undefined);
  assert.equal(S.state.recurring.length, 0);
  assert.ok(S.state.accounts.length >= 1);
});

test('handler kapasitas dipanggil saat localStorage melempar error', () => {
  freshState();
  let called = 0;
  S.setCapacityHandler(() => { called += 1; });
  const original = localStorage.setItem;
  localStorage.setItem = () => { const e = new Error('QuotaExceededError'); e.name = 'QuotaExceededError'; throw e; };
  try {
    const ok = S.persist.tx();
    assert.equal(ok, false);
    assert.equal(called, 1);
  } finally {
    localStorage.setItem = original;
    S.setCapacityHandler(() => {});
  }
});

test('data yang tersimpan tetap terbaca sebagai angka setelah reload', () => {
  freshState();
  S.upsertTransaction({ id: 'tx-1', type: 'expense', title: 'a', amount: '12500', date: '2026-03-01', accountId: 'acc-tunai' });
  S.load();
  assert.equal(S.state.transactions[0].amount, 12500);
  const stats = M.computeStats({
    transactions: S.state.transactions, categories: S.state.categories,
    accounts: S.state.accounts, budgets: {}, monthKey: '2026-03'
  });
  assert.equal(stats.mExpense, 12500);
});
