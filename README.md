# RuangDompet

Pencatat cashflow pribadi yang berjalan sepenuhnya di browser. Tanpa backend, tanpa dependency runtime, dan bisa dipasang sebagai aplikasi (PWA) serta dipakai offline.

## Fitur

**Pencatatan**
- Pemasukan, pengeluaran, dan **transfer antar dompet**
- Kategori kustom (nama, warna, emoji, tipe)
- Catatan dan tag per transaksi, filter jenis/kategori/dompet/tag, pencarian
- Quick add, template transaksi, duplikasi, dan bulk edit transaksi dari daftar
- Daftar transaksi dikelompokkan per tanggal beserta net harian
- **Undo** setelah menghapus transaksi atau jadwal berulang
- **Transaksi berulang** (gaji, langganan, cicilan) yang dibuat otomatis saat jatuh tempo

**Dompet**
- Multi-dompet: tunai, rekening bank, e-wallet, kartu kredit
- Saldo awal per dompet dan saldo berjalan
- Transfer antar dompet tanpa mengacaukan pemasukan/pengeluaran

**Budget**
- Budget **per bulan** (bulan berbeda bisa berbeda nilai)
- Fallback ke budget default kategori bila bulan belum diatur
- Opsi **bawa sisa bulan lalu** (rollover) per bulan yang punya budget khusus
- Status Aman / Hampir / Over per kategori

**Laporan & insight**
- Rentang tanggal bebas, rekap per bulan, saldo dompet pada akhir periode
- Dashboard net worth: aset, kewajiban kartu, dan nilai tujuan
- Kalender spending/heatmap harian dengan intensitas dan kategori
- Insight otomatis untuk lonjakan kategori dan budget terlampaui
- Tren 6 bulan dan tren harian
- Cetak / simpan sebagai PDF (`Cetak / PDF`, didukung CSS `@media print`)

**Kontrol budget & proyeksi**
- Batas mingguan, per dompet, dan adaptive daily berdasarkan target tabungan
- Forecast cashflow hingga horizon hari dengan pemasukan, pengeluaran, dan recurring

**Data**
- Export JSON (backup penuh), **backup JSON terenkripsi password (AES-GCM + PBKDF2 Web Crypto)**, **export CSV**, export **Excel (.xlsx)** dengan 4 sheet
- Lampiran struk lokal pada transaksi (metadata ikut backup; file tidak keluar perangkat)
- **Import JSON** dan **import CSV** dengan deteksi kolom otomatis, pratinjau, dan deteksi duplikat

**Lainnya**
- Tema terang / gelap / **otomatis mengikuti sistem**
- PWA: install ke home screen, app shell di-cache service worker
- Navigasi bawah untuk mobile
- Shortcut keyboard: `N` tambah, `/` cari, `←`/`→` ganti bulan, `T` ganti tema, `Esc` tutup
- Dialog dengan focus trap, scroll lock, dan `aria-live` untuk pengumuman

## Menjalankan

```powershell
npm run serve      # http://localhost:4173
```

Bisa juga membuka `index.html` langsung, tetapi service worker (mode offline & install PWA) hanya aktif lewat `http://localhost` atau HTTPS.

## Pengujian

```powershell
npm test           # unit test logika murni (node:test)
npm run lint       # cek konsistensi id antara index.html dan src/app.js
```

Seluruh data disimpan di `localStorage` browser dan tidak pernah dikirim ke mana pun.

## Struktur

| Berkas | Isi |
| --- | --- |
| [index.html](index.html) | Markup seluruh view, modal, dan navigasi |
| [styles.css](styles.css) | Tema (variabel CSS), layout, komponen, print |
| [src/core.js](src/core.js) | Helper murni: tanggal, format uang, konstanta |
| [src/model.js](src/model.js) | Sanitasi data, saldo dompet, budget & rollover, recurring, insight |
| [src/store.js](src/store.js) | State, persistensi localStorage, mutasi data |
| [src/csv.js](src/csv.js) | Parser CSV RFC 4180, deteksi kolom, normalisasi nominal/tanggal |
| [src/xlsx.js](src/xlsx.js) | Penulis XLSX (Open XML + ZIP) tanpa dependency |
| [src/app.js](src/app.js) | Render UI, event, modal, aksi pengguna |
| [sw.js](sw.js) | Service worker (precache app shell + stale-while-revalidate) |
| [manifest.json](manifest.json) | Metadata PWA |
| [tools/serve.js](tools/serve.js) | Server statis untuk pengembangan |
| [tools/check.js](tools/check.js) | Pemeriksa konsistensi id DOM |
| [tests/](tests) | Unit test `src/*.js` dan validasi aset PWA |
