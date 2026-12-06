/* ============================================================
   RuangDompet — CSV reader untuk impor mutasi rekening
   Menyediakan parser RFC 4180 + deteksi kolom otomatis + normalisasi nominal/tanggal.
   ============================================================ */
(function (root) {
  'use strict';

  const RD = root.RD;
  if (!RD) throw new Error('core.js harus dimuat sebelum csv.js');
  const { num, pad2, isValidISODate } = RD;

  const DELIMITERS = [',', ';', '\t', '|'];

  function detectDelimiter(text) {
    const sample = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 5).join('\n');
    let best = ',';
    let bestScore = -1;
    DELIMITERS.forEach((delim) => {
      const rows = sample.split('\n').map((line) => splitLine(line, delim).length);
      if (!rows.length) return;
      const counts = new Map();
      rows.forEach((c) => counts.set(c, (counts.get(c) || 0) + 1));
      const [modeCount, freq] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0] || [0, 0];
      const score = modeCount > 1 ? modeCount * 100 + freq : 0;
      if (score > bestScore) { bestScore = score; best = delim; }
    });
    return best;
  }

  // Parser RFC 4180: mendukung tanda kutip, kutip ganda, dan newline di dalam sel.
  function splitLine(line, delim) {
    const out = [];
    let cur = '';
    let quoted = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (quoted) {
        if (ch === '"') {
          if (line[i + 1] === '"') { cur += '"'; i += 1; }
          else quoted = false;
        } else cur += ch;
      } else if (ch === '"') {
        quoted = true;
      } else if (ch === delim) {
        out.push(cur); cur = '';
      } else if (ch === '\r') {
        // abaikan CR di luar kutip
      } else {
        cur += ch;
      }
    }
    out.push(cur);
    return out;
  }

  function parseCSV(text, delimiter) {
    const src = String(text || '').replace(/^\uFEFF/, '');
    const delim = delimiter || detectDelimiter(src);
    const rows = [];
    let row = [];
    let field = '';
    let quoted = false;

    for (let i = 0; i < src.length; i += 1) {
      const ch = src[i];
      if (quoted) {
        if (ch === '"') {
          if (src[i + 1] === '"') { field += '"'; i += 1; }
          else quoted = false;
        } else field += ch;
        continue;
      }
      if (ch === '"' && field === '') { quoted = true; continue; }
      if (ch === delim) { row.push(field); field = ''; continue; }
      if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; continue; }
      if (ch === '\r') continue;
      field += ch;
    }
    if (field.length || row.length) { row.push(field); rows.push(row); }
    return rows.filter((r) => r.some((c) => String(c).trim() !== ''));
  }

  /* ---------------- deteksi kolom ---------------- */
  const HEADER_PATTERNS = {
    date: /^(tanggal|date|tgl|waktu|time|transaction date|posting date)$/i,
    title: /^(keterangan|deskripsi|description|uraian|detail|note|memo|transaction)$/i,
    amount: /^(nominal|jumlah|amount|nilai|total|debit\/kredit|mutasi)$/i,
    debit: /^(debit|keluar|pengeluaran|withdrawal|debit \(rp\)|amount debit)$/i,
    credit: /^(kredit|masuk|pemasukan|deposit|credit \(rp\)|amount credit)$/i,
    type: /^(jenis|type|tipe|dc|d\/c|kategori transaksi)$/i
  };

  function detectHeader(rows) {
    const first = rows[0] || [];
    let best = { index: -1, score: 0 };
    rows.slice(0, 12).forEach((row, idx) => {
      let score = 0;
      row.forEach((cell) => {
        const value = String(cell || '').trim();
        Object.values(HEADER_PATTERNS).forEach((re) => { if (re.test(value)) score += 1; });
      });
      if (score > best.score) best = { index: idx, score };
    });
    return best.score >= 2 ? best.index : -1;
  }

  function mapColumns(headerRow) {
    const map = { date: -1, title: -1, amount: -1, debit: -1, credit: -1, type: -1 };
    headerRow.forEach((cell, idx) => {
      const value = String(cell || '').trim();
      Object.keys(HEADER_PATTERNS).forEach((key) => {
        if (map[key] === -1 && HEADER_PATTERNS[key].test(value)) map[key] = idx;
      });
    });
    return map;
  }

  /* ---------------- normalisasi nilai ---------------- */
  // "1.234.567,89" / "1,234,567.89" / "(1.234)" / "Rp 1.234" → angka
  function parseAmount(value) {
    let s = String(value == null ? '' : value).trim();
    if (!s) return 0;
    let negative = false;
    if (/^\(.*\)$/.test(s)) { negative = true; s = s.slice(1, -1); }
    if (/^[-−–]/.test(s)) { negative = true; s = s.slice(1); }
    s = s.replace(/[^\d.,]/g, '');
    if (!s) return 0;

    const lastComma = s.lastIndexOf(',');
    const lastDot = s.lastIndexOf('.');
    if (lastComma >= 0 && lastDot >= 0) {
      if (lastComma > lastDot) s = s.replace(/\./g, '').replace(',', '.');
      else s = s.replace(/,/g, '');
    } else if (lastComma >= 0) {
      const after = s.length - lastComma - 1;
      s = after === 3 && s.indexOf(',') === lastComma ? s.replace(/,/g, '') : s.replace(',', '.');
    } else if (lastDot >= 0) {
      const after = s.length - lastDot - 1;
      if (!(after === 3 && s.indexOf('.') === lastDot)) s = s.replace(/\./g, '');
      else s = s.replace(/\./g, '');
    }
    const parsed = Number(s);
    if (!Number.isFinite(parsed)) return 0;
    return negative ? -parsed : parsed;
  }

  // Mendukung ISO, dd/mm/yyyy, dd-mm-yyyy, dd.mm.yyyy, yyyy/mm/dd
  function parseDate(value) {
    const s = String(value == null ? '' : value).trim();
    if (!s) return null;
    const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (iso) {
      const out = `${iso[1]}-${iso[2]}-${iso[3]}`;
      return isValidISODate(out) ? out : null;
    }
    const dmy = s.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})/);
    if (dmy) {
      let [, d, m, y] = dmy;
      if (y.length === 2) y = `20${y}`;
      const out = `${y}-${pad2(Number(m))}-${pad2(Number(d))}`;
      return isValidISODate(out) ? out : null;
    }
    return null;
  }

  function guessSign(typeCell, amount, description) {
    const typeText = String(typeCell || '').toLowerCase();
    const desc = String(description || '').toLowerCase();
    if (/^(cr|credit|kredit|masuk|in|income|d)$/.test(typeText) || /pemasukan|transfer masuk/.test(desc)) return 1;
    if (/^(db|debit|keluar|out|expense|c)$/.test(typeText) || /pengeluaran|transfer keluar/.test(desc)) return -1;
    return amount < 0 ? -1 : 0;
  }

  // Mengubah baris CSV menjadi kandidat transaksi (belum dipetakan ke kategori).
  function rowsToTransactions(rows, mapping, options) {
    const opts = options || {};
    const startIndex = opts.startIndex == null ? mapping.headerIndex + 1 : opts.startIndex;
    const out = [];
    const skipped = [];

    for (let i = startIndex; i < rows.length; i += 1) {
      const row = rows[i];
      const rawDate = row[mapping.date];
      const date = parseDate(rawDate);
      if (!date) { skipped.push({ row: i + 1, reason: 'tanggal tidak dikenali', raw: row }); continue; }

      const title = String(row[mapping.title] == null ? '' : row[mapping.title]).trim();
      let amount = 0;
      let type = 'expense';

      if (mapping.debit >= 0 || mapping.credit >= 0) {
        const debit = mapping.debit >= 0 ? Math.abs(parseAmount(row[mapping.debit])) : 0;
        const credit = mapping.credit >= 0 ? Math.abs(parseAmount(row[mapping.credit])) : 0;
        if (credit > 0 && credit >= debit) { amount = credit; type = 'income'; }
        else if (debit > 0) { amount = debit; type = 'expense'; }
        else { skipped.push({ row: i + 1, reason: 'nominal kosong', raw: row }); continue; }
      } else {
        const parsed = parseAmount(row[mapping.amount]);
        if (!parsed) { skipped.push({ row: i + 1, reason: 'nominal kosong', raw: row }); continue; }
        const sign = guessSign(mapping.type >= 0 ? row[mapping.type] : '', parsed, title);
        const magnitude = Math.abs(parsed);
        if (mapping.type >= 0) {
          type = sign >= 0 && sign !== 0 ? 'income' : 'expense';
          amount = magnitude;
        } else if (parsed < 0) {
          type = 'expense'; amount = magnitude;
        } else {
          type = sign === 1 ? 'income' : sign === -1 ? 'expense' : 'expense';
          amount = magnitude;
        }
      }

      if (!(amount > 0)) { skipped.push({ row: i + 1, reason: 'nominal 0', raw: row }); continue; }
      out.push({
        date, title: title || '(tanpa keterangan)', amount, type,
        categoryId: opts.categoryId || null, accountId: opts.accountId || null,
        note: '', sourceRow: i + 1
      });
    }
    return { transactions: out, skipped };
  }

  function rowFingerprint(tx) {
    return [tx.date, tx.type, Math.round(num(tx.amount)), String(tx.title || '').trim().toLowerCase()].join('|');
  }

  function dedupeAgainst(candidates, existing) {
    const seen = new Set(existing.map(rowFingerprint));
    const unique = [];
    let duplicates = 0;
    candidates.forEach((tx) => {
      const fp = rowFingerprint(tx);
      if (seen.has(fp)) { duplicates += 1; return; }
      seen.add(fp);
      unique.push(tx);
    });
    return { unique, duplicates };
  }

  function buildCSV(headers, rows) {
    const esc = (v) => {
      const s = String(v == null ? '' : v);
      return /[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    return [headers, ...rows].map((row) => row.map(esc).join(',')).join('\r\n');
  }

  root.RD.csv = {
    detectDelimiter, parseCSV, detectHeader, mapColumns, parseAmount, parseDate,
    rowsToTransactions, rowFingerprint, dedupeAgainst, buildCSV, HEADER_PATTERNS
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
