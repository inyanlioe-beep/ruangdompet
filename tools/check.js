/* Pemeriksa konsistensi ringan: id yang dipakai app.js harus ada di index.html. */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(ROOT, 'src', 'app.js'), 'utf8');

const htmlIds = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
const htmlIdSet = new Set(htmlIds);

// $('id') plus id yang dipakai sebagai argumen helper modal.
const usedIds = new Set([
  ...[...app.matchAll(/\$\('([A-Za-z][\w-]*)'\)/g)].map((m) => m[1]),
  ...[...app.matchAll(/(?:showModal|hideModal|setFormError)\('([A-Za-z][\w-]*)'/g)].map((m) => m[1])
]);

const missing = [...usedIds].filter((id) => !htmlIdSet.has(id)).sort();
const dupes = [...new Set(htmlIds.filter((id, i) => htmlIds.indexOf(id) !== i))];

// id yang dirujuk lewat selector (#id) di kode
const selectorIds = new Set([...app.matchAll(/#([A-Za-z][\w-]*)/g)].map((m) => m[1]));
// Elemen markup yang memang tidak butuh referensi JS langsung.
const IGNORED = new Set(['mainWorkspace', 'typeFilter', 'txAccountField']);
const unused = htmlIds
  .filter((id) => !usedIds.has(id) && !selectorIds.has(id) && !IGNORED.has(id))
  .filter((id) => !/^(view-|budget-|cat-)/.test(id))
  .sort();

const problems = [];
if (missing.length) problems.push(`id dipakai app.js tapi tidak ada di index.html: ${missing.join(', ')}`);
if (dupes.length) problems.push(`id duplikat di index.html: ${dupes.join(', ')}`);

console.log(`index.html: ${htmlIdSet.size} id · app.js merujuk ${usedIds.size} id`);
console.log(`id statis tanpa rujukan (info): ${unused.length ? unused.join(', ') : 'tidak ada'}`);
problems.forEach((p) => console.log(`MASALAH: ${p}`));

if (problems.length) process.exitCode = 1;
