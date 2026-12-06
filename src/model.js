/* ============================================================
   RuangDompet — model: sanitasi, kalkulasi, budget, insight, recurring
   Melengkapi globalThis.RD dari core.js
   ============================================================ */
(function (root) {
  'use strict';

  const RD = root.RD;
  if (!RD) throw new Error('core.js harus dimuat sebelum model.js');

  const {
    TRANSFER, DEFAULT_ACCOUNTS, DEFAULT_CATEGORIES,
    num, isValidISODate, todayISO, monthKeyFromDate,
    daysInMonth, shiftMonth, addDays, monthKeysBetween, pad2
  } = RD;

  /* ---------------- sanitizers ---------------- */
  function sanitizeTransactions(list) {
    if (!Array.isArray(list)) return [];
    const validTypes = new Set(['income', 'expense', TRANSFER]);
    return list
      .filter((t) => t && t.id && validTypes.has(t.type))
      .map((t) => {
        const rec = {
          id: String(t.id),
          type: t.type,
          title: String(t.title || ''),
          amount: num(t.amount),
          date: isValidISODate(String(t.date || '').slice(0, 10)) ? String(t.date).slice(0, 10) : todayISO(),
          categoryId: t.categoryId || null,
          accountId: t.accountId || null,
          note: String(t.note || ''),
          tags: Array.isArray(t.tags) ? t.tags.map((tag) => String(tag).trim().toLowerCase()).filter(Boolean).slice(0, 20) : []
        };
        if (t.type === TRANSFER) {
          rec.categoryId = null;
          rec.toAccountId = t.toAccountId || null;
        }
        if (t.recurringId) rec.recurringId = String(t.recurringId);
        if (t.attachment && typeof t.attachment === 'object') rec.attachment = { id: String(t.attachment.id || ''), name: String(t.attachment.name || ''), type: String(t.attachment.type || ''), size: num(t.attachment.size) };
        if (t.reconciliation) rec.reconciliation = true;
        if (t.splitFrom) rec.splitFrom = String(t.splitFrom);
        return rec;
      });
  }

  function sanitizeCategories(list) {
    if (!Array.isArray(list) || !list.length) return DEFAULT_CATEGORIES.map((c) => ({ ...c }));
    return list.filter((c) => c && c.id && c.name).map((c) => ({
      id: String(c.id),
      name: String(c.name),
      color: /^#[0-9a-fA-F]{6}$/.test(c.color || '') ? c.color : '#147d70',
      icon: String(c.icon || '🏷️').slice(0, 2),
      type: c.type === 'income' ? 'income' : 'expense',
      monthlyBudget: Math.max(0, num(c.monthlyBudget))
    }));
  }

  function sanitizeAccounts(list) {
    if (!Array.isArray(list) || !list.length) return DEFAULT_ACCOUNTS.map((a) => ({ ...a }));
    return list.filter((a) => a && a.id && a.name).map((a) => ({
      id: String(a.id),
      name: String(a.name),
      color: /^#[0-9a-fA-F]{6}$/.test(a.color || '') ? a.color : '#147d70',
      icon: String(a.icon || '💳').slice(0, 2),
      type: ['cash', 'bank', 'ewallet', 'credit'].includes(a.type) ? a.type : 'cash',
      openingBalance: num(a.openingBalance)
    }));
  }

  function sanitizeBudgets(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const out = {};
    Object.keys(raw).forEach((monthKey) => {
      const map = raw[monthKey];
      if (!map || typeof map !== 'object' || Array.isArray(map)) return;
      const clean = {};
      Object.keys(map).forEach((catId) => {
        const v = num(map[catId]);
        if (v > 0) clean[catId] = v;
      });
      if (Object.keys(clean).length) out[monthKey] = clean;
    });
    return out;
  }

  function sanitizeGoals(list) {
    if (!Array.isArray(list)) return [];
    return list.filter((g) => g && g.id && g.title).map((g) => ({
      id: String(g.id), title: String(g.title), target: Math.max(0, num(g.target)),
      saved: Math.max(0, num(g.saved)), deadline: isValidISODate(String(g.deadline || '').slice(0, 10)) ? String(g.deadline).slice(0, 10) : null,
      accountId: g.accountId || null, note: String(g.note || ''), active: g.active !== false
    }));
  }

  function duplicateTransaction(transaction, count) {
    if (!transaction) return [];
    const total = Math.max(1, Math.min(100, Number(count) || 1));
    return Array.from({ length: total }, (_, index) => ({ ...transaction, id: `${transaction.id}-copy-${Date.now()}-${index}`, tags: Array.isArray(transaction.tags) ? transaction.tags.slice() : [] }));
  }

  function bulkPatchTransactions(transactions, ids, patch) {
    const selected = new Set(ids || []);
    return (transactions || []).map((t) => selected.has(t.id) ? { ...t, ...patch, id: t.id } : t);
  }

  function splitTransaction(transaction, parts) {
    if (!transaction || !Array.isArray(parts) || parts.length < 2) return [];
    const total = parts.reduce((sum, p) => sum + Math.max(0, num(p.amount)), 0);
    if (total !== num(transaction.amount) || !total) return [];
    return parts.map((part, index) => ({ ...transaction, id: `${transaction.id}-split-${index + 1}`, amount: Math.max(0, num(part.amount)), categoryId: part.categoryId || null, title: part.title || transaction.title, splitFrom: transaction.id }));
  }

  function reconciliationAdjustment(account, actualBalance, transactions, date) {
    if (!account) return null;
    const expected = accountBalance(account, transactions);
    const difference = num(actualBalance) - expected;
    if (!difference) return null;
    return { id: `reconcile-${account.id}-${date}`, type: difference > 0 ? 'income' : 'expense', title: 'Penyesuaian rekonsiliasi', amount: Math.abs(difference), date, accountId: account.id, categoryId: null, note: `Saldo aktual ${actualBalance}; saldo tercatat ${expected}`, reconciliation: true };
  }

  function sanitizeRecurring(list) {
    if (!Array.isArray(list)) return [];
    return list.filter((r) => r && r.id && r.title).map((r) => ({
      id: String(r.id),
      title: String(r.title),
      amount: Math.max(0, num(r.amount)),
      type: r.type === 'income' ? 'income' : 'expense',
      categoryId: r.categoryId || null,
      accountId: r.accountId || null,
      note: String(r.note || ''),
      day: Math.min(28, Math.max(1, num(r.day) || 1)),
      active: r.active !== false,
      lastRun: isValidISODate(String(r.lastRun || '').slice(0, 10)) ? String(r.lastRun).slice(0, 10) : null
    }));
  }

  /* ---------------- lookups ---------------- */
  function makeLookups(categories, accounts) {
    const catMap = new Map(categories.map((c) => [c.id, c]));
    const accMap = new Map(accounts.map((a) => [a.id, a]));
    return {
      category: (id) => catMap.get(id) || null,
      categoryName: (id) => (catMap.get(id) ? catMap.get(id).name : 'Tanpa kategori'),
      account: (id) => accMap.get(id) || null,
      accountName: (id) => (accMap.get(id) ? accMap.get(id).name : 'Tanpa dompet')
    };
  }

  /* ---------------- saldo dompet ---------------- */
  function accountBalance(account, transactions) {
    if (!account) return 0;
    let total = num(account.openingBalance);
    transactions.forEach((t) => {
      if (t.type === 'income' && t.accountId === account.id) total += num(t.amount);
      else if (t.type === 'expense' && t.accountId === account.id) total -= num(t.amount);
      else if (t.type === TRANSFER) {
        if (t.toAccountId === account.id) total += num(t.amount);
        if (t.accountId === account.id) total -= num(t.amount);
      }
    });
    return total;
  }

  function accountBalances(accounts, transactions) {
    return accounts.map((a) => ({
      ...a,
      balance: accountBalance(a, transactions),
      txCount: transactions.filter((t) => t.accountId === a.id || t.toAccountId === a.id).length
    }));
  }

  function totalBalance(accounts, transactions) {
    return accounts.reduce((sum, a) => sum + accountBalance(a, transactions), 0);
  }

  /* ---------------- budget ---------------- */
  function baseBudgetFor(category, budgets, monthKey) {
    const monthly = budgets[monthKey];
    if (monthly && Object.prototype.hasOwnProperty.call(monthly, category.id)) return num(monthly[category.id]);
    return num(category.monthlyBudget);
  }

  function spentByCategoryByMonth(transactions) {
    const out = {};
    transactions.forEach((t) => {
      if (t.type !== 'expense') return;
      const mk = monthKeyFromDate(t.date);
      if (!out[mk]) out[mk] = {};
      const key = t.categoryId || 'uncat';
      out[mk][key] = (out[mk][key] || 0) + num(t.amount);
    });
    return out;
  }

  function rolloverCarry(category, budgets, monthKey, spentMap, rolloverEnabled) {
    if (!rolloverEnabled) return 0;
    const year = String(monthKey).slice(0, 4);
    const firstMonth = `${year}-01`;
    if (monthKey <= firstMonth) return 0;
    let carry = 0;
    let cursor = firstMonth;
    let guard = 0;
    while (cursor < monthKey && guard++ < 24) {
      // Hanya bulan yang punya budget khusus untuk kategori ini yang menyumbang sisa,
      // agar kategori default tidak menghasilkan carry besar tanpa pernah diatur.
      const explicit = budgets[cursor] && Object.prototype.hasOwnProperty.call(budgets[cursor], category.id);
      if (explicit) {
        const spent = num(spentMap[cursor] && spentMap[cursor][category.id]);
        carry += num(budgets[cursor][category.id]) - spent;
      }
      cursor = shiftMonth(cursor, 1);
    }
    return carry;
  }

  /* ---------------- stats ---------------- */
  function monthTransactions(transactions, key) {
    return transactions.filter((t) => monthKeyFromDate(t.date) === key);
  }
  function sumAmount(list) { return list.reduce((s, t) => s + num(t.amount), 0); }
  function typeTotal(list, type) { return sumAmount(list.filter((t) => t.type === type)); }
  function cashflowTransactions(list) { return list.filter((t) => t.type === 'income' || t.type === 'expense'); }
  function inRange(list, fromIso, toIso) { return list.filter((t) => t.date >= fromIso && t.date <= toIso); }

  function computeStats(opts) {
    const tx = opts.transactions || [];
    const categories = opts.categories || [];
    const accounts = opts.accounts || [];
    const budgets = opts.budgets || {};
    const monthKey = opts.monthKey;
    const rollover = Boolean(opts.rollover);
    const filter = opts.accountFilter || 'all';

    const scoped = filter === 'all'
      ? tx
      : tx.filter((t) => t.accountId === filter || t.toAccountId === filter);

    const lookup = makeLookups(categories, accounts);
    let balance;
    if (filter === 'all') balance = accounts.length ? totalBalance(accounts, tx) : 0;
    else balance = accountBalance(lookup.account(filter), tx);

    const monthTx = monthTransactions(scoped, monthKey);
    const mIncome = typeTotal(monthTx, 'income');
    const mExpense = typeTotal(monthTx, 'expense');
    const mNet = mIncome - mExpense;

    const spentMap = spentByCategoryByMonth(scoped);
    const expenseCats = categories.filter((c) => c.type === 'expense');

    let totalBudget = 0;
    let carryTotal = 0;
    const budgetRows = expenseCats.map((c) => {
      const base = baseBudgetFor(c, budgets, monthKey);
      const roll = Math.max(0, rolloverCarry(c, budgets, monthKey, spentMap, rollover));
      const effective = Math.max(0, base + roll);
      const spent = num(spentMap[monthKey] && spentMap[monthKey][c.id]);
      totalBudget += base;
      carryTotal += roll;
      const pct = effective > 0 ? (spent / effective) * 100 : (spent > 0 ? 100 : 0);
      const status = effective <= 0 ? 'none' : pct >= 100 ? 'over' : pct >= 80 ? 'warn' : 'ok';
      return { category: c, base, rollover: roll, effective, spent, remaining: effective - spent, pct, status };
    });

    const hasBudget = totalBudget > 0;
    const basis = hasBudget ? totalBudget + carryTotal : mIncome;
    const remaining = basis - mExpense;
    const pct = basis > 0 ? (mExpense / basis) * 100 : (mExpense > 0 ? 100 : 0);

    const dim = daysInMonth(monthKey);
    const isCurrent = monthKey === monthKeyFromDate(todayISO());
    const elapsed = isCurrent ? new Date().getDate() : dim;
    const avgDaily = elapsed > 0 ? mExpense / elapsed : 0;
    const projection = isCurrent ? mExpense + avgDaily * (dim - elapsed) : mExpense;

    const byCat = {};
    monthTx.filter((t) => t.type === 'expense').forEach((t) => {
      const k = t.categoryId || 'uncat';
      byCat[k] = (byCat[k] || 0) + num(t.amount);
    });

    const allCashflow = cashflowTransactions(scoped);
    return {
      balance, monthTx, mIncome, mExpense, mNet,
      totalBudget, budgetCarry: carryTotal, hasBudget, basis, remaining, pct,
      avgDaily, projection, byCat, budgetRows,
      savingRate: mIncome > 0 ? mNet / mIncome : 0,
      dim,
      incomeCount: monthTx.filter((t) => t.type === 'income').length,
      expenseCount: monthTx.filter((t) => t.type === 'expense').length,
      transferCount: monthTx.filter((t) => t.type === TRANSFER).length,
      allIncome: typeTotal(allCashflow, 'income'),
      allExpense: typeTotal(allCashflow, 'expense')
    };
  }

  /* ---------------- insight ---------------- */
  function categoryDelta(transactions, categories, monthKey) {
    const prevKey = shiftMonth(monthKey, -1);
    const sumFor = (key) => {
      const acc = {};
      monthTransactions(transactions, key).forEach((t) => {
        if (t.type !== 'expense') return;
        const k = t.categoryId || 'uncat';
        acc[k] = (acc[k] || 0) + num(t.amount);
      });
      return acc;
    };
    const now = sumFor(monthKey);
    const prev = sumFor(prevKey);
    const lookup = makeLookups(categories, []);
    const ids = new Set([...Object.keys(now), ...Object.keys(prev)]);
    return [...ids]
      .map((id) => {
        const current = num(now[id]);
        const previous = num(prev[id]);
        const diff = current - previous;
        const pct = previous > 0 ? (diff / previous) * 100 : (current > 0 ? 100 : 0);
        const cat = lookup.category(id);
        return {
          id, name: cat ? cat.name : 'Tanpa kategori',
          color: cat ? cat.color : '#98a2aa', icon: cat ? cat.icon : '🏷️',
          current, previous, diff, pct
        };
      })
      .filter((row) => row.current > 0 || row.previous > 0)
      .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
  }

  /* ---------------- advanced reports ---------------- */
  function netWorthSnapshot(accounts, transactions, categories, goals) {
    const balances = accountBalances(accounts || [], transactions || []);
    const assets = balances.filter((a) => a.type !== 'credit').reduce((s, a) => s + a.balance, 0);
    const liabilities = balances.filter((a) => a.type === 'credit').reduce((s, a) => s + Math.max(0, -a.balance), 0);
    const goalValue = (goals || []).filter((g) => g.active !== false).reduce((s, g) => s + num(g.saved), 0);
    return { assets, liabilities, goals: goalValue, netWorth: assets - liabilities, wallets: balances };
  }

  function calendarSpending(transactions, monthKey) {
    const dim = daysInMonth(monthKey); const days = Array.from({ length: dim }, (_, i) => ({ day: i + 1, amount: 0, count: 0, categories: {} }));
    (transactions || []).forEach((t) => { if (t.type !== 'expense' || monthKeyFromDate(t.date) !== monthKey) return; const d = Number(String(t.date).slice(8, 10)); const row = days[d - 1]; if (!row) return; row.amount += num(t.amount); row.count += 1; const k = t.categoryId || 'uncat'; row.categories[k] = (row.categories[k] || 0) + num(t.amount); });
    const max = Math.max(0, ...days.map((d) => d.amount));
    return { monthKey, days, max, total: days.reduce((s, d) => s + d.amount, 0), activeDays: days.filter((d) => d.amount > 0).length };
  }

  function automaticInsights(transactions, categories, monthKey, budgetRows) {
    const stats = computeStats({ transactions, categories, accounts: [], budgets: {}, monthKey });
    const deltas = categoryDelta(transactions, categories, monthKey);
    const insights = [];
    if (stats.mExpense > 0) insights.push({ type: 'summary', text: `Pengeluaran bulan ini ${Math.round(stats.mExpense / Math.max(1, stats.mIncome) * 100)}% dari pemasukan.` });
    deltas.filter((d) => d.diff > 0 && d.pct >= 20).slice(0, 3).forEach((d) => insights.push({ type: 'increase', categoryId: d.id, text: `${d.name} naik ${Math.round(d.pct)}% dibanding bulan lalu.` }));
    (budgetRows || stats.budgetRows).filter((r) => r.status === 'over').slice(0, 3).forEach((r) => insights.push({ type: 'budget', categoryId: r.category.id, text: `Budget ${r.category.name} terlampaui ${money(r.spent - r.effective)}.` }));
    return insights;
  }

  function advancedBudgetLimits(transactions, monthKey, config) {
    const c = config || {}; const expenses = (transactions || []).filter((t) => t.type === 'expense' && monthKeyFromDate(t.date) === monthKey);
    const total = sumAmount(expenses); const days = daysInMonth(monthKey); const weekly = {}; expenses.forEach((t) => { const day = Number(t.date.slice(8, 10)); const week = Math.ceil(day / 7); weekly[week] = (weekly[week] || 0) + num(t.amount); });
    const dailyLimit = c.adaptiveDaily ? (c.income > 0 ? Math.max(0, (c.income - c.savingTarget * c.income) / days) : 0) : num(c.dailyLimit);
    const wallet = {}; expenses.forEach((t) => { const k = t.accountId || 'uncat'; wallet[k] = (wallet[k] || 0) + num(t.amount); });
    return { total, dailyLimit, dailyAverage: total / days, weekly, wallet, weeklyLimit: num(c.weeklyLimit), overDaily: dailyLimit > 0 && total / days > dailyLimit, overWeeks: Object.keys(weekly).filter((w) => c.weeklyLimit > 0 && weekly[w] > c.weeklyLimit) };
  }

  function cashflowForecast(transactions, accounts, untilIso, horizonDays, options) {
    const horizon = Math.max(1, num(horizonDays) || 30); const from = todayISO(); const recurring = (options && options.recurring) || []; const recent = inRange(transactions || [], addDays(from, -30), from); const daily = typeTotal(recent, 'expense') / 30; const incomeDaily = typeTotal(recent, 'income') / 30; const points = []; let balance = totalBalance(accounts || [], transactions || []);
    for (let i = 1; i <= horizon; i += 1) { const date = addDays(from, i); const rules = recurring.filter((r) => r.active && Number(r.day) === Number(date.slice(8, 10))); rules.forEach((r) => { balance += r.type === 'income' ? num(r.amount) : -num(r.amount); }); balance += incomeDaily - daily; points.push({ date, balance }); }
    return { from, until: points[points.length - 1].date, startingBalance: totalBalance(accounts || [], transactions || []), dailyIncome: incomeDaily, dailyExpense: daily, points, endingBalance: points[points.length - 1].balance };
  }

  function rangeSummary(transactions, accounts, fromIso, toIso) {
    const scoped = cashflowTransactions(inRange(transactions, fromIso, toIso));
    const income = typeTotal(scoped, 'income');
    const expense = typeTotal(scoped, 'expense');
    const months = monthKeysBetween(fromIso, toIso).map((key) => {
      const monthStart = `${key}-01`;
      const monthEnd = `${key}-${pad2(daysInMonth(key))}`;
      // Klip ke rentang laporan agar bulan parsial tidak menghitung transaksi di luar rentang.
      const start = monthStart < fromIso ? fromIso : monthStart;
      const end = monthEnd > toIso ? toIso : monthEnd;
      const list = inRange(transactions, start, end);
      return {
        key,
        income: typeTotal(list, 'income'),
        expense: typeTotal(list, 'expense'),
        count: cashflowTransactions(list).length
      };
    });
    return {
      income, expense, net: income - expense, count: scoped.length, months,
      avgMonthlyExpense: months.length ? expense / months.length : 0,
      // Saldo per dompet dihitung sampai akhir periode laporan.
      balances: accountBalances(accounts, transactions.filter((t) => t.date <= toIso))
    };
  }

  /* ---------------- recurring ---------------- */
  function dueDate(rule, monthKey) {
    return `${monthKey}-${pad2(Math.min(rule.day, daysInMonth(monthKey)))}`;
  }

  // Menghasilkan transaksi untuk semua jadwal yang sudah jatuh tempo sampai `until` (default hari ini).
  // `startMonth` menentukan bulan pertama untuk rule yang belum pernah berjalan; defaultnya bulan `until`.
  // Mengembalikan { created: [...transaksi baru], rules: [...rules dengan lastRun diperbarui] }.
  function generateRecurring(rules, until, options) {
    const limit = isValidISODate(until) ? until : todayISO();
    const startMonth = (options && options.startMonth) || monthKeyFromDate(limit);
    const created = [];
    const updated = [];

    rules.forEach((rule) => {
      if (!rule.active || !(rule.amount > 0)) {
        updated.push(rule);
        return;
      }
      let cursor = rule.lastRun ? shiftMonth(monthKeyFromDate(rule.lastRun), 1) : startMonth;
      let lastRun = rule.lastRun;
      let guard = 0;

      while (guard++ < 60) {
        const when = dueDate(rule, cursor);
        if (when > limit) break;
        created.push({
          id: `tx-${rule.id}-${cursor}`,
          type: rule.type,
          title: rule.title,
          amount: rule.amount,
          date: when,
          categoryId: rule.categoryId,
          accountId: rule.accountId,
          note: rule.note,
          recurringId: rule.id
        });
        lastRun = when;
        cursor = shiftMonth(cursor, 1);
      }

      updated.push(lastRun === rule.lastRun ? rule : { ...rule, lastRun });
    });

    return { created, rules: updated };
  }

  // Tanggal jatuh tempo berikutnya untuk tampilan.
  function nextDueDate(rule) {
    const today = todayISO();
    let cursor = rule.lastRun ? shiftMonth(monthKeyFromDate(rule.lastRun), 1) : monthKeyFromDate(today);
    let guard = 0;
    while (guard++ < 60) {
      const when = dueDate(rule, cursor);
      if (when >= today) return when;
      cursor = shiftMonth(cursor, 1);
    }
    return dueDate(rule, monthKeyFromDate(today));
  }

  root.RD.model = {
    sanitizeTransactions, duplicateTransaction, bulkPatchTransactions, sanitizeCategories, sanitizeAccounts, sanitizeBudgets, sanitizeRecurring, sanitizeGoals,
    splitTransaction, reconciliationAdjustment,
    makeLookups, accountBalance, accountBalances, totalBalance,
    baseBudgetFor, spentByCategoryByMonth, rolloverCarry,
    monthTransactions, sumAmount, typeTotal, cashflowTransactions, inRange,
    computeStats, categoryDelta, rangeSummary,
    netWorthSnapshot, calendarSpending, automaticInsights, advancedBudgetLimits, cashflowForecast,
    dueDate, generateRecurring, nextDueDate
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
