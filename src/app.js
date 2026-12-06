/* ============================================================
   RuangDompet — UI layer
   Bergantung pada RD.core, RD.model, RD.csv, RD.xlsx, RD.store
   ============================================================ */
(function (root) {
  'use strict';

  const RD = root.RD;
  const M = RD.model;
  const CSV = RD.csv;
  const XLSX = RD.xlsx;
  const S = RD.store;

  const {
    TRANSFER, num, uid, escapeHtml, money, moneySigned, shortMoney,
    MONTHS_SHORT, isValidISODate, todayISO,
    monthKeyOf, monthKeyFromDate, shiftMonth, daysInMonth, monthLabel,
    dateForMonth, dateLabel, dateLabelShort, pad2
  } = RD;

  const state = S.state;
  const receiptDB = (() => { let db; function open() { return new Promise((resolve, reject) => { if (db) return resolve(db); if (!('indexedDB' in window)) return reject(new Error('IndexedDB unavailable')); const req = indexedDB.open('ruangdompet-attachments', 1); req.onupgradeneeded = () => req.result.createObjectStore('receipts', { keyPath: 'id' }); req.onsuccess = () => { db = req.result; resolve(db); }; req.onerror = () => reject(req.error); }); } return { put: async (record) => { const d = await open(); return new Promise((resolve, reject) => { const tx = d.transaction('receipts', 'readwrite'); tx.objectStore('receipts').put(record); tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); }); }, get: async (id) => { const d = await open(); return new Promise((resolve, reject) => { const req = d.transaction('receipts').objectStore('receipts').get(id); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); }); }, remove: async (id) => { const d = await open(); d.transaction('receipts', 'readwrite').objectStore('receipts').delete(id); } }; })();

  const ui = {
    view: 'dashboard',
    month: monthKeyOf(new Date()),
    filterType: 'all',
    search: '',
    tagFilter: '',
    filterCat: 'all',
    filterAccount: 'all',
    modalType: 'expense',
    reportFrom: '',
    reportTo: '',
    csv: null,
    lastFocus: null
  };

  const $ = (id) => document.getElementById(id);
  const $$ = (sel, scope) => Array.from((scope || document).querySelectorAll(sel));

  const lookup = {
    cat: (id) => state.categories.find((c) => c.id === id) || null,
    catName: (id) => {
      const c = state.categories.find((x) => x.id === id);
      return c ? c.name : 'Tanpa kategori';
    },
    acc: (id) => state.accounts.find((a) => a.id === id) || null,
    accName: (id) => {
      const a = state.accounts.find((x) => x.id === id);
      return a ? a.name : 'Tanpa dompet';
    }
  };

  function statsFor(monthKey) {
    return M.computeStats({
      transactions: state.transactions,
      categories: state.categories,
      accounts: state.accounts,
      budgets: state.budgets,
      monthKey: monthKey || ui.month,
      rollover: state.settings.rollover,
      accountFilter: ui.filterAccount
    });
  }

  /* ---------------- toast + undo ---------------- */
  let toastTimer = null;
  let toastAction = null;

  function toast(message, action) {
    const el = $('toast');
    const btn = $('toastAction');
    $('toastText').textContent = message;
    toastAction = action || null;
    if (action) {
      btn.hidden = false;
      btn.textContent = action.label || 'Urungkan';
    } else {
      btn.hidden = true;
    }
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.remove('show');
      toastAction = null;
    }, action ? 6000 : 2800);
  }

  function handleToastAction() {
    const action = toastAction;
    toastAction = null;
    $('toast').classList.remove('show');
    if (action && typeof action.run === 'function') action.run();
  }

  /* ---------------- theme ---------------- */
  const mediaQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function resolvedTheme() {
    if (state.settings.theme === 'auto') return mediaQuery && mediaQuery.matches ? 'dark' : 'light';
    return state.settings.theme === 'dark' ? 'dark' : 'light';
  }

  function applyTheme() {
    const theme = resolvedTheme();
    document.documentElement.setAttribute('data-theme', theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#0f171d' : '#f4f6f8');
  }

  const THEME_CYCLE = ['light', 'dark', 'auto'];

  function cycleTheme() {
    const idx = THEME_CYCLE.indexOf(state.settings.theme);
    const next = THEME_CYCLE[(idx + 1) % THEME_CYCLE.length];
    S.updateSettings({ theme: next });
    applyTheme();
    renderSettings();
    toast(`Tema: ${next === 'auto' ? 'ikuti sistem' : next === 'dark' ? 'gelap' : 'terang'}.`);
  }

  /* ---------------- dashboard ---------------- */
  function renderDashboard() {
    const s = statsFor(ui.month);

    $('statBalance').textContent = money(s.balance);
    $('statBalanceSub').textContent = `${state.accounts.length} dompet · ${state.transactions.length} transaksi`;

    $('statIncome').textContent = money(s.mIncome);
    $('statIncomeSub').textContent = `${s.incomeCount} pemasukan bulan ini`;

    $('statExpense').textContent = money(s.mExpense);
    $('statExpenseSub').textContent = `${s.expenseCount} pengeluaran${s.transferCount ? ` · ${s.transferCount} transfer` : ''}`;

    const netCard = $('statNet').closest('.stat-net');
    $('statNet').textContent = moneySigned(s.mNet);
    netCard.classList.toggle('positive', s.mNet >= 0);
    netCard.classList.toggle('negative', s.mNet < 0);
    $('statNetSub').textContent = s.mIncome > 0
      ? `${s.mNet >= 0 ? 'Surplus' : 'Defisit'} · tabungan ${Math.round(s.savingRate * 100)}%`
      : 'Belum ada pemasukan';

    renderWalletStrip();

    const meterSpan = $('meterExpense');
    const shownPct = Math.max(0, Math.min(100, s.pct));
    meterSpan.style.width = `${shownPct}%`;
    meterSpan.classList.toggle('warn', s.pct >= 80 && s.pct < 100);
    meterSpan.classList.toggle('over', s.pct >= 100);
    $('meterPct').textContent = `${Math.round(s.pct)}%`;
    $('meterExpenseText').textContent = s.hasBudget
      ? `${money(s.mExpense)} terpakai dari budget ${money(s.totalBudget)}${s.budgetCarry > 0 ? ` + sisa ${money(s.budgetCarry)}` : ''}`
      : `${money(s.mExpense)} terpakai dari pemasukan ${money(s.mIncome)}`;

    const mini = [
      ['Rata-rata / hari', money(s.avgDaily)],
      ['Proyeksi akhir bulan', money(s.projection)],
      ['Sisa aman belanja', moneySigned(s.remaining)],
      ['Tingkat tabungan', `${Math.round(s.savingRate * 100)}%`]
    ];
    $('miniStats').innerHTML = mini.map(([label, value]) =>
      `<li><span class="mi-label">${escapeHtml(label)}</span><span class="mi-value">${escapeHtml(value)}</span></li>`
    ).join('');

    const nw = M.netWorthSnapshot(state.accounts, state.transactions, state.categories, state.goals);
    $('netWorthSummary').innerHTML = [['Aset', nw.assets], ['Kewajiban', nw.liabilities], ['Net worth', nw.netWorth]].map(([l, v]) => `<div class="chip"><span class="chip-label">${escapeHtml(l)}</span><span class="chip-value">${escapeHtml(money(v))}</span></div>`).join('');
    const insights = M.automaticInsights(state.transactions, state.categories, ui.month, s.budgetRows);
    $('insightList').innerHTML = insights.length ? insights.map((i) => `<li class="delta-item"><span class="delta-icon">💡</span><span class="delta-name">${escapeHtml(i.text)}</span></li>`).join('') : '<li class="empty-note">Belum ada sinyal baru.</li>';
    const cal = M.calendarSpending(state.transactions, ui.month);
    $('calendarHint').textContent = `${money(cal.total)} · ${cal.activeDays} hari aktif`;
    $('spendingCalendar').innerHTML = cal.days.map((d) => { const level = cal.max ? Math.ceil(d.amount / cal.max * 4) : 0; return `<span class="calendar-day level-${level}" title="Hari ${d.day}: ${escapeHtml(money(d.amount))}">${d.day}</span>`; }).join('');
    const forecast = M.cashflowForecast(state.transactions, state.accounts, todayISO(), 30, { recurring: state.recurring });
    $('forecastSummary').innerHTML = [['Saldo awal', forecast.startingBalance], ['Proyeksi akhir', forecast.endingBalance], ['Rata-rata keluar/hari', forecast.dailyExpense]].map(([l, v]) => `<div class="chip"><span class="chip-label">${escapeHtml(l)}</span><span class="chip-value">${escapeHtml(money(v))}</span></div>`).join('');
    renderDonut(s);
    renderBarChart();
    renderTrend();
    renderDelta();
  }

  function renderWalletStrip() {
    const list = M.accountBalances(state.accounts, state.transactions);
    const el = $('walletStrip');
    if (!list.length) {
      el.innerHTML = '<div class="empty-note">Belum ada dompet. Tambahkan di menu Dompet.</div>';
      return;
    }
    el.innerHTML = list.map((a) => `
      <button class="wallet-pill${ui.filterAccount === a.id ? ' active' : ''}" type="button" data-wallet="${escapeHtml(a.id)}" aria-pressed="${ui.filterAccount === a.id}">
        <span class="wp-icon" style="background:${a.color}22">${escapeHtml(a.icon)}</span>
        <span class="wp-body">
          <span class="wp-name">${escapeHtml(a.name)}</span>
          <span class="wp-value">${escapeHtml(money(a.balance))}</span>
        </span>
      </button>`).join('');
  }

  /* ---------------- charts ---------------- */
  function renderDonut(s) {
    const entries = Object.entries(s.byCat)
      .map(([id, amount]) => {
        const c = lookup.cat(id);
        return { name: c ? c.name : 'Tanpa kategori', color: c ? c.color : '#98a2aa', amount };
      })
      .filter((e) => e.amount > 0)
      .sort((a, b) => b.amount - a.amount);

    const total = entries.reduce((sum, e) => sum + e.amount, 0);
    const donutEl = $('donutChart');
    const legendEl = $('donutLegend');
    $('donutHint').textContent = total > 0 ? `${entries.length} kategori` : 'Belum ada data';

    if (!entries.length) {
      donutEl.innerHTML = '<div class="empty-note">Belum ada pengeluaran bulan ini.</div>';
      legendEl.innerHTML = '';
      return;
    }

    const r = 15.9155;
    let cumulative = 0;
    const rings = entries.map((e) => {
      const pct = (e.amount / total) * 100;
      const dash = `${pct.toFixed(3)} ${(100 - pct).toFixed(3)}`;
      const offset = (-cumulative).toFixed(3);
      cumulative += pct;
      return `<circle cx="21" cy="21" r="${r}" fill="none" stroke="${e.color}" stroke-width="6" stroke-dasharray="${dash}" stroke-dashoffset="${offset}" transform="rotate(-90 21 21)"><title>${escapeHtml(e.name)}: ${escapeHtml(money(e.amount))}</title></circle>`;
    }).join('');

    donutEl.innerHTML = `<svg viewBox="0 0 42 42" role="img" aria-label="Pengeluaran per kategori">
      <circle cx="21" cy="21" r="${r}" fill="none" stroke="var(--surface-2)" stroke-width="6"/>
      ${rings}
      <text x="21" y="20.5" text-anchor="middle" font-size="4.6" font-family="Manrope,sans-serif" font-weight="800" fill="var(--navy)">${escapeHtml(shortMoney(total))}</text>
      <text x="21" y="25.5" text-anchor="middle" font-size="2.5" fill="var(--soft)">total</text>
    </svg>`;

    legendEl.innerHTML = entries.map((e) =>
      `<li><span class="lg-dot" style="background:${e.color}"></span><span class="lg-name">${escapeHtml(e.name)}</span><span class="lg-val">${escapeHtml(money(e.amount))}</span></li>`
    ).join('');
  }

  function renderBarChart() {
    const months = [];
    for (let i = 5; i >= 0; i -= 1) months.push(shiftMonth(ui.month, -i));
    const data = months.map((key) => {
      const tx = M.monthTransactions(state.transactions, key);
      return { key, income: M.typeTotal(tx, 'income'), expense: M.typeTotal(tx, 'expense') };
    });
    const max = Math.max(1, ...data.map((d) => Math.max(d.income, d.expense)));
    const W = 640; const H = 240;
    const padL = 8; const padR = 8; const padT = 22; const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const n = data.length;
    const groupW = plotW / n;
    const barW = Math.min(26, groupW * 0.28);
    const yBase = padT + plotH;

    let grid = '';
    for (let g = 0; g <= 3; g += 1) {
      const gy = padT + plotH * (g / 3);
      grid += `<line x1="${padL}" y1="${gy}" x2="${W - padR}" y2="${gy}" stroke="var(--line)" stroke-width="1"/>`;
      grid += `<text x="${padL}" y="${gy - 4}" class="axis-label">${escapeHtml(shortMoney(max * (1 - g / 3)))}</text>`;
    }

    let bars = '';
    data.forEach((d, i) => {
      const cx = padL + groupW * i + groupW / 2;
      const ix = cx - barW - 2;
      const ex = cx + 2;
      const ih = (d.income / max) * plotH;
      const eh = (d.expense / max) * plotH;
      const label = MONTHS_SHORT[RD.parseMonthKey(d.key).getMonth()];
      bars += `<rect x="${ix.toFixed(1)}" y="${(yBase - ih).toFixed(1)}" width="${barW.toFixed(1)}" height="${ih.toFixed(1)}" rx="3" fill="var(--income)"><title>${label} pemasukan: ${escapeHtml(money(d.income))}</title></rect>`;
      bars += `<rect x="${ex.toFixed(1)}" y="${(yBase - eh).toFixed(1)}" width="${barW.toFixed(1)}" height="${eh.toFixed(1)}" rx="3" fill="var(--expense)"><title>${label} pengeluaran: ${escapeHtml(money(d.expense))}</title></rect>`;
      bars += `<text x="${cx.toFixed(1)}" y="${H - padB + 18}" text-anchor="middle" class="axis-label">${label}</text>`;
    });

    const hasData = data.some((d) => d.income > 0 || d.expense > 0);
    $('barChart').innerHTML = `
      <div class="chart-legend"><span><i style="background:var(--income)"></i>Pemasukan</span><span><i style="background:var(--expense)"></i>Pengeluaran</span></div>
      ${hasData ? `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Pemasukan vs pengeluaran 6 bulan">
        ${grid}
        <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${yBase}" stroke="var(--line-strong)" stroke-width="1"/>
        <line x1="${padL}" y1="${yBase}" x2="${W - padR}" y2="${yBase}" stroke="var(--line-strong)" stroke-width="1"/>
        ${bars}
      </svg>` : '<div class="empty-note">Belum ada data untuk 6 bulan terakhir.</div>'}`;
  }

  function renderTrend() {
    const key = ui.month;
    const dim = daysInMonth(key);
    const tx = M.monthTransactions(state.transactions, key).filter((t) => t.type === 'expense');
    const daily = new Array(dim).fill(0);
    tx.forEach((t) => {
      const d = new Date(`${t.date}T00:00:00`);
      if (!isNaN(d) && d.getDate() >= 1 && d.getDate() <= dim) daily[d.getDate() - 1] += num(t.amount);
    });
    const hasData = daily.some((v) => v > 0);
    const legend = `<div class="chart-legend"><span><i style="background:var(--accent)"></i>Tren pengeluaran harian · ${escapeHtml(monthLabel(key))}</span></div>`;

    if (!hasData) {
      $('trendChart').innerHTML = `${legend}<div class="empty-note">Belum ada pengeluaran bulan ini.</div>`;
      return;
    }

    const max = Math.max(1, ...daily);
    const W = 640; const H = 170;
    const padL = 44; const padR = 10; const padT = 16; const padB = 26;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const x = (i) => padL + (plotW * (i / (dim - 1 || 1)));
    const y = (v) => padT + plotH - (v / max) * plotH;

    let path = '';
    daily.forEach((v, i) => { path += `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)} ${y(v).toFixed(1)} `; });
    const area = `${path}L${x(dim - 1).toFixed(1)} ${(padT + plotH).toFixed(1)} L${x(0).toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;

    let grid = '';
    for (let g = 0; g <= 3; g += 1) {
      const gy = padT + plotH * (g / 3);
      grid += `<line x1="${padL}" y1="${gy}" x2="${W - padR}" y2="${gy}" stroke="var(--line)" stroke-width="1"/>`;
      grid += `<text x="${padL - 6}" y="${gy + 3}" text-anchor="end" class="axis-label">${escapeHtml(shortMoney(max * (1 - g / 3)))}</text>`;
    }
    let xlabels = '';
    for (let dn = 1; dn <= dim; dn += 5) {
      xlabels += `<text x="${x(dn - 1).toFixed(1)}" y="${H - 8}" text-anchor="middle" class="axis-label">${dn}</text>`;
    }
    const dots = daily.map((v, i) => (v > 0
      ? `<circle cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="2.2" fill="var(--accent)"><title>Hari ${i + 1}: ${escapeHtml(money(v))}</title></circle>`
      : '')).join('');

    $('trendChart').innerHTML = `${legend}
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Tren pengeluaran harian">
        <defs><linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="var(--accent)" stop-opacity="0.28"/>
          <stop offset="100%" stop-color="var(--accent)" stop-opacity="0.02"/>
        </linearGradient></defs>
        ${grid}
        <path d="${area}" fill="url(#trendFill)" stroke="none"/>
        <path d="${path}" fill="none" stroke="var(--accent)" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>
        ${dots}
        ${xlabels}
      </svg>`;
  }

  function renderDelta() {
    const delta = M.categoryDelta(state.transactions, state.categories, ui.month);
    const el = $('deltaList');
    if (!delta.length) {
      el.innerHTML = '<li class="empty-note">Belum ada pengeluaran untuk dibandingkan.</li>';
      return;
    }
    el.innerHTML = delta.slice(0, 6).map((d) => {
      const up = d.diff > 0;
      const flat = d.diff === 0;
      const cls = flat ? 'flat' : up ? 'up' : 'down';
      const arrow = flat ? '·' : up ? '▲' : '▼';
      const pctText = d.previous > 0 ? `${Math.abs(Math.round(d.pct))}%` : 'baru';
      return `<li class="delta-item">
        <span class="delta-icon" style="background:${d.color}22">${escapeHtml(d.icon)}</span>
        <span class="delta-name">${escapeHtml(d.name)}</span>
        <span class="delta-spacer"></span>
        <span class="delta-value">${escapeHtml(money(d.current))}</span>
        <span class="delta-tag ${cls}" title="bulan lalu ${escapeHtml(money(d.previous))}">${arrow} ${flat ? 'sama' : pctText}</span>
      </li>`;
    }).join('');
  }

  /* ---------------- transaksi ---------------- */
  function filteredTransactions() {
    let list = M.monthTransactions(state.transactions, ui.month).slice();
    if (ui.filterType !== 'all') list = list.filter((t) => t.type === ui.filterType);
    if (ui.filterCat !== 'all') list = list.filter((t) => t.categoryId === ui.filterCat);
    if (ui.tagFilter.trim()) list = list.filter((t) => (t.tags || []).some((tag) => tag.includes(ui.tagFilter.trim().toLowerCase())));
    if (ui.filterAccount !== 'all') {
      list = list.filter((t) => t.accountId === ui.filterAccount || t.toAccountId === ui.filterAccount);
    }
    const q = ui.search.trim().toLowerCase();
    if (q) {
      list = list.filter((t) => `${t.title} ${t.note} ${lookup.catName(t.categoryId)} ${lookup.accName(t.accountId)}`.toLowerCase().includes(q));
    }
    list.sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.id).localeCompare(String(a.id)));
    return list;
  }

  function transactionRow(t) {
    const isTransfer = t.type === TRANSFER;
    const c = lookup.cat(t.categoryId);
    const color = isTransfer ? 'var(--accent)' : (c ? c.color : '#98a2aa');
    const icon = isTransfer ? '🔁' : (c ? c.icon : '🏷️');
    const sign = t.type === 'income' ? '+' : t.type === 'expense' ? '−' : '';
    const meta = isTransfer
      ? `${escapeHtml(lookup.accName(t.accountId))} → ${escapeHtml(lookup.accName(t.toAccountId))}`
      : `${escapeHtml(c ? c.name : 'Tanpa kategori')} · ${escapeHtml(lookup.accName(t.accountId))}`;
    return `<article class="tx-item" data-id="${escapeHtml(t.id)}">
    <input class="tx-select" type="checkbox" data-select-tx="${escapeHtml(t.id)}" aria-label="Pilih transaksi">
      <div class="tx-icon" style="background:${isTransfer ? 'var(--accent-soft)' : color + '22'}">${escapeHtml(icon)}</div>
      <div class="tx-body">
        <div class="tx-title">${escapeHtml(t.title || 'Tanpa keterangan')}</div>
        <div class="tx-meta">
          <span class="tx-cat"><i style="background:${color}"></i>${meta}</span>
          ${t.recurringId ? '<span class="tx-badge">berulang</span>' : ''}${t.attachment ? `<span class="tx-badge">lampiran: ${escapeHtml(t.attachment.name || 'struk')}</span>` : ''}${(t.tags || []).map((tag) => `<span class="tx-badge">#${escapeHtml(tag)}</span>`).join('')}
        </div>
        ${t.note ? `<div class="tx-note">${escapeHtml(t.note)}</div>` : ''}
      </div>
      <div class="tx-amount ${isTransfer ? 'transfer' : t.type}">${sign}${escapeHtml(money(t.amount))}</div>
      <div class="tx-actions">
        <button type="button" data-act="duplicate" title="Duplikat" aria-label="Duplikat transaksi">+</button>
        <button type="button" data-act="split" title="Bagi transaksi" aria-label="Bagi transaksi">÷</button>
        <button type="button" data-act="edit" title="Ubah" aria-label="Ubah transaksi"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Z"/><path d="M14.5 5.5 18.5 9.5"/></svg></button>
        <button type="button" class="del" data-act="delete" title="Hapus" aria-label="Hapus transaksi"><svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg></button>
      </div>
    </article>`;
  }

  function renderTransaksi() {
    const catFilter = $('txCategoryFilter');
    catFilter.innerHTML = '<option value="all">Semua kategori</option>' +
      state.categories.map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.icon + ' ' + c.name)}</option>`).join('');
    catFilter.value = state.categories.some((c) => c.id === ui.filterCat) ? ui.filterCat : 'all';
    if (catFilter.value === 'all') ui.filterCat = 'all';

    const accFilter = $('txAccountFilter');
    accFilter.innerHTML = '<option value="all">Semua dompet</option>' +
      state.accounts.map((a) => `<option value="${escapeHtml(a.id)}">${escapeHtml(a.name)}</option>`).join('');
    accFilter.value = state.accounts.some((a) => a.id === ui.filterAccount) ? ui.filterAccount : 'all';

    const list = filteredTransactions();
    const income = M.typeTotal(list, 'income');
    const expense = M.typeTotal(list, 'expense');
    const moved = M.typeTotal(list, TRANSFER);
    $('txSummary').innerHTML = `
      <div class="chip"><span class="chip-label">Transaksi tampil</span><span class="chip-value">${list.length}</span></div>
      <div class="chip income"><span class="chip-label">Pemasukan</span><span class="chip-value">${escapeHtml(money(income))}</span></div>
      <div class="chip expense"><span class="chip-label">Pengeluaran</span><span class="chip-value">${escapeHtml(money(expense))}</span></div>
      <div class="chip"><span class="chip-label">Net</span><span class="chip-value">${escapeHtml(moneySigned(income - expense))}</span></div>
      ${moved > 0 ? `<div class="chip"><span class="chip-label">Dipindah (transfer)</span><span class="chip-value">${escapeHtml(money(moved))}</span></div>` : ''}`;

    const el = $('txList');
    if (!list.length) {
      el.innerHTML = '<div class="empty-note">Belum ada transaksi pada filter ini. Tekan <kbd>N</kbd> atau “Tambah transaksi” untuk mulai mencatat.</div>';
      return;
    }

    let html = '';
    let currentDate = '';
    list.forEach((t) => {
      if (t.date !== currentDate) {
        currentDate = t.date;
        const dayList = list.filter((x) => x.date === currentDate);
        const dayNet = M.typeTotal(dayList, 'income') - M.typeTotal(dayList, 'expense');
        html += `<div class="tx-group-label"><span>${escapeHtml(dateLabel(currentDate))}</span><span class="tx-group-net ${dayNet >= 0 ? 'pos' : 'neg'}">${escapeHtml(moneySigned(dayNet))}</span></div>`;
      }
      html += transactionRow(t);
    });
    el.innerHTML = html;
  }

  /* ---------------- budget ---------------- */
  function renderBudget() {
    const s = statsFor(ui.month);
    $('rolloverToggle').checked = Boolean(state.settings.rollover);

    const explicit = state.budgets[ui.month] && Object.keys(state.budgets[ui.month]).length;
    const limits = state.settings.budgetLimits || {};
    $('weeklyLimit').value = limits.weeklyLimit || '';
    $('dailyLimit').value = limits.dailyLimit || '';
    $('adaptiveDaily').checked = Boolean(limits.adaptiveDaily);
    const limitStats = M.advancedBudgetLimits(state.transactions, ui.month, { ...limits, income: s.mIncome, savingTarget: limits.savingTarget || 0.2 });
    $('budgetLimitsSummary').textContent = `Rata-rata ${money(limitStats.dailyAverage)}/hari · ${Object.keys(limitStats.wallet).length} dompet aktif${limitStats.overDaily ? ' · melewati batas harian' : ''}`;
    $('budgetSummary').innerHTML = `
      <div class="chip"><span class="chip-label">Total budget</span><span class="chip-value">${escapeHtml(money(s.totalBudget))}</span></div>
      <div class="chip expense"><span class="chip-label">Terpakai bulan ini</span><span class="chip-value">${escapeHtml(money(s.mExpense))}</span></div>
      <div class="chip income"><span class="chip-label">Sisa tersedia</span><span class="chip-value">${escapeHtml(moneySigned(s.remaining))}</span></div>
      ${s.budgetCarry > 0 ? `<div class="chip"><span class="chip-label">Sisa dibawa</span><span class="chip-value">${escapeHtml(money(s.budgetCarry))}</span></div>` : ''}`;

    const el = $('budgetList');
    if (!s.budgetRows.length) {
      el.innerHTML = '<div class="empty-note">Belum ada kategori pengeluaran. Tambahkan di Pengaturan.</div>';
      return;
    }

    const monthHint = explicit
      ? `<p class="budget-month-note">Budget ${escapeHtml(monthLabel(ui.month))} diatur khusus.</p>`
      : '';

    el.innerHTML = monthHint + s.budgetRows.map((row) => {
      const c = row.category;
      const status = row.status;
      const cardCls = status === 'over' ? 'over' : status === 'warn' ? 'warn' : '';
      const width = Math.max(0, Math.min(100, row.pct));
      const barCls = status === 'over' ? 'over' : status === 'warn' ? 'warn' : '';
      const label = row.effective <= 0 ? 'Atur budget' : status === 'over' ? 'Over' : status === 'warn' ? 'Hampir' : 'Aman';
      const statusCls = status === 'none' ? '' : status;
      const inputValue = explicit && state.budgets[ui.month] && state.budgets[ui.month][c.id] != null
        ? state.budgets[ui.month][c.id] : '';
      return `<article class="budget-item ${cardCls}" data-cat="${escapeHtml(c.id)}">
        <div class="bi-head">
          <div class="bi-icon" style="background:${c.color}22">${escapeHtml(c.icon)}</div>
          <div class="bi-name">${escapeHtml(c.name)}</div>
          <span class="bi-status ${statusCls}">${label}</span>
        </div>
        <div class="bi-numbers"><span>Terpakai <strong>${escapeHtml(money(row.spent))}</strong></span><span>${row.effective > 0 ? `dari ${escapeHtml(money(row.effective))}` : 'belum diatur'}</span></div>
        <div class="bar"><span class="${barCls}" style="width:${width.toFixed(1)}%"></span></div>
        ${row.rollover > 0 ? `<div class="bi-rollover">+ ${escapeHtml(money(row.rollover))} sisa bulan lalu</div>` : ''}
        <div class="bi-budget-input">
          <label for="budget-${escapeHtml(c.id)}">Budget ${escapeHtml(monthLabel(ui.month))} (Rp)</label>
          <input id="budget-${escapeHtml(c.id)}" type="number" min="0" step="50000" data-budget="${escapeHtml(c.id)}" value="${inputValue}" placeholder="${row.base || 0}">
        </div>
      </article>`;
    }).join('');
  }

  /* ---------------- dompet & recurring ---------------- */
  const ACCOUNT_TYPE_LABEL = { cash: 'Tunai', bank: 'Bank', ewallet: 'E-wallet', credit: 'Kartu kredit' };

  function renderDompet() {
    const list = M.accountBalances(state.accounts, state.transactions);
    const grid = $('walletGrid');
    if (!list.length) {
      grid.innerHTML = '<div class="empty-note">Belum ada dompet.</div>';
    } else {
      grid.innerHTML = list.map((a) => `
        <article class="wallet-card" data-account="${escapeHtml(a.id)}">
          <div class="wc-head">
            <span class="wc-icon" style="background:${a.color}22">${escapeHtml(a.icon)}</span>
            <span class="wc-title">
              <strong>${escapeHtml(a.name)}</strong>
              <small>${escapeHtml(ACCOUNT_TYPE_LABEL[a.type] || 'Tunai')} · ${a.txCount} transaksi</small>
            </span>
          </div>
          <div class="wc-balance ${a.balance < 0 ? 'neg' : ''}">${escapeHtml(money(a.balance))}</div>
          <div class="wc-sub">Saldo awal ${escapeHtml(money(a.openingBalance))}</div>
          <div class="wc-actions">
            <button class="button button-quiet" type="button" data-acc-act="edit" data-id="${escapeHtml(a.id)}">Ubah</button>
            <button class="button button-danger" type="button" data-acc-act="delete" data-id="${escapeHtml(a.id)}">Hapus</button>
          </div>
        </article>`).join('');
    }
    renderRecurring();
  }

  function renderRecurring() {
    const el = $('recurringList');
    $('recurringHint').textContent = state.recurring.length ? `${state.recurring.length} jadwal` : 'Belum ada jadwal';
    if (!state.recurring.length) {
      el.innerHTML = '<div class="empty-note">Belum ada transaksi berulang. Tambahkan gaji, langganan, atau cicilan agar tercatat otomatis.</div>';
      return;
    }
    el.innerHTML = state.recurring.map((r) => {
      const c = lookup.cat(r.categoryId);
      const next = r.active ? M.nextDueDate(r) : null;
      return `<article class="recurring-item${r.active ? '' : ' inactive'}" data-recurring="${escapeHtml(r.id)}">
        <span class="rc-icon" style="background:${c ? c.color : '#147d70'}22">${escapeHtml(r.type === 'income' ? '💰' : '🔁')}</span>
        <span class="rc-body">
          <strong>${escapeHtml(r.title)}</strong>
          <small>${escapeHtml(r.type === 'income' ? 'Masuk' : 'Keluar')} · ${escapeHtml(money(r.amount))} · tiap tanggal ${r.day} · ${escapeHtml(lookup.accName(r.accountId))}</small>
          <small class="rc-next">${r.active ? `Berikutnya ${escapeHtml(dateLabel(next))}` : 'Nonaktif'}</small>
        </span>
        <span class="rc-actions">
          <label class="switch tiny" title="Aktif / nonaktif">
            <input type="checkbox" data-rc-toggle="${escapeHtml(r.id)}" ${r.active ? 'checked' : ''}>
            <span></span>
          </label>
          <button class="icon-button small" type="button" data-rc-act="edit" data-id="${escapeHtml(r.id)}" aria-label="Ubah jadwal"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Z"/></svg></button>
          <button class="icon-button small" type="button" data-rc-act="delete" data-id="${escapeHtml(r.id)}" aria-label="Hapus jadwal"><svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg></button>
        </span>
      </article>`;
    }).join('');
  }

  /* ---------------- laporan ---------------- */
  function reportDefaults() {
    const now = new Date();
    const first = new Date(now.getFullYear(), now.getMonth(), 1);
    return { from: RD.toISO(first), to: todayISO() };
  }

  function ensureReportRange() {
    if (!ui.reportFrom || !ui.reportTo) {
      const d = reportDefaults();
      ui.reportFrom = d.from;
      ui.reportTo = d.to;
    }
    $('reportFrom').value = ui.reportFrom;
    $('reportTo').value = ui.reportTo;
  }

  function renderLaporan() {
    ensureReportRange();
    const from = ui.reportFrom;
    const to = ui.reportTo;
    const summary = M.rangeSummary(state.transactions, state.accounts, from, to);
    $('reportRange').textContent = `${dateLabel(from)} – ${dateLabel(to)}`;

    $('reportSummary').innerHTML = `
      <div class="chip"><span class="chip-label">Pemasukan</span><span class="chip-value income">${escapeHtml(money(summary.income))}</span></div>
      <div class="chip"><span class="chip-label">Pengeluaran</span><span class="chip-value expense">${escapeHtml(money(summary.expense))}</span></div>
      <div class="chip"><span class="chip-label">Selisih</span><span class="chip-value">${escapeHtml(moneySigned(summary.net))}</span></div>
      <div class="chip"><span class="chip-label">Rata-rata/bulan</span><span class="chip-value">${escapeHtml(money(summary.avgMonthlyExpense))}</span></div>`;

    const tbody = $('reportTable').querySelector('tbody');
    tbody.innerHTML = summary.months.map((m) => `
      <tr>
        <th scope="row">${escapeHtml(monthLabel(m.key))}</th>
        <td class="num">${escapeHtml(money(m.income))}</td>
        <td class="num">${escapeHtml(money(m.expense))}</td>
        <td class="num ${m.income - m.expense < 0 ? 'neg' : ''}">${escapeHtml(moneySigned(m.income - m.expense))}</td>
        <td class="num">${m.count}</td>
      </tr>`).join('') || '<tr><td colspan="5" class="empty-note">Tidak ada transaksi pada rentang ini.</td></tr>';

    $('reportWallets').innerHTML = summary.balances.map((a) => `
      <li class="wallet-pill static">
        <span class="wp-icon" style="background:${a.color}22">${escapeHtml(a.icon)}</span>
        <span class="wp-body"><span class="wp-name">${escapeHtml(a.name)}</span><span class="wp-value">${escapeHtml(money(a.balance))}</span></span>
      </li>`).join('');
  }

  /* ---------------- pengaturan ---------------- */
  function renderGoals() {
    const el = $('goalList');
    el.innerHTML = state.goals.length ? state.goals.map((g) => { const pct = g.target > 0 ? Math.min(100, g.saved / g.target * 100) : 0; return `<article class="budget-item"><div class="bi-head"><strong>${escapeHtml(g.title)}</strong><span>${escapeHtml(money(g.saved))} / ${escapeHtml(money(g.target))}</span></div><div class="bar"><span style="width:${pct}%"></span></div><small>${Math.round(pct)}%${g.deadline ? ` · ${escapeHtml(dateLabel(g.deadline))}` : ''}</small><div class="wc-actions"><button class="button button-quiet" data-goal-act="edit" data-id="${escapeHtml(g.id)}">Ubah</button><button class="button button-danger" data-goal-act="delete" data-id="${escapeHtml(g.id)}">Hapus</button></div></article>`; }).join('') : '<div class="empty-note">Belum ada tujuan.</div>';
  }

  function renderSettings() {
    $('categoryCount').textContent = `${state.categories.length} kategori`;
    $('categoryList').innerHTML = state.categories.map((c) => `
      <div class="category-row" data-cat="${escapeHtml(c.id)}">
        <div class="cr-icon" style="background:${c.color}22">${escapeHtml(c.icon)}</div>
        <span class="cr-name">${escapeHtml(c.name)}</span>
        ${c.monthlyBudget > 0 ? `<span class="cr-budget">${escapeHtml(money(c.monthlyBudget))}</span>` : ''}
        <span class="cr-type ${c.type}">${c.type === 'income' ? 'Pemasukan' : 'Pengeluaran'}</span>
        <button class="cr-del" type="button" data-act="delcat" title="Hapus kategori" aria-label="Hapus kategori ${escapeHtml(c.name)}"><svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg></button>
      </div>`).join('');
    const themeName = state.settings.theme === 'auto' ? 'ikuti sistem' : state.settings.theme === 'dark' ? 'gelap' : 'terang';
    $('themeBtnText').textContent = `Tema: ${themeName}`;
  }

  /* ---------------- render all ---------------- */
  function render() {
    $('monthLabel').textContent = monthLabel(ui.month);
    renderDashboard();
    renderTransaksi();
    renderBudget();
    renderDompet();
    renderLaporan();
    renderGoals();
    renderSettings();
  }

  /* ---------------- modal infra ---------------- */
  let openModalId = null;
  let scrollLockY = 0;

  function isModalOpen() { return Boolean(openModalId); }

  function showModal(id) {
    if (!isModalOpen()) {
      ui.lastFocus = document.activeElement;
      scrollLockY = window.scrollY;
      document.body.style.position = 'fixed';
      document.body.style.top = `-${scrollLockY}px`;
      document.body.style.width = '100%';
    }
    if (openModalId && openModalId !== id) hideModal(openModalId, true);
    openModalId = id;
    $('modalBackdrop').hidden = false;
    $(id).hidden = false;
    const first = $(id).querySelector('input:not([type=hidden]), select, textarea, button');
    if (first) setTimeout(() => { try { first.focus({ preventScroll: true }); } catch { first.focus(); } }, 40);
  }

  function hideModal(id, keepBodyLock) {
    const target = id || openModalId;
    if (!target) return;
    $(target).hidden = true;
    if (!keepBodyLock) {
      $('modalBackdrop').hidden = true;
      document.body.style.position = '';
      document.body.style.top = '';
      document.body.style.width = '';
      window.scrollTo(0, scrollLockY);
      openModalId = null;
      if (ui.lastFocus && typeof ui.lastFocus.focus === 'function') {
        try { ui.lastFocus.focus({ preventScroll: true }); } catch { /* diabaikan */ }
      }
      ui.lastFocus = null;
    }
  }

  function closeAllModals() { hideModal(); }

  function trapFocus(event) {
    if (event.key !== 'Tab' || !openModalId) return;
    const modal = $(openModalId);
    const focusables = $$('input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])', modal)
      .filter((el) => el.offsetParent !== null || el === document.activeElement);
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function setFormError(id, message) {
    const el = $(id);
    if (!el) return;
    el.textContent = message || '';
    el.hidden = !message;
  }

  /* ---------------- modal: transaksi ---------------- */
  function setModalType(type) {
    ui.modalType = ['income', TRANSFER].includes(type) ? type : 'expense';
    $$('#txTypeToggle button').forEach((b) => {
      const active = b.dataset.type === ui.modalType;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', String(active));
    });
    $('txCategoryField').hidden = ui.modalType === TRANSFER;
    $('txToAccountField').hidden = ui.modalType !== TRANSFER;
    $('txAccountLabel').textContent = ui.modalType === TRANSFER ? 'Dari dompet' : 'Dompet';
    if (ui.modalType !== TRANSFER) populateModalCategories(ui.modalType);
  }

  function fillAccountSelect(select, selectedId) {
    select.innerHTML = state.accounts.map((a) =>
      `<option value="${escapeHtml(a.id)}">${escapeHtml(a.icon + ' ' + a.name)}</option>`).join('');
    if (selectedId && state.accounts.some((a) => a.id === selectedId)) select.value = selectedId;
  }

  function populateModalCategories(type, selectedId) {
    const select = $('txCategory');
    const options = state.categories.filter((c) => c.type === type);
    const fallback = options.length ? options : state.categories;
    select.innerHTML = fallback.map((c) =>
      `<option value="${escapeHtml(c.id)}">${escapeHtml(c.icon + ' ' + c.name)}</option>`).join('');
    if (selectedId && fallback.some((c) => c.id === selectedId)) select.value = selectedId;
  }

  function openTxModal(tx) {
    $('txForm').reset();
    setFormError('txFormError', '');
    $('txId').value = '';
    fillAccountSelect($('txAccount'), tx ? tx.accountId : (state.accounts[0] && state.accounts[0].id));
    fillAccountSelect($('txToAccount'), tx && tx.toAccountId ? tx.toAccountId : null);

    if (tx) {
      ui.modalType = tx.type;
      $('txId').value = tx.id;
      $('txTitle').value = tx.title;
      $('txAmount').value = tx.amount;
      $('txDate').value = tx.date;
      $('txNote').value = tx.note || '';
      $('txTags').value = (tx.tags || []).join(', ');
      $('txReceipt').value = '';
      $('txModalTitle').textContent = 'Ubah transaksi';
      if (tx.accountId) $('txAccount').value = tx.accountId;
      if (tx.toAccountId) $('txToAccount').value = tx.toAccountId;
    } else {
      ui.modalType = 'expense';
      $('txDate').value = dateForMonth(ui.month);
      $('txTags').value = '';
      $('txReceipt').value = '';
      $('txModalTitle').textContent = 'Tambah transaksi';
    }
    setModalType(ui.modalType);
    if (tx && tx.categoryId) populateModalCategories(ui.modalType, tx.categoryId);
    showModal('txModal');
  }

  async   async function saveTransaction(event) {
    if (event) event.preventDefault();
    const id = $('txId').value;
    const title = $('txTitle').value.trim();
    const amount = num($('txAmount').value);
    const date = $('txDate').value;
    const note = $('txNote').value.trim();
    const tags = $('txTags').value.split(',').map((tag) => tag.trim().toLowerCase()).filter(Boolean);
    const accountId = $('txAccount').value || null;

    if (!title) { setFormError('txFormError', 'Isi keterangan transaksi dulu.'); $('txTitle').focus(); return; }
    if (!isValidISODate(date)) { setFormError('txFormError', 'Pilih tanggal transaksi yang valid.'); $('txDate').focus(); return; }
    if (amount <= 0) { setFormError('txFormError', 'Nominal harus lebih dari 0.'); $('txAmount').focus(); return; }
    if (!accountId) { setFormError('txFormError', 'Pilih dompet untuk transaksi ini.'); return; }

    let categoryId = null;
    let toAccountId = null;
    if (ui.modalType === TRANSFER) {
      toAccountId = $('txToAccount').value || null;
      if (!toAccountId) { setFormError('txFormError', 'Pilih dompet tujuan.'); return; }
      if (toAccountId === accountId) { setFormError('txFormError', 'Dompet asal dan tujuan tidak boleh sama.'); return; }
    } else {
      categoryId = $('txCategory').value || null;
    }

    setFormError('txFormError', '');
    const existing = id ? state.transactions.find((t) => t.id === id) : null;
    const receiptFile = $('txReceipt').files && $('txReceipt').files[0];
    const record = { id: id || uid('tx'), type: ui.modalType, title, amount, date, categoryId, accountId, note, tags };
    if (existing && existing.attachment) record.attachment = existing.attachment;
    if (receiptFile) { record.attachment = { id: uid('receipt'), name: receiptFile.name, type: receiptFile.type, size: receiptFile.size }; try { await receiptDB.put({ ...record.attachment, transactionId: record.id, blob: receiptFile }); } catch { toast('Lampiran tidak dapat disimpan lokal.'); } }
    if (toAccountId) record.toAccountId = toAccountId;
    S.upsertTransaction(record);
    ui.month = monthKeyFromDate(date);
    hideModal('txModal');
    render();
    toast(id ? 'Transaksi diperbarui.' : 'Transaksi ditambahkan.', id ? null : {
      label: 'Urungkan',
      run: () => {
        const snap = S.removeTransaction(record.id);
        if (snap) { render(); toast('Transaksi dibatalkan.'); }
      }
    });
  }

  function openSplitModal(tx) {
    if (!tx || tx.type === TRANSFER) return toast('Transfer tidak dapat dibagi.');
    $('splitTxId').value = tx.id;
    $('splitTotalHint').textContent = `Total transaksi: ${money(tx.amount)}`;
    $('splitFormError').hidden = true;
    $('splitParts').innerHTML = '';
    addSplitPart(tx.amount, tx.categoryId, tx.title);
    addSplitPart(0, tx.categoryId, tx.title);
    showModal('splitModal');
  }
  function addSplitPart(amount, categoryId, title) {
    const row = document.createElement('div'); row.className = 'field-row split-part';
    row.innerHTML = `<div class="field"><label>Nominal</label><input type="number" min="0" step="1" data-split-amount value="${amount || ''}"></div><div class="field"><label>Kategori</label><select data-split-category>${state.categories.filter((c) => c.type === 'expense').map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.icon + ' ' + c.name)}</option>`).join('')}</select></div><div class="field"><label>Keterangan</label><input data-split-title value="${escapeHtml(title || '')}"></div><button type="button" class="button button-danger" data-remove-split>Hapus</button>`;
    $('splitParts').appendChild(row); if (categoryId) row.querySelector('[data-split-category]').value = categoryId;
  }
  function saveSplit(e) {
    e.preventDefault(); const tx = state.transactions.find((t) => t.id === $('splitTxId').value); const rows = $$('.split-part');
    const parts = rows.map((row) => ({ amount: num(row.querySelector('[data-split-amount]').value), categoryId: row.querySelector('[data-split-category]').value, title: row.querySelector('[data-split-title]').value.trim() }));
    if (parts.length < 2 || Math.abs(parts.reduce((s, p) => s + p.amount, 0) - tx.amount) > 0.001) { $('splitFormError').textContent = `Jumlah bagian harus sama dengan ${money(tx.amount)}.`; $('splitFormError').hidden = false; return; }
    if (!S.splitTransaction(tx.id, parts).length) return;
    hideModal('splitModal'); render(); toast('Transaksi berhasil dibagi.');
  }

  function deleteTransaction(id) {
    const tx = state.transactions.find((t) => t.id === id);
    if (!tx) return;
    const snapshot = S.removeTransaction(id);
    render();
    toast(`“${tx.title || 'Transaksi'}” dihapus.`, {
      label: 'Urungkan',
      run: () => {
        if (S.restoreTransaction(snapshot)) {
          render();
          toast('Transaksi dikembalikan.');
        }
      }
    });
  }

  /* ---------------- modal: dompet ---------------- */
  function openAccountModal(account) {
    $('accountForm').reset();
    setFormError('accountFormError', '');
    $('accountId').value = '';
    if (account) {
      $('accountId').value = account.id;
      $('accountName').value = account.name;
      $('accountType').value = account.type;
      $('accountOpening').value = account.openingBalance || '';
      $('accountColor').value = /^#[0-9a-fA-F]{6}$/.test(account.color) ? account.color : '#147d70';
      $('accountIcon').value = account.icon || '💳';
      $('accountModalTitle').textContent = 'Ubah dompet';
    } else {
      $('accountColor').value = '#147d70';
      $('accountIcon').value = '💳';
      $('accountModalTitle').textContent = 'Tambah dompet';
    }
    showModal('accountModal');
  }

  function saveAccount(event) {
    event.preventDefault();
    const id = $('accountId').value;
    const name = $('accountName').value.trim();
    const type = ['cash', 'bank', 'ewallet', 'credit'].includes($('accountType').value) ? $('accountType').value : 'cash';
    const openingBalance = num($('accountOpening').value);
    const color = /^#[0-9a-fA-F]{6}$/.test($('accountColor').value) ? $('accountColor').value : '#147d70';
    const icon = ($('accountIcon').value.trim() || '💳').slice(0, 2);

    if (!name) { setFormError('accountFormError', 'Nama dompet tidak boleh kosong.'); $('accountName').focus(); return; }
    const dup = state.accounts.some((a) => a.name.toLowerCase() === name.toLowerCase() && a.id !== id);
    if (dup) { setFormError('accountFormError', 'Nama dompet itu sudah ada.'); return; }

    if (id) S.updateAccount(id, { name, type, openingBalance, color, icon });
    else S.addAccount({ id: uid('acc'), name, type, openingBalance, color, icon });

    hideModal('accountModal');
    render();
    toast(id ? 'Dompet diperbarui.' : 'Dompet ditambahkan.');
  }

  function deleteAccount(id) {
    const result = S.removeAccount(id);
    if (!result) return;
    if (result.blocked) {
      if (result.last) toast('Minimal harus ada satu dompet.');
      else toast(`Tidak bisa dihapus: dompet dipakai ${result.used} transaksi. Pindahkan dulu transaksinya.`);
      return;
    }
    if (ui.filterAccount === id) ui.filterAccount = 'all';
    render();
    toast(`Dompet “${result.account.name}” dihapus.`);
  }

  /* ---------------- modal: recurring ---------------- */
  function openRecurringModal(rule) {
    $('recurringForm').reset();
    setFormError('recurringFormError', '');
    $('recurringId').value = '';
    fillAccountSelect($('recurringAccount'), rule ? rule.accountId : (state.accounts[0] && state.accounts[0].id));
    $('recurringDay').value = rule ? rule.day : 1;
    $('recurringActive').checked = rule ? rule.active : true;
    if (rule) {
      $('recurringId').value = rule.id;
      $('recurringTitle').value = rule.title;
      $('recurringAmount').value = rule.amount;
      $('recurringModalTitle').textContent = 'Ubah jadwal berulang';
    } else {
      $('recurringModalTitle').textContent = 'Tambah jadwal berulang';
    }
    setRecurringType(rule ? rule.type : 'expense');
    if (rule && rule.categoryId) {
      const sel = $('recurringCategory');
      if (Array.from(sel.options).some((o) => o.value === rule.categoryId)) sel.value = rule.categoryId;
    }
    showModal('recurringModal');
  }

  function setRecurringType(type) {
    $$('#recurringTypeToggle button').forEach((b) => {
      const active = b.dataset.type === type;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', String(active));
    });
    const options = state.categories.filter((c) => c.type === type);
    $('recurringCategory').innerHTML = (options.length ? options : state.categories)
      .map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.icon + ' ' + c.name)}</option>`).join('');
  }

  function saveRecurring(event) {
    event.preventDefault();
    const id = $('recurringId').value;
    const title = $('recurringTitle').value.trim();
    const amount = num($('recurringAmount').value);
    const day = num($('recurringDay').value);
    const accountId = $('recurringAccount').value || null;
    const categoryId = $('recurringCategory').value || null;
    const activeBtn = document.querySelector('#recurringTypeToggle button.active');
    const type = activeBtn && activeBtn.dataset.type === 'income' ? 'income' : 'expense';

    if (!title) { setFormError('recurringFormError', 'Isi keterangan jadwal.'); $('recurringTitle').focus(); return; }
    if (!(amount > 0)) { setFormError('recurringFormError', 'Nominal harus lebih dari 0.'); $('recurringAmount').focus(); return; }
    if (!(day >= 1 && day <= 28)) { setFormError('recurringFormError', 'Tanggal harus antara 1 dan 28.'); $('recurringDay').focus(); return; }

    const existing = id ? state.recurring.find((r) => r.id === id) : null;
    const rule = {
      id: id || uid('rec'), title, amount, type, categoryId, accountId, note: '',
      day, active: $('recurringActive').checked,
      lastRun: existing ? existing.lastRun : null
    };
    S.upsertRecurring(rule);

    let generated = 0;
    if (rule.active) {
      const result = S.runRecurring(todayISO());
      generated = result.created.length;
    }

    hideModal('recurringModal');
    render();
    toast(generated > 0
      ? `Jadwal disimpan · ${generated} transaksi dibuat otomatis.`
      : 'Jadwal berulang disimpan.');
  }

  function deleteRecurring(id) {
    const rule = state.recurring.find((r) => r.id === id);
    if (!rule) return;
    S.removeRecurring(id);
    render();
    toast(`Jadwal “${rule.title}” dihapus.`, {
      label: 'Urungkan',
      run: () => { S.upsertRecurring(rule); render(); toast('Jadwal dikembalikan.'); }
    });
  }

  function openGoalModal(goal) { $('goalForm').reset(); $('goalId').value = goal ? goal.id : ''; if (goal) { $('goalTitle').value = goal.title; $('goalTarget').value = goal.target; $('goalSaved').value = goal.saved; $('goalDeadline').value = goal.deadline || ''; } showModal('goalModal'); }
  function saveGoal(e) { e.preventDefault(); const title = $('goalTitle').value.trim(); const target = num($('goalTarget').value); if (!title || target <= 0) return toast('Isi nama dan target tujuan.'); S.upsertGoal({ id: $('goalId').value || uid('goal'), title, target, saved: num($('goalSaved').value), deadline: $('goalDeadline').value || null, active: true }); hideModal('goalModal'); render(); toast('Tujuan disimpan.'); }
  function openReconcileModal() { fillAccountSelect($('reconcileAccount'), state.accounts[0] && state.accounts[0].id); $('reconcileBalance').value = ''; showModal('reconcileModal'); }
  function saveReconciliation(e) { e.preventDefault(); const adjustment = S.reconcileAccount($('reconcileAccount').value, num($('reconcileBalance').value), $('txDate') ? todayISO() : todayISO()); hideModal('reconcileModal'); render(); toast(adjustment ? 'Penyesuaian saldo dibuat.' : 'Saldo sudah sesuai.'); }
  function requestNotifications() { if (!('Notification' in window)) return toast('Browser tidak mendukung notifikasi.'); Notification.requestPermission().then((p) => toast(p === 'granted' ? 'Notifikasi aktif.' : 'Izin notifikasi ditolak.')); }
  function notifyRecurring() { if (!('Notification' in window) || Notification.permission !== 'granted') return; state.recurring.filter((r) => r.active && M.nextDueDate(r) === todayISO()).forEach((r) => new Notification('RuangDompet', { body: `${r.title} jatuh tempo hari ini (${money(r.amount)}).` })); }

  /* ---------------- base64 ---------------- */
  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /* ---------------- export ---------------- */
  async function encryptedExport() {
    if (!crypto || !crypto.subtle) return toast('Web Crypto tidak tersedia di konteks ini.');
    const password = window.prompt('Buat password backup terenkripsi:');
    if (!password) return;
    const enc = new TextEncoder(); const salt = crypto.getRandomValues(new Uint8Array(16)); const iv = crypto.getRandomValues(new Uint8Array(12));
    const keyMaterial = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 150000, hash: 'SHA-256' }, keyMaterial, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
    const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(S.exportSnapshot())));
    const payload = { app: 'ruangdompet', encrypted: true, version: 1, salt: Array.from(salt), iv: Array.from(iv), data: Array.from(new Uint8Array(cipher)) };
    downloadBlob(new Blob([JSON.stringify(payload)], { type: 'application/json' }), `ruangdompet-encrypted-${todayISO()}.json`);
    toast('Backup terenkripsi berhasil dibuat.');
  }

  function exportJSON() {
    const payload = S.exportSnapshot();
    S.updateSettings({ lastBackupAt: new Date().toISOString() });
    downloadBlob(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }), `ruangdompet-${todayISO()}.json`);
    toast('Data diexport ke file JSON.');
  }

  function exportCSV() {
    const rows = state.transactions.slice()
      .sort((a, b) => String(a.date).localeCompare(String(b.date)))
      .map((t) => [
        t.date,
        t.type === 'income' ? 'Pemasukan' : t.type === 'expense' ? 'Pengeluaran' : 'Transfer',
        t.title,
        lookup.catName(t.categoryId),
        lookup.accName(t.accountId),
        t.type === TRANSFER ? lookup.accName(t.toAccountId) : '',
        num(t.amount),
        t.note
      ]);
    const csv = CSV.buildCSV(
      ['Tanggal', 'Jenis', 'Keterangan', 'Kategori', 'Dompet', 'Dompet Tujuan', 'Nominal', 'Catatan'],
      rows
    );
    downloadBlob(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }), `ruangdompet-${todayISO()}.csv`);
    toast('Data diexport ke CSV.');
  }

  function exportExcel() {
    const txs = state.transactions.slice().sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.title.localeCompare(b.title));
    const months = [...new Set(txs.map((t) => monthKeyFromDate(t.date)))].sort();
    const monthRows = months.map((key) => {
      const list = M.monthTransactions(txs, key);
      const income = M.typeTotal(list, 'income');
      const expense = M.typeTotal(list, 'expense');
      return [monthLabel(key), key, income, expense, income - expense, list.length];
    });
    const categoryTotals = new Map();
    txs.forEach((t) => {
      if (t.type === TRANSFER) return;
      const name = lookup.catName(t.categoryId);
      const key = `${t.type}\u0000${name}`;
      categoryTotals.set(key, (categoryTotals.get(key) || 0) + num(t.amount));
    });
    const categoryRows = [...categoryTotals.entries()].sort((a, b) => a[0].localeCompare(b[0], 'id'))
      .map(([key, amount]) => { const [type, name] = key.split('\u0000'); return [type === 'income' ? 'Pemasukan' : 'Pengeluaran', name, amount]; });
    const txRows = txs.map((t) => [
      t.date,
      t.type === 'income' ? 'Pemasukan' : t.type === 'expense' ? 'Pengeluaran' : 'Transfer',
      t.title,
      t.type === TRANSFER ? '—' : lookup.catName(t.categoryId),
      lookup.accName(t.accountId),
      t.type === TRANSFER ? lookup.accName(t.toAccountId) : '',
      num(t.amount),
      t.note
    ]);
    const accountRows = M.accountBalances(state.accounts, state.transactions)
      .map((a) => [a.name, ACCOUNT_TYPE_LABEL[a.type] || 'Tunai', num(a.openingBalance), a.balance]);

    const blob = XLSX.buildWorkbook([
      {
        name: 'Ringkasan Bulanan',
        rows: [['Ringkasan Arus Kas'], ['Dibuat pada', todayISO()], [],
          ['Bulan', 'Periode', 'Total Pemasukan (Rp)', 'Total Pengeluaran (Rp)', 'Selisih (Rp)', 'Jumlah Transaksi'],
          ...monthRows]
      },
      {
        name: 'Daftar Transaksi',
        rows: [['Daftar Transaksi'],
          ['Tanggal memakai format YYYY-MM-DD. Nominal dalam Rupiah dan tersimpan sebagai angka.'], [],
          ['Tanggal', 'Jenis', 'Deskripsi', 'Kategori', 'Dompet', 'Tujuan Transfer', 'Nominal (Rp)', 'Catatan'],
          ...txRows]
      },
      { name: 'Rekap Kategori', rows: [['Rekap per Kategori'], [], ['Jenis', 'Kategori', 'Total (Rp)'], ...categoryRows] },
      { name: 'Dompet', rows: [['Saldo per Dompet'], [], ['Dompet', 'Jenis', 'Saldo Awal (Rp)', 'Saldo Saat Ini (Rp)'], ...accountRows] }
    ]);
    S.updateSettings({ lastBackupAt: new Date().toISOString() });
    downloadBlob(blob, `ruangdompet-${todayISO()}.xlsx`);
    toast('File Excel berhasil dibuat.');
  }

  /* ---------------- import JSON ---------------- */
  function importJSON(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      let data;
      try {
        data = JSON.parse(String(reader.result));
        if (data && data.encrypted) {
          const password = window.prompt('Masukkan password backup terenkripsi:');
          if (!password) return;
          const enc = new TextEncoder(); const dec = new TextDecoder();
          const material = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
          const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: new Uint8Array(data.salt), iterations: 150000, hash: 'SHA-256' }, material, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
          const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(data.iv) }, key, new Uint8Array(data.data));
          data = JSON.parse(dec.decode(plain));
        }
      } catch {
        toast('Gagal membaca atau membuka backup JSON.');
        return;
      }
      try {
        const counts = S.importSnapshot(data);
        applyTheme();
        render();
        toast(`Data diimpor: ${counts.transactions} transaksi, ${counts.accounts} dompet, ${counts.categories} kategori.`);
      } catch {
        toast('File tidak valid atau bukan backup RuangDompet.');
      }
    };
    reader.onerror = () => toast('Gagal membaca file.');
    reader.readAsText(file);
  }

  /* ---------------- import CSV ---------------- */
  const CSV_MAX_PREVIEW = 8;

  function openCsvModal(file) {
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      const rows = CSV.parseCSV(text, null);
      if (!rows.length) { toast('File CSV kosong atau tidak terbaca.'); return; }

      const headerIndex = CSV.detectHeader(rows);
      ui.csv = { fileName: file.name, rawText: text, rows, headerIndex, mapping: null, parsed: null };
      $('csvFileName').textContent = `${file.name} · ${rows.length} baris`;
      $('csvDelimiter').value = 'auto';
      $('csvError').hidden = true;

      fillAccountSelect($('csvAccount'), state.accounts[0] && state.accounts[0].id);
      $('csvCategory').innerHTML = '<option value="">(tanpa kategori)</option>' +
        state.categories.map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.icon + ' ' + c.name)}</option>`).join('');

      refreshCsvPreview();
      showModal('csvModal');
    };
    reader.onerror = () => toast('Gagal membaca file.');
    reader.readAsText(file);
  }

  // Mengambil ulang baris dengan pemisah terpilih.
  function csvRowsForCurrentDelimiter() {
    if (!ui.csv) return [];
    const choice = $('csvDelimiter').value;
    if (!choice || choice === 'auto') return ui.csv.rows;
    const delimiter = choice === 'tab' ? '\t' : choice;
    return CSV.parseCSV(ui.csv.rawText, delimiter);
  }

  function refreshCsvPreview() {
    if (!ui.csv) return;
    const rows = csvRowsForCurrentDelimiter();
    const detected = CSV.detectHeader(rows);
    const headerIndex = detected >= 0 ? detected : (rows.length > 1 ? 0 : -1);
    const mapping = CSV.mapColumns(headerIndex >= 0 ? rows[headerIndex] : []);
    const opts = {
      startIndex: headerIndex >= 0 ? headerIndex + 1 : 0,
      accountId: $('csvAccount').value || null,
      categoryId: $('csvCategory').value || null
    };
    const result = CSV.rowsToTransactions(rows, { ...mapping, headerIndex: headerIndex >= 0 ? headerIndex : -1 }, opts);
    const dedupe = CSV.dedupeAgainst(result.transactions, state.transactions);
    ui.csv.mapping = mapping;
    ui.csv.parsed = dedupe.unique;

    const missingDate = mapping.date === -1;
    const missingAmount = mapping.amount === -1 && mapping.debit === -1 && mapping.credit === -1;

    $('csvPreviewHead').innerHTML = (rows[headerIndex >= 0 ? headerIndex : 0] || [])
      .map((cell, i) => {
        const role = mapping.date === i ? 'Tanggal' : mapping.title === i ? 'Keterangan'
          : mapping.amount === i ? 'Nominal' : mapping.debit === i ? 'Debit'
            : mapping.credit === i ? 'Kredit' : mapping.type === i ? 'Jenis' : '';
        return `<th scope="col">${escapeHtml(cell)}${role ? `<em>${escapeHtml(role)}</em>` : ''}</th>`;
      }).join('');

    const startIndex = opts.startIndex;
    $('csvPreviewBody').innerHTML = rows.slice(startIndex, startIndex + CSV_MAX_PREVIEW).map((row) =>
      `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`).join('');

    const parts = [
      `${dedupe.unique.length} siap diimpor`,
      dedupe.duplicates ? `${dedupe.duplicates} duplikat dilewati` : '',
      result.skipped.length ? `${result.skipped.length} baris tidak valid` : ''
    ].filter(Boolean);
    $('csvStats').textContent = parts.join(' · ');

    if (missingDate || missingAmount) {
      setFormError('csvError', 'Kolom tanggal atau nominal tidak terdeteksi. Pastikan judul kolom berisi “Tanggal” dan “Nominal”/“Debit”/“Kredit”.');
      $('csvConfirmBtn').disabled = true;
    } else {
      setFormError('csvError', '');
      $('csvConfirmBtn').disabled = !dedupe.unique.length;
    }
  }

  function confirmCsvImport() {
    if (!ui.csv || !ui.csv.parsed || !ui.csv.parsed.length) return;
    const accountId = $('csvAccount').value || null;
    const categoryId = $('csvCategory').value || null;
    if (!accountId) { setFormError('csvError', 'Pilih dompet tujuan import.'); return; }

    const items = ui.csv.parsed.map((t) => ({
      id: uid('tx'),
      type: t.type,
      title: t.title,
      amount: t.amount,
      date: t.date,
      categoryId: categoryId,
      accountId,
      note: ''
    }));
    S.addTransactions(items);
    const firstDate = items.map((t) => t.date).sort()[0];
    if (firstDate) ui.month = monthKeyFromDate(firstDate);
    hideModal('csvModal');
    ui.csv = null;
    render();
    toast(`${items.length} transaksi diimpor dari CSV.`);
  }

  /* ---------------- reset & seed ---------------- */
  function resetData() {
    if (!window.confirm('Reset semua data? Semua transaksi, dompet, kategori kustom & budget akan dihapus.')) return;
    S.resetAll();
    ui.month = monthKeyOf(new Date());
    ui.filterCat = 'all';
    ui.filterType = 'all';
    ui.filterAccount = 'all';
    ui.search = '';
    if ($('txSearch')) $('txSearch').value = '';
    render();
    toast('Semua data direset.');
  }

  function seedSample() {
    if (state.transactions.length && !window.confirm('Tambahkan data contoh ke transaksi yang sudah ada?')) return;

    if (!state.accounts.some((a) => a.id === 'acc-bca')) {
      S.addAccount({ id: 'acc-bca', name: 'BCA', color: '#2563eb', icon: '🏦', type: 'bank', openingBalance: 2500000 });
    }
    if (!state.accounts.some((a) => a.id === 'acc-gopay')) {
      S.addAccount({ id: 'acc-gopay', name: 'GoPay', color: '#16a34a', icon: '📱', type: 'ewallet', openingBalance: 150000 });
    }

    const cash = (state.accounts.find((a) => a.type === 'cash') || state.accounts[0]).id;
    const bank = state.accounts.find((a) => a.id === 'acc-bca').id;
    const wallet = state.accounts.find((a) => a.id === 'acc-gopay').id;
    const incomeCats = state.categories.filter((c) => c.type === 'income');
    const expenseCats = state.categories.filter((c) => c.type === 'expense');
    const pick = (arr, i) => (arr.length ? arr[i % arr.length].id : null);
    const salaryId = (incomeCats.find((c) => /gaji/i.test(c.name)) || incomeCats[0] || {}).id || null;
    const cur = ui.month;
    const prev = shiftMonth(cur, -1);
    const mk = (m, day) => `${m}-${pad2(day)}`;

    const sample = [
      { type: 'income', title: 'Gaji bulanan', amount: 8000000, date: mk(cur, 1), categoryId: salaryId, accountId: bank, note: 'Gaji tetap' },
      { type: 'expense', title: 'Belanja bulanan', amount: 650000, date: mk(cur, 2), categoryId: pick(expenseCats, 0), accountId: bank, note: 'Sayur & buah' },
      { type: 'transfer', title: 'Isi saldo GoPay', amount: 300000, date: mk(cur, 2), accountId: bank, toAccountId: wallet },
      { type: 'expense', title: 'Bensin', amount: 120000, date: mk(cur, 3), categoryId: pick(expenseCats, 1), accountId: cash },
      { type: 'expense', title: 'Makan siang', amount: 45000, date: mk(cur, 4), categoryId: pick(expenseCats, 0), accountId: wallet },
      { type: 'expense', title: 'Listrik & air', amount: 480000, date: mk(cur, 5), categoryId: pick(expenseCats, 2), accountId: bank },
      { type: 'expense', title: 'Nonton bioskop', amount: 90000, date: mk(cur, 6), categoryId: pick(expenseCats, 7), accountId: wallet },
      { type: 'income', title: 'Gaji bulanan', amount: 8000000, date: mk(prev, 1), categoryId: salaryId, accountId: bank },
      { type: 'expense', title: 'Belanja bulanan', amount: 700000, date: mk(prev, 2), categoryId: pick(expenseCats, 0), accountId: bank },
      { type: 'expense', title: 'Bensin', amount: 100000, date: mk(prev, 3), categoryId: pick(expenseCats, 1), accountId: cash }
    ].map((s) => ({ id: uid('tx'), note: '', ...s }));

    S.addTransactions(sample);
    ui.month = cur;
    render();
    toast('Data contoh berhasil dimuat.');
  }

  /* ---------------- view switching ---------------- */
  function switchView(view) {
    ui.view = view;
    $$('.tab').forEach((t) => {
      const active = t.dataset.view === view;
      t.classList.toggle('active', active);
      if (active) t.setAttribute('aria-current', 'page');
      else t.removeAttribute('aria-current');
    });
    $$('.bn-item').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
    $$('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${view}`));
    render();
  }

  /* ---------------- shortcuts ---------------- */
  function isTypingTarget(el) {
    if (!el) return false;
    const tag = el.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
  }

  function bindShortcuts() {
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (isModalOpen()) { closeAllModals(); return; }
        const toastEl = $('toast');
        if (toastEl.classList.contains('show')) { toastEl.classList.remove('show'); toastAction = null; }
        return;
      }
      if (isModalOpen()) { trapFocus(e); return; }
      if (isTypingTarget(document.activeElement)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === 'n' || e.key === 'N') { e.preventDefault(); openTxModal(null); return; }
      if (e.key === '/') { e.preventDefault(); switchView('transaksi'); $('txSearch').focus(); return; }
      if (e.key === 'ArrowLeft') { e.preventDefault(); ui.month = shiftMonth(ui.month, -1); render(); return; }
      if (e.key === 'ArrowRight') { e.preventDefault(); ui.month = shiftMonth(ui.month, 1); render(); return; }
      if (e.key === 't' || e.key === 'T') { e.preventDefault(); cycleTheme(); }
    });
  }

  /* ---------------- events ---------------- */
  function bindEvents() {
    $$('.tab').forEach((tab) => tab.addEventListener('click', () => switchView(tab.dataset.view)));
    $$('.bn-item').forEach((btn) => btn.addEventListener('click', () => switchView(btn.dataset.view)));
    $$('[data-goto]').forEach((btn) => btn.addEventListener('click', () => {
      const view = btn.dataset.goto;
      switchView(view);
      const tab = $$('.tab').find((t) => t.dataset.view === view);
      if (tab) tab.scrollIntoView({ block: 'nearest', inline: 'center' });
    }));

    $('monthPrev').addEventListener('click', () => { ui.month = shiftMonth(ui.month, -1); render(); });
    $('monthNext').addEventListener('click', () => { ui.month = shiftMonth(ui.month, 1); render(); });
    document.querySelector('.brand').addEventListener('click', (e) => { e.preventDefault(); switchView('dashboard'); });

    $('themeToggle').addEventListener('click', cycleTheme);
    $('themeBtn').addEventListener('click', cycleTheme);

    $('addTxTop').addEventListener('click', () => openTxModal(null));
    $('addTxList').addEventListener('click', () => openTxModal(null));
    $('addTxBottom').addEventListener('click', () => openTxModal(null));
    $('addAccountBtn').addEventListener('click', () => openAccountModal(null));
    $('addRecurringBtn').addEventListener('click', () => openRecurringModal(null));
    $('addGoalBtn').addEventListener('click', () => openGoalModal(null));
    $('reconcileBtn').addEventListener('click', openReconcileModal);
    $('notifyBtn').addEventListener('click', requestNotifications);
    $('goalForm').addEventListener('submit', saveGoal);
    $('reconcileForm').addEventListener('submit', saveReconciliation);
    $('goalList').addEventListener('click', (e) => { const b = e.target.closest('[data-goal-act]'); if (!b) return; const g = state.goals.find((x) => x.id === b.dataset.id); if (b.dataset.goalAct === 'edit') openGoalModal(g); else { S.removeGoal(b.dataset.id); render(); toast('Tujuan dihapus.'); } });

    $$('[data-close-modal]').forEach((btn) => btn.addEventListener('click', () => closeAllModals()));
    $('modalBackdrop').addEventListener('click', () => closeAllModals());

    // filter transaksi
    $$('#typeFilter button').forEach((btn) => {
      btn.addEventListener('click', () => {
        ui.filterType = btn.dataset.type;
        $$('#typeFilter button').forEach((b) => {
          const active = b === btn;
          b.classList.toggle('active', active);
          b.setAttribute('aria-pressed', String(active));
        });
        renderTransaksi();
      });
    });
    let searchTimer = null;
    $('txSearch').addEventListener('input', (e) => {
      ui.search = e.target.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(renderTransaksi, 120);
    });
    $('txCategoryFilter').addEventListener('change', (e) => { ui.filterCat = e.target.value; renderTransaksi(); });
    $('txTagFilter').addEventListener('input', (e) => { ui.tagFilter = e.target.value; renderTransaksi(); });
    $('quickAddBtn').addEventListener('click', () => openTxModal(null));
    $('bulkEditBtn').addEventListener('click', () => {
      const ids = $$('[data-select-tx]:checked').map((el) => el.dataset.selectTx);
      if (!ids.length) return toast('Pilih transaksi dulu.');
      const tag = window.prompt('Tag untuk semua transaksi (kosongkan untuk hapus):', '');
      if (tag === null) return;
      S.bulkEditTransactions(ids, { tags: tag.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean) });
      render(); toast(`${ids.length} transaksi diperbarui.`);
    });
    $('txAccountFilter').addEventListener('change', (e) => { ui.filterAccount = e.target.value; render(); });

    // klik dompet di dashboard
    $('walletStrip').addEventListener('click', (e) => {
      const pill = e.target.closest('[data-wallet]');
      if (!pill) return;
      const id = pill.dataset.wallet;
      ui.filterAccount = ui.filterAccount === id ? 'all' : id;
      render();
    });

    // form transaksi
    $('txTypeToggle').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-type]');
      if (btn) setModalType(btn.dataset.type);
    });
    $('txForm').addEventListener('submit', saveTransaction);
    $('splitForm').addEventListener('submit', saveSplit);
    $('addSplitPartBtn').addEventListener('click', () => addSplitPart(0, state.categories[0] && state.categories[0].id, ''));
    $('splitParts').addEventListener('click', (e) => { if (e.target.closest('[data-remove-split]')) e.target.closest('.split-part').remove(); });
    $('saveTemplateBtn').addEventListener('click', () => {
      const name = window.prompt('Nama template:', $('txTitle').value || 'Template transaksi');
      if (!name) return;
      const draft = { type: ui.modalType, title: $('txTitle').value, amount: num($('txAmount').value), date: $('txDate').value, categoryId: $('txCategory').value || null, accountId: $('txAccount').value || null, note: $('txNote').value, tags: $('txTags').value.split(',').map((x) => x.trim()).filter(Boolean) };
      S.saveTemplate(name, draft); toast('Template disimpan.');
    });

    $('txList').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-act]');
      if (!btn) return;
      const item = e.target.closest('.tx-item');
      const id = item ? item.dataset.id : null;
      if (!id) return;
      if (btn.dataset.act === 'split') {
        const tx = state.transactions.find((t) => t.id === id);
        if (tx) openSplitModal(tx);
      } else if (btn.dataset.act === 'edit') {
        const tx = state.transactions.find((t) => t.id === id);
        if (tx) openTxModal(tx);
      } else if (btn.dataset.act === 'duplicate') {
        S.duplicateTransactions([id], 1); render(); toast('Transaksi diduplikat.');
      } else if (btn.dataset.act === 'delete') {
        deleteTransaction(id);
      }
    });

    // budget
    let budgetTimer = null;
    ['weeklyLimit', 'dailyLimit', 'adaptiveDaily'].forEach((id) => $(id).addEventListener('change', () => {
      const current = state.settings.budgetLimits || {};
      S.updateSettings({ budgetLimits: { ...current, weeklyLimit: num($('weeklyLimit').value), dailyLimit: num($('dailyLimit').value), adaptiveDaily: $('adaptiveDaily').checked } });
      renderBudget();
    }));

    $('budgetList').addEventListener('input', (e) => {
      const input = e.target.closest('input[data-budget]');
      if (!input) return;
      clearTimeout(budgetTimer);
      const catId = input.dataset.budget;
      const value = input.value;
      budgetTimer = setTimeout(() => {
        S.setBudget(ui.month, catId, value);
        renderDashboard();
        renderBudget();
      }, 400);
    });
    $('budgetList').addEventListener('change', (e) => {
      const input = e.target.closest('input[data-budget]');
      if (!input) return;
      clearTimeout(budgetTimer);
      S.setBudget(ui.month, input.dataset.budget, input.value);
      renderDashboard();
      renderBudget();
      toast('Budget diperbarui.');
    });
    $('rolloverToggle').addEventListener('change', (e) => {
      S.updateSettings({ rollover: e.target.checked });
      render();
    });

    // kategori
    $('categoryForm').addEventListener('submit', addCategory);
    $('categoryList').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-act="delcat"]');
      if (!btn) return;
      const row = e.target.closest('.category-row');
      if (row) deleteCategory(row.dataset.cat);
    });

    // dompet
    $('accountForm').addEventListener('submit', saveAccount);
    $('walletGrid').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-acc-act]');
      if (!btn) return;
      const id = btn.dataset.id;
      if (btn.dataset.accAct === 'edit') {
        const acc = state.accounts.find((a) => a.id === id);
        if (acc) openAccountModal(acc);
      } else if (btn.dataset.accAct === 'delete') {
        deleteAccount(id);
      }
    });

    // recurring
    $('recurringTypeToggle').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-type]');
      if (btn) setRecurringType(btn.dataset.type);
    });
    $('recurringForm').addEventListener('submit', saveRecurring);
    $('recurringList').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-rc-act]');
      if (!btn) return;
      const id = btn.dataset.id;
      if (btn.dataset.rcAct === 'edit') {
        const rule = state.recurring.find((r) => r.id === id);
        if (rule) openRecurringModal(rule);
      } else if (btn.dataset.rcAct === 'delete') {
        deleteRecurring(id);
      }
    });
    $('recurringList').addEventListener('change', (e) => {
      const toggle = e.target.closest('input[data-rc-toggle]');
      if (!toggle) return;
      const rule = state.recurring.find((r) => r.id === toggle.dataset.rcToggle);
      if (!rule) return;
      S.upsertRecurring({ ...rule, active: toggle.checked });
      if (toggle.checked) {
        const result = S.runRecurring(todayISO());
        render();
        toast(result.created.length ? `Jadwal diaktifkan · ${result.created.length} transaksi dibuat.` : 'Jadwal diaktifkan.');
      } else {
        render();
        toast('Jadwal dinonaktifkan.');
      }
    });

    // laporan
    $('reportForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const from = $('reportFrom').value;
      const to = $('reportTo').value;
      if (!isValidISODate(from) || !isValidISODate(to)) { toast('Pilih rentang tanggal yang valid.'); return; }
      if (from > to) { toast('Tanggal “Dari” harus sebelum “Sampai”.'); return; }
      ui.reportFrom = from;
      ui.reportTo = to;
      renderLaporan();
    });
    $('reportReset').addEventListener('click', () => {
      const d = reportDefaults();
      ui.reportFrom = d.from;
      ui.reportTo = d.to;
      renderLaporan();
    });
    $('printReportBtn').addEventListener('click', () => {
      document.body.classList.add('printing-report');
      window.print();
      setTimeout(() => document.body.classList.remove('printing-report'), 500);
    });

    // data
    $('exportBtn').addEventListener('click', exportJSON);
    $('encryptedExportBtn').addEventListener('click', encryptedExport);
    $('exportCsvBtn').addEventListener('click', exportCSV);
    $('exportExcelBtn').addEventListener('click', exportExcel);
    $('importInput').addEventListener('change', (e) => {
      importJSON(e.target.files && e.target.files[0]);
      e.target.value = '';
    });
    $('importCsvInput').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!file) return;
      openCsvModal(file);
    });
    $('csvConfirmBtn').addEventListener('click', confirmCsvImport);
    $('csvAccount').addEventListener('change', refreshCsvPreview);
    $('csvCategory').addEventListener('change', refreshCsvPreview);
    $('csvDelimiter').addEventListener('change', refreshCsvPreview);
    $('resetBtn').addEventListener('click', resetData);
    $('seedBtn').addEventListener('click', seedSample);

    $('toastAction').addEventListener('click', handleToastAction);

    bindShortcuts();

    if (mediaQuery) {
      const onChange = () => { if (state.settings.theme === 'auto') applyTheme(); };
      if (mediaQuery.addEventListener) mediaQuery.addEventListener('change', onChange);
      else if (mediaQuery.addListener) mediaQuery.addListener(onChange);
    }
  }

  /* ---------------- kategori helpers ---------------- */
  function addCategory(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const name = form.elements.name.value.trim();
    const type = form.elements.type.value === 'income' ? 'income' : 'expense';
    const color = /^#[0-9a-fA-F]{6}$/.test(form.elements.color.value) ? form.elements.color.value : '#147d70';
    const icon = (form.elements.icon.value.trim() || '🏷️').slice(0, 2);
    if (!name) { toast('Nama kategori tidak boleh kosong.'); return; }
    if (state.categories.some((c) => c.name.toLowerCase() === name.toLowerCase() && c.type === type)) {
      toast('Kategori dengan nama itu sudah ada.');
      return;
    }
    S.addCategory({ id: uid('cat'), name, color, icon, type, monthlyBudget: 0 });
    form.reset();
    form.elements.color.value = '#147d70';
    form.elements.icon.value = '🏷️';
    render();
    toast('Kategori ditambahkan.');
  }

  function deleteCategory(catId) {
    const cat = state.categories.find((c) => c.id === catId);
    if (!cat) return;
    const used = state.transactions.filter((t) => t.categoryId === catId).length;
    const message = used > 0
      ? `Kategori “${cat.name}” dipakai di ${used} transaksi. Transaksi itu akan menjadi “Tanpa kategori”. Hapus?`
      : `Hapus kategori “${cat.name}”?`;
    if (!window.confirm(message)) return;
    S.removeCategory(catId);
    render();
    toast(`Kategori “${cat.name}” dihapus.`);
  }

  /* ---------------- init ---------------- */
  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (location.protocol === 'file:') return;
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => { /* offline shell opsional */ });
    });
  }

  function init() {
    S.setCapacityHandler(() => toast('Penyimpanan browser penuh. Export lalu hapus data lama.'));
    S.load();
    applyTheme();

    if (!localStorage.getItem(RD.KEYS.cat)) S.persist.cat();
    if (!localStorage.getItem(RD.KEYS.accounts)) S.persist.accounts();
    if (!localStorage.getItem(RD.KEYS.settings)) S.persist.settings();

    const firstRun = !state.transactions.length && !localStorage.getItem(RD.KEYS.seeded);
    if (firstRun) {
      seedSample();
      localStorage.setItem(RD.KEYS.seeded, '1');
    }

    const generated = S.runRecurring(todayISO());
    const d = reportDefaults();
    ui.reportFrom = d.from;
    ui.reportTo = d.to;

    bindEvents();
    render();

    if (generated.created.length) {
      toast(`${generated.created.length} transaksi berulang dibuat otomatis.`);
    }

    registerServiceWorker();
    notifyRecurring();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
