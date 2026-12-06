/* ============================================================
   RuangDompet — core logic (pure, tanpa DOM)
   Dimuat sebagai classic script sebelum app.js; mengekspos globalThis.RD
   ============================================================ */
(function (root) {
  'use strict';

  const KEYS = {
    tx: 'ruangdompet.transactions.v1',
    cat: 'ruangdompet.categories.v1',
    settings: 'ruangdompet.settings.v1',
    accounts: 'ruangdompet.accounts.v1',
    budgets: 'ruangdompet.budgets.v1',
    recurring: 'ruangdompet.recurring.v1',
    goals: 'ruangdompet.goals.v1',
    seeded: 'ruangdompet.seeded',
    templates: 'ruangdompet.templates.v1'
  };

  const TRANSFER = 'transfer';

  const DEFAULT_ACCOUNTS = [
    { id: 'acc-tunai', name: 'Tunai', color: '#147d70', icon: '💵', type: 'cash', openingBalance: 0 }
  ];

  const DEFAULT_CATEGORIES = [
    { id: 'cat-gaji', name: 'Gaji', color: '#1f9d6f', icon: '💼', type: 'income', monthlyBudget: 0 },
    { id: 'cat-lain', name: 'Penghasilan Lain', color: '#3aa0a0', icon: '➕', type: 'income', monthlyBudget: 0 },
    { id: 'cat-makan', name: 'Makan & Minum', color: '#e05c54', icon: '🍜', type: 'expense', monthlyBudget: 1500000 },
    { id: 'cat-transport', name: 'Transport', color: '#dd9f24', icon: '🚌', type: 'expense', monthlyBudget: 600000 },
    { id: 'cat-tagihan', name: 'Tagihan', color: '#6b7cff', icon: '🧾', type: 'expense', monthlyBudget: 1000000 },
    { id: 'cat-belanja', name: 'Belanja', color: '#c95cc9', icon: '🛍️', type: 'expense', monthlyBudget: 800000 },
    { id: 'cat-kesehatan', name: 'Kesehatan', color: '#3aa987', icon: '💊', type: 'expense', monthlyBudget: 300000 },
    { id: 'cat-hiburan', name: 'Hiburan', color: '#f0783f', icon: '🎬', type: 'expense', monthlyBudget: 400000 }
  ];

  const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const MONTHS_LONG = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  const DAYS_SHORT = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

  /* ---------------- primitives ---------------- */
  const num = (n) => {
    const v = Number(n);
    return Number.isFinite(v) ? v : 0;
  };

  const uid = (prefix) => `${prefix || 'tx'}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

  const escapeHtml = (value) => String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
  ));

  function pad2(n) { return String(n).padStart(2, '0'); }
  function toISO(date) { return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`; }
  function todayISO() { return toISO(new Date()); }

  function isValidISODate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
    const [year, month, day] = String(value).split('-').map(Number);
    const date = new Date(year, month - 1, day);
    return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
  }

  function addDays(iso, delta) {
    const d = new Date(`${iso}T00:00:00`);
    d.setDate(d.getDate() + delta);
    return toISO(d);
  }

  function monthKeyOf(date) {
    const d = date instanceof Date ? date : new Date(date);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
  }
  function monthKeyFromDate(dateStr) { return String(dateStr || '').slice(0, 7); }
  function parseMonthKey(key) {
    const [y, m] = String(key || '').split('-').map(Number);
    return new Date(y || 1970, (m || 1) - 1, 1);
  }
  function shiftMonth(key, delta) {
    const d = parseMonthKey(key);
    d.setMonth(d.getMonth() + delta);
    return monthKeyOf(d);
  }
  function daysInMonth(key) {
    const d = parseMonthKey(key);
    return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  }
  function monthLabel(key) {
    const d = parseMonthKey(key);
    return `${MONTHS_LONG[d.getMonth()]} ${d.getFullYear()}`;
  }
  function dateForMonth(key) {
    const current = new Date();
    return `${key}-${pad2(Math.min(current.getDate(), daysInMonth(key)))}`;
  }
  function dateLabel(dateStr) {
    if (!dateStr) return '—';
    const d = new Date(`${dateStr}T00:00:00`);
    if (isNaN(d)) return dateStr;
    return `${DAYS_SHORT[d.getDay()]}, ${d.getDate()} ${MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}`;
  }
  function dateLabelShort(dateStr) {
    if (!dateStr) return '—';
    const d = new Date(`${dateStr}T00:00:00`);
    if (isNaN(d)) return dateStr;
    return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;
  }
  function monthKeysBetween(fromIso, toIso) {
    const keys = [];
    let cursor = monthKeyFromDate(fromIso);
    const last = monthKeyFromDate(toIso);
    let guard = 0;
    while (cursor <= last && guard++ < 600) {
      keys.push(cursor);
      cursor = shiftMonth(cursor, 1);
    }
    return keys;
  }

  /* ---------------- money ---------------- */
  const rupiah = new Intl.NumberFormat('id-ID', {
    style: 'currency', currency: 'IDR', minimumFractionDigits: 0, maximumFractionDigits: 0
  });
  const money = (n) => rupiah.format(num(n));
  const moneySigned = (n) => (num(n) < 0 ? '−' : '') + rupiah.format(Math.abs(num(n)));

  function shortMoney(n) {
    const v = num(n);
    const sign = v < 0 ? '−' : '';
    const abs = Math.abs(v);
    if (abs >= 1e9) return `${sign}Rp${(abs / 1e9).toFixed(1).replace('.', ',')}M`;
    if (abs >= 1e6) return `${sign}Rp${(abs / 1e6).toFixed(1).replace('.', ',')}jt`;
    if (abs >= 1e3) return `${sign}Rp${Math.round(abs / 1e3)}rb`;
    return `${sign}Rp${Math.round(abs)}`;
  }

  root.RD = {
    KEYS, TRANSFER, DEFAULT_ACCOUNTS, DEFAULT_CATEGORIES,
    MONTHS_SHORT, MONTHS_LONG, DAYS_SHORT,
    num, uid, escapeHtml,
    pad2, toISO, todayISO, isValidISODate, addDays,
    monthKeyOf, monthKeyFromDate, parseMonthKey, shiftMonth, daysInMonth,
    monthLabel, dateForMonth, dateLabel, dateLabelShort, monthKeysBetween,
    money, moneySigned, shortMoney
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
