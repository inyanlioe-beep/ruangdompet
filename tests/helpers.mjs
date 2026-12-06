import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const repoRoot = path.resolve(here, '..');

// Memuat src/*.js (classic scripts) ke realm globalThis yang sama dengan test,
// sehingga prototype Object/Array identik dan deepStrictEqual bekerja normal.
const SOURCES = ['core.js', 'model.js', 'csv.js', 'xlsx.js', 'store.js'];

let cached = null;

// Stub localStorage minimal agar modul store bisa diuji di Node.
function installLocalStorage() {
  if (typeof globalThis.localStorage !== 'undefined') return;
  const map = new Map();
  globalThis.localStorage = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    clear: () => { map.clear(); },
    key: (i) => [...map.keys()][i] ?? null,
    get length() { return map.size; }
  };
}

export function loadRD() {
  if (cached) return cached;
  installLocalStorage();
  SOURCES.forEach((file) => {
    const code = fs.readFileSync(path.join(repoRoot, 'src', file), 'utf8');
    vm.runInThisContext(code, { filename: `src/${file}` });
  });
  cached = globalThis.RD;
  return cached;
}

export function readFile(rel) {
  return fs.readFileSync(path.join(repoRoot, rel), 'utf8');
}
