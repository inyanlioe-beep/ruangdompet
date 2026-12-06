/* ============================================================
   RuangDompet — store: state, persistensi, dan mutasi data
   ============================================================ */
(function (root) {
  'use strict';

  const RD = root.RD;
  const M = RD.model;
  const { KEYS } = RD;

  const state = {
    transactions: [],
    categories: [],
    accounts: [],
    budgets: {},
    recurring: [],
    goals: [],
    settings: {},
    templates: [],
    undo: null
  };

  let onCapacityError = () => {};

  function setCapacityHandler(fn) { onCapacityError = typeof fn === 'function' ? fn : () => {}; }

  function readJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed == null ? fallback : parsed;
    } catch {
      return fallback;
    }
  }

  function writeJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      onCapacityError();
      return false;
    }
  }

  function normalizeSettings(raw) {
    const s = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    return {
      currency: 'IDR',
      theme: ['light', 'dark', 'auto'].includes(s.theme) ? s.theme : 'light',
      rollover: Boolean(s.rollover),
      createdAt: s.createdAt || new Date().toISOString(),
      lastBackupAt: s.lastBackupAt || null
    };
  }

  function load() {
    state.transactions = M.sanitizeTransactions(readJSON(KEYS.tx, []));
    state.categories = M.sanitizeCategories(readJSON(KEYS.cat, null));
    state.accounts = M.sanitizeAccounts(readJSON(KEYS.accounts, null));
    state.budgets = M.sanitizeBudgets(readJSON(KEYS.budgets, {}));
    state.recurring = M.sanitizeRecurring(readJSON(KEYS.recurring, []));
    state.goals = M.sanitizeGoals(readJSON(KEYS.goals, []));
    state.settings = normalizeSettings(readJSON(KEYS.settings, null));
    state.templates = Array.isArray(readJSON(KEYS.templates, [])) ? readJSON(KEYS.templates, []) : [];
  }

  const persist = {
    tx: () => writeJSON(KEYS.tx, state.transactions),
    cat: () => writeJSON(KEYS.cat, state.categories),
    accounts: () => writeJSON(KEYS.accounts, state.accounts),
    budgets: () => writeJSON(KEYS.budgets, state.budgets),
    recurring: () => writeJSON(KEYS.recurring, state.recurring),
    goals: () => writeJSON(KEYS.goals, state.goals),
    settings: () => writeJSON(KEYS.settings, state.settings),
    templates: () => writeJSON(KEYS.templates, state.templates),
    all() {
      persist.cat(); persist.accounts(); persist.tx(); persist.budgets(); persist.recurring(); persist.goals(); persist.settings(); persist.templates();
    }
  };

  /* ---------------- transaksi ---------------- */
  function upsertTransaction(record) {
    const idx = state.transactions.findIndex((t) => t.id === record.id);
    if (idx >= 0) state.transactions[idx] = record;
    else state.transactions.push(record);
    persist.tx();
    return record;
  }

  function removeTransaction(id) {
    const idx = state.transactions.findIndex((t) => t.id === id);
    if (idx < 0) return null;
    const [removed] = state.transactions.splice(idx, 1);
    persist.tx();
    return { transaction: removed, index: idx };
  }

  function restoreTransaction(snapshot) {
    if (!snapshot || !snapshot.transaction) return false;
    if (state.transactions.some((t) => t.id === snapshot.transaction.id)) return false;
    const at = Math.min(typeof snapshot.index === 'number' ? snapshot.index : state.transactions.length, state.transactions.length);
    state.transactions.splice(at, 0, snapshot.transaction);
    persist.tx();
    return true;
  }

  function splitTransaction(id, parts) {
    const tx = state.transactions.find((t) => t.id === id);
    const split = M.splitTransaction(tx, parts);
    if (!split.length) return [];
    state.transactions = state.transactions.filter((t) => t.id !== id).concat(split);
    persist.tx();
    return split;
  }

  function reconcileAccount(accountId, actualBalance, date) {
    const account = state.accounts.find((a) => a.id === accountId);
    const adjustment = M.reconciliationAdjustment(account, actualBalance, state.transactions, date);
    if (adjustment) upsertTransaction(adjustment);
    return adjustment;
  }

  function upsertGoal(goal) { const clean = M.sanitizeGoals([goal])[0]; if (!clean) return null; const i = state.goals.findIndex((g) => g.id === clean.id); if (i >= 0) state.goals[i] = clean; else state.goals.push(clean); persist.goals(); return clean; }
  function removeGoal(id) { state.goals = state.goals.filter((g) => g.id !== id); persist.goals(); }

  function addTransactions(list) {
    list.forEach((t) => state.transactions.push(t));
    persist.tx();
    return list.length;
  }

  function duplicateTransactions(ids, count) {
    const selected = state.transactions.filter((t) => ids.includes(t.id));
    const copies = selected.flatMap((t) => M.duplicateTransaction(t, count));
    addTransactions(copies);
    return copies;
  }

  function bulkEditTransactions(ids, patch) {
    state.transactions = M.bulkPatchTransactions(state.transactions, ids, patch);
    persist.tx();
    return ids.length;
  }

  function saveTemplate(name, transaction) {
    const template = { id: RD.uid('tpl'), name: String(name || 'Template'), transaction: { ...transaction, id: undefined } };
    state.templates.push(template); persist.templates(); return template;
  }
  function removeTemplate(id) { state.templates = state.templates.filter((t) => t.id !== id); persist.templates(); }

  /* ---------------- kategori ---------------- */
  function addCategory(cat) {
    state.categories.push(cat);
    persist.cat();
    return cat;
  }

  function updateCategory(id, patch) {
    const idx = state.categories.findIndex((c) => c.id === id);
    if (idx < 0) return null;
    state.categories[idx] = { ...state.categories[idx], ...patch };
    persist.cat();
    return state.categories[idx];
  }

  function removeCategory(id) {
    const cat = state.categories.find((c) => c.id === id);
    if (!cat) return null;
    const affected = state.transactions.filter((t) => t.categoryId === id);
    state.categories = state.categories.filter((c) => c.id !== id);
    affected.forEach((t) => { t.categoryId = null; });
    Object.keys(state.budgets).forEach((mk) => {
      delete state.budgets[mk][id];
      if (!Object.keys(state.budgets[mk]).length) delete state.budgets[mk];
    });
    state.recurring.forEach((r) => { if (r.categoryId === id) r.categoryId = null; });
    persist.cat(); persist.tx(); persist.budgets(); persist.recurring();
    return { category: cat, affected: affected.length };
  }

  /* ---------------- dompet ---------------- */
  function addAccount(acc) {
    state.accounts.push(acc);
    persist.accounts();
    return acc;
  }

  function updateAccount(id, patch) {
    const idx = state.accounts.findIndex((a) => a.id === id);
    if (idx < 0) return null;
    state.accounts[idx] = { ...state.accounts[idx], ...patch };
    persist.accounts();
    return state.accounts[idx];
  }

  function removeAccount(id) {
    const acc = state.accounts.find((a) => a.id === id);
    if (!acc) return null;
    const used = state.transactions.filter((t) => t.accountId === id || t.toAccountId === id).length;
    if (used > 0) return { blocked: true, used, account: acc };
    if (state.accounts.length <= 1) return { blocked: true, last: true, account: acc };
    state.accounts = state.accounts.filter((a) => a.id !== id);
    state.recurring.forEach((r) => { if (r.accountId === id) r.accountId = null; });
    persist.accounts(); persist.recurring();
    return { account: acc };
  }

  /* ---------------- budget ---------------- */
  function setBudget(monthKey, categoryId, value) {
    if (!state.budgets[monthKey]) state.budgets[monthKey] = {};
    const v = Math.max(0, Number(value) || 0);
    if (v > 0) state.budgets[monthKey][categoryId] = v;
    else delete state.budgets[monthKey][categoryId];
    if (!Object.keys(state.budgets[monthKey]).length) delete state.budgets[monthKey];
    persist.budgets();
  }

  function copyBudgetFrom(sourceMonth, targetMonth) {
    const src = state.budgets[sourceMonth];
    if (!src || !Object.keys(src).length) return 0;
    state.budgets[targetMonth] = { ...src };
    persist.budgets();
    return Object.keys(src).length;
  }

  /* ---------------- recurring ---------------- */
  function upsertRecurring(rule) {
    const idx = state.recurring.findIndex((r) => r.id === rule.id);
    if (idx >= 0) state.recurring[idx] = rule;
    else state.recurring.push(rule);
    persist.recurring();
    return rule;
  }

  function removeRecurring(id) {
    state.recurring = state.recurring.filter((r) => r.id !== id);
    persist.recurring();
  }

  // Menjalankan jadwal yang jatuh tempo dan menyimpan hasilnya.
  function runRecurring(until) {
    if (!state.recurring.length) return { created: [], rules: state.recurring };
    const result = M.generateRecurring(state.recurring, until);
    if (!result.created.length) return result;
    state.recurring = result.rules;
    result.created.forEach((t) => state.transactions.push(t));
    persist.recurring();
    persist.tx();
    return result;
  }

  /* ---------------- settings ---------------- */
  function updateSettings(patch) {
    state.settings = { ...state.settings, ...patch };
    persist.settings();
    return state.settings;
  }

  function resetAll() {
    state.transactions = [];
    state.categories = RD.DEFAULT_CATEGORIES.map((c) => ({ ...c }));
    state.accounts = RD.DEFAULT_ACCOUNTS.map((a) => ({ ...a }));
    state.budgets = {};
    state.recurring = [];
    state.goals = [];
    state.templates = [];
    state.settings = normalizeSettings({ theme: state.settings.theme });
    state.undo = null;
    persist.all();
  }

  function exportSnapshot() {
    return {
      app: 'ruangdompet', version: 2, exportedAt: new Date().toISOString(),
      transactions: state.transactions,
      categories: state.categories,
      accounts: state.accounts,
      budgets: state.budgets,
      recurring: state.recurring,
      goals: state.goals,
      templates: state.templates,
      settings: state.settings
    };
  }

  // Mengembalikan jumlah bagian yang diimpor.
  function importSnapshot(data) {
    if (!data || (!Array.isArray(data.transactions) && !Array.isArray(data.categories))) {
      throw new Error('invalid');
    }
    if (Array.isArray(data.categories)) state.categories = M.sanitizeCategories(data.categories);
    if (Array.isArray(data.accounts)) state.accounts = M.sanitizeAccounts(data.accounts);
    if (Array.isArray(data.transactions)) state.transactions = M.sanitizeTransactions(data.transactions);
    if (data.budgets) state.budgets = M.sanitizeBudgets(data.budgets);
    if (Array.isArray(data.recurring)) state.recurring = M.sanitizeRecurring(data.recurring);
    if (Array.isArray(data.goals)) state.goals = M.sanitizeGoals(data.goals);
    if (Array.isArray(data.templates)) state.templates = data.templates;
    if (data.settings && typeof data.settings === 'object') state.settings = normalizeSettings(data.settings);
    persist.all();
    return {
      transactions: state.transactions.length,
      categories: state.categories.length,
      accounts: state.accounts.length
    };
  }

  root.RD.store = {
    state, setCapacityHandler, load, persist,
    upsertTransaction, removeTransaction, restoreTransaction, addTransactions, duplicateTransactions, bulkEditTransactions, saveTemplate, removeTemplate, splitTransaction, reconcileAccount,
    addCategory, updateCategory, removeCategory,
    addAccount, updateAccount, removeAccount,
    setBudget, copyBudgetFrom,
    upsertRecurring, removeRecurring, runRecurring, upsertGoal, removeGoal,
    updateSettings, resetAll, exportSnapshot, importSnapshot
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
