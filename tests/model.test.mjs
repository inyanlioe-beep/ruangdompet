import test from 'node:test';
import assert from 'node:assert/strict';
import { loadRD } from './helpers.mjs';

const RD = loadRD();
const M = RD.model;

const accounts = [
  { id: 'acc-tunai', name: 'Tunai', color: '#147d70', icon: '💵', type: 'cash', openingBalance: 500000 },
  { id: 'acc-bca', name: 'BCA', color: '#3b82f6', icon: '🏦', type: 'bank', openingBalance: 2000000 }
];
const categories = [
  { id: 'cat-gaji', name: 'Gaji', color: '#1f9d6f', icon: '💼', type: 'income', monthlyBudget: 0 },
  { id: 'cat-makan', name: 'Makan', color: '#e05c54', icon: '🍜', type: 'expense', monthlyBudget: 1000000 },
  { id: 'cat-transport', name: 'Transport', color: '#dd9f24', icon: '🚌', type: 'expense', monthlyBudget: 500000 }
];

test('net worth memisahkan aset, kewajiban kartu, dan tujuan', () => {
  const tx = [{ id: 'i', type: 'income', amount: 1000000, date: '2026-03-01', accountId: 'acc-tunai' }, { id: 'e', type: 'expense', amount: 200000, date: '2026-03-02', accountId: 'acc-bca' }];
  const result = M.netWorthSnapshot(accounts, tx, categories, [{ id: 'g', title: 'Dana', saved: 300000, target: 500000, active: true }]);
  assert.equal(result.assets, 3300000); assert.equal(result.liabilities, 0); assert.equal(result.goals, 300000); assert.equal(result.netWorth, 3300000);
});

test('calendar spending mengelompokkan nominal per hari', () => {
  const result = M.calendarSpending([{ id: 'a', type: 'expense', amount: 100, date: '2026-03-02', categoryId: 'cat-makan' }, { id: 'b', type: 'expense', amount: 50, date: '2026-03-02', categoryId: 'cat-transport' }], '2026-03');
  assert.equal(result.days[1].amount, 150); assert.equal(result.days[1].count, 2); assert.equal(result.activeDays, 1);
});

test('advanced budget limits menghitung mingguan, wallet, dan adaptive daily', () => {
  const result = M.advancedBudgetLimits([{ id: 'a', type: 'expense', amount: 700, date: '2026-03-02', accountId: 'acc-tunai' }, { id: 'b', type: 'expense', amount: 400, date: '2026-03-09', accountId: 'acc-bca' }], '2026-03', { weeklyLimit: 500, income: 3100, savingTarget: 0.1, adaptiveDaily: true });
  assert.equal(result.weekly[1], 700); assert.equal(result.wallet['acc-bca'], 400); assert.equal(result.overWeeks.length, 1); assert.ok(result.dailyLimit > 0);
});

test('cashflow forecast menghasilkan titik saldo ke depan', () => {
  const result = M.cashflowForecast([{ id: 'i', type: 'income', amount: 3000000, date: RD.todayISO(), accountId: 'acc-tunai' }], accounts, RD.todayISO(), 7, {});
  assert.equal(result.points.length, 7); assert.equal(result.points[6].date, RD.addDays(RD.todayISO(), 7));
});

test('automatic insights mendeteksi kenaikan kategori', () => {
  const insights = M.automaticInsights([{ id: 'a', type: 'expense', amount: 100, date: '2026-02-02', categoryId: 'cat-makan' }, { id: 'b', type: 'expense', amount: 150, date: '2026-03-02', categoryId: 'cat-makan' }], categories, '2026-03');
  assert.ok(insights.some((i) => i.type === 'increase'));
});

test('saldo dompet menghitung opening, income, expense, dan transfer', () => {
  const tx = [
    { id: 't1', type: 'income', amount: 8000000, date: '2026-03-01', accountId: 'acc-bca', categoryId: 'cat-gaji' },
    { id: 't2', type: 'expense', amount: 250000, date: '2026-03-02', accountId: 'acc-tunai', categoryId: 'cat-makan' },
    { id: 't3', type: 'transfer', amount: 1000000, date: '2026-03-03', accountId: 'acc-bca', toAccountId: 'acc-tunai' }
  ];
  assert.equal(M.accountBalance(accounts[0], tx), 500000 - 250000 + 1000000);
  assert.equal(M.accountBalance(accounts[1], tx), 2000000 + 8000000 - 1000000);
  assert.equal(M.totalBalance(accounts, tx), 500000 + 2000000 + 8000000 - 250000);
});

test('transfer tidak dihitung sebagai pemasukan atau pengeluaran', () => {
  const tx = [
    { id: 't1', type: 'income', amount: 1000000, date: '2026-03-01', accountId: 'acc-bca', categoryId: 'cat-gaji' },
    { id: 't3', type: 'transfer', amount: 400000, date: '2026-03-03', accountId: 'acc-bca', toAccountId: 'acc-tunai' }
  ];
  const stats = M.computeStats({ transactions: tx, categories, accounts, budgets: {}, monthKey: '2026-03' });
  assert.equal(stats.mIncome, 1000000);
  assert.equal(stats.mExpense, 0);
  assert.equal(stats.mNet, 1000000);
  assert.equal(stats.transferCount, 1);
});

test('computeStats memakai pemasukan sebagai basis jika budget kosong', () => {
  const noBudgetCats = categories.map((c) => ({ ...c, monthlyBudget: 0 }));
  const tx = [{ id: 't1', type: 'income', amount: 4000000, date: '2026-03-01' }, { id: 't2', type: 'expense', amount: 1000000, date: '2026-03-02' }];
  const stats = M.computeStats({ transactions: tx, categories: noBudgetCats, accounts, budgets: {}, monthKey: '2026-03' });
  assert.equal(stats.hasBudget, false);
  assert.equal(stats.basis, 4000000);
  assert.equal(stats.remaining, 3000000);
  assert.equal(stats.savingRate, 0.75);
});

test('budget bulanan menimpa monthlyBudget kategori', () => {
  const budgets = { '2026-03': { 'cat-makan': 3000000 } };
  const tx = [{ id: 't1', type: 'expense', amount: 1500000, date: '2026-03-05', categoryId: 'cat-makan' }];
  const stats = M.computeStats({ transactions: tx, categories, accounts, budgets, monthKey: '2026-03' });
  const row = stats.budgetRows.find((r) => r.category.id === 'cat-makan');
  assert.equal(row.base, 3000000);
  assert.equal(row.spent, 1500000);
  assert.equal(row.status, 'ok');
  assert.equal(row.pct, 50);
});

test('rollover menambah sisa bulan sebelumnya', () => {
  const budgets = { '2026-01': { 'cat-makan': 1000000 }, '2026-02': { 'cat-makan': 1000000 }, '2026-03': { 'cat-makan': 1000000 } };
  const tx = [
    { id: 't1', type: 'expense', amount: 400000, date: '2026-01-05', categoryId: 'cat-makan' },
    { id: 't2', type: 'expense', amount: 600000, date: '2026-02-05', categoryId: 'cat-makan' }
  ];
  const withRollover = M.computeStats({ transactions: tx, categories, accounts, budgets, monthKey: '2026-03', rollover: true });
  const row = withRollover.budgetRows.find((r) => r.category.id === 'cat-makan');
  assert.equal(row.rollover, 1000000); // 600rb + 400rb sisa
  assert.equal(row.effective, 2000000);

  const without = M.computeStats({ transactions: tx, categories, accounts, budgets, monthKey: '2026-03', rollover: false });
  assert.equal(without.budgetRows.find((r) => r.category.id === 'cat-makan').rollover, 0);
});

test('rollover hanya menghitung bulan yang punya budget khusus', () => {
  // Hanya Februari punya budget khusus: 800rb - 400rb = 400rb sisa.
  const budgets = { '2026-02': { 'cat-makan': 800000 }, '2026-03': { 'cat-makan': 1000000 } };
  const tx = [{ id: 't1', type: 'expense', amount: 400000, date: '2026-02-05', categoryId: 'cat-makan' }];
  const stats = M.computeStats({ transactions: tx, categories, accounts, budgets, monthKey: '2026-03', rollover: true });
  const row = stats.budgetRows.find((r) => r.category.id === 'cat-makan');
  assert.equal(row.rollover, 400000);
  assert.equal(row.effective, 1400000);
});

test('rollover tidak memakai nilai default kategori', () => {
  const budgets = { '2026-03': { 'cat-makan': 1000000 } };
  const stats = M.computeStats({ transactions: [], categories: [{ ...categories[1], monthlyBudget: 900000 }], accounts, budgets, monthKey: '2026-03', rollover: true });
  const row = stats.budgetRows[0];
  assert.equal(row.rollover, 0);
  assert.equal(row.effective, 1000000);
});

test('rollover negatif dianggap nol', () => {
  const budgets = { '2026-01': { 'cat-makan': 500000 }, '2026-02': { 'cat-makan': 500000 } };
  const tx = [{ id: 't1', type: 'expense', amount: 1800000, date: '2026-01-05', categoryId: 'cat-makan' }];
  const stats = M.computeStats({ transactions: tx, categories, accounts, budgets, monthKey: '2026-02', rollover: true });
  assert.equal(stats.budgetRows.find((r) => r.category.id === 'cat-makan').rollover, 0);
});

test('categoryDelta membandingkan bulan berjalan dengan sebelumnya', () => {
  const tx = [
    { id: 't1', type: 'expense', amount: 300000, date: '2026-02-05', categoryId: 'cat-makan' },
    { id: 't2', type: 'expense', amount: 450000, date: '2026-03-05', categoryId: 'cat-makan' }
  ];
  const delta = M.categoryDelta(tx, categories, '2026-03');
  const row = delta.find((d) => d.id === 'cat-makan');
  assert.equal(row.previous, 300000);
  assert.equal(row.current, 450000);
  assert.equal(row.diff, 150000);
  assert.equal(row.pct, 50);
});

test('sanitizeTransactions mempertahankan data transfer dan membuang tipe tidak dikenal', () => {
  const out = M.sanitizeTransactions([
    { id: 'a', type: 'transfer', amount: '250000', date: '2026-03-01', accountId: 'acc-bca', toAccountId: 'acc-tunai', categoryId: 'cat-makan' },
    { id: 'b', type: 'bogus', amount: 1000, date: '2026-03-01' },
    { id: 'c', type: 'expense', amount: 1000, date: '2026-02-31' }
  ]);
  assert.equal(out.length, 2);
  assert.equal(out[0].toAccountId, 'acc-tunai');
  assert.equal(out[0].categoryId, null);
  assert.equal(out[1].date, RD.todayISO());
});

test('sanitizeBudgets hanya menyimpan angka positif', () => {
  const out = M.sanitizeBudgets({ '2026-03': { 'cat-a': 1000, 'cat-b': 0, 'cat-c': 'abc' }, bad: 5, '2026-04': {} });
  assert.deepEqual(out, { '2026-03': { 'cat-a': 1000 } });
});

test('rangeSummary menjumlahkan rentang dan menghitung rata-rata bulanan', () => {
  const tx = [
    { id: 't1', type: 'income', amount: 1000000, date: '2026-01-10', accountId: 'acc-bca' },
    { id: 't2', type: 'expense', amount: 200000, date: '2026-02-10', accountId: 'acc-bca' },
    { id: 't3', type: 'expense', amount: 300000, date: '2026-03-10', accountId: 'acc-bca' }
  ];
  const summary = M.rangeSummary(tx, accounts, '2026-01-01', '2026-03-31');
  assert.equal(summary.income, 1000000);
  assert.equal(summary.expense, 500000);
  assert.equal(summary.months.length, 3);
  assert.equal(Math.round(summary.avgMonthlyExpense), 166667);
});

test('rangeSummary mengklip bulan parsial ke rentang laporan', () => {
  const tx = [
    { id: 't1', type: 'expense', amount: 100000, date: '2026-03-05', accountId: 'acc-bca' },
    { id: 't2', type: 'expense', amount: 900000, date: '2026-03-25', accountId: 'acc-bca' }
  ];
  const summary = M.rangeSummary(tx, accounts, '2026-03-01', '2026-03-10');
  assert.equal(summary.expense, 100000);
  assert.equal(summary.months[0].expense, 100000);
});

test('rangeSummary menghitung saldo dompet sampai akhir periode', () => {
  const tx = [
    { id: 't1', type: 'income', amount: 500000, date: '2026-01-10', accountId: 'acc-bca' },
    { id: 't2', type: 'income', amount: 700000, date: '2026-06-10', accountId: 'acc-bca' }
  ];
  const summary = M.rangeSummary(tx, accounts, '2026-01-01', '2026-03-31');
  const bca = summary.balances.find((a) => a.id === 'acc-bca');
  assert.equal(bca.balance, 2000000 + 500000);
});
