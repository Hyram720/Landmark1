// Pull a local copy of the free FMCSA Company Census File through the public
// Socrata (SODA) endpoint, in 100,000-row pages ordered by :id.
// No API key, no sign-up. Resumable: finished pages are skipped on rerun.
//
//   node scripts/fetch-census.js                 # all pages, selected columns
//   node scripts/fetch-census.js --pages 2       # just the first 2 pages (quick test)
//   node scripts/fetch-census.js --all-columns   # all 147 columns (much larger)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { COLUMNS } from './columns.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'data', 'raw');
const BASE = 'https://data.transportation.gov/resource/az4n-8mr2.csv';
const PAGE = 100_000;
const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const allColumns = flag('--all-columns');
const maxPages = Number(opt('--pages', Infinity));
const concurrency = Number(opt('--concurrency', 2));

fs.mkdirSync(OUT, { recursive: true });

async function total() {
  const r = await fetch('https://data.transportation.gov/resource/az4n-8mr2.json?$select=count(*)');
  if (!r.ok) throw new Error(`count failed: HTTP ${r.status}`);
  return Number((await r.json())[0].count);
}

function pageUrl(offset) {
  const p = new URLSearchParams({ $limit: String(PAGE), $offset: String(offset), $order: ':id' });
  if (!allColumns) p.set('$select', COLUMNS.join(','));
  return `${BASE}?${p}`;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchPage(n) {
  const file = path.join(OUT, `page-${String(n).padStart(4, '0')}.csv`);
  if (fs.existsSync(file)) return 'skip';
  const url = pageUrl(n * PAGE);
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const text = await r.text();
      fs.writeFileSync(file + '.part', text);
      fs.renameSync(file + '.part', file);
      return 'ok';
    } catch (e) {
      const wait = 2000 * 2 ** attempt;
      console.warn(`page ${n} attempt ${attempt} failed (${e.message}); retry in ${wait / 1000}s`);
      await sleep(wait);
    }
  }
  throw new Error(`page ${n} failed after 5 attempts`);
}

const count = await total();
const pages = Math.min(Math.ceil(count / PAGE), maxPages);
console.log(`Census rows: ${count.toLocaleString()} -> ${pages} page(s) of ${PAGE.toLocaleString()} into ${OUT}`);
let next = 0, done = 0;
const t0 = Date.now();
async function worker() {
  while (next < pages) {
    const n = next++;
    const res = await fetchPage(n);
    done++;
    console.log(`[${done}/${pages}] page ${n} ${res} (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
  }
}
await Promise.all(Array.from({ length: concurrency }, worker));
fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify({
  dataset: 'az4n-8mr2', rows: count, pages, allColumns, fetchedAt: new Date().toISOString(),
}, null, 2));
console.log('Done. Next: npm run build-db');
