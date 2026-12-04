// Build data/census.db (SQLite) from the CSV pages in data/raw/.
//   npm run build-db
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { parseCsv } from '../src/csv.js';
import { CENSUS_SCHEMA, CENSUS_INDEXES } from '../src/schema.js';
import { CARGO_COLUMNS } from './columns.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');
const RAW = path.join(DATA, 'raw');
const DB = path.join(DATA, 'census.db');
const TMP = DB + '.building';

const files = fs.existsSync(RAW)
  ? fs.readdirSync(RAW).filter((f) => /^page-\d+\.csv$/.test(f)).sort()
  : [];
if (!files.length) {
  console.error('No pages in data/raw. Run `npm run fetch-data` (or `npm run fetch-sample`) first.');
  process.exit(1);
}

for (const f of [TMP, TMP + '-wal', TMP + '-shm']) fs.rmSync(f, { force: true });
const db = new DatabaseSync(TMP);
db.exec('PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF; PRAGMA cache_size=-400000;');
db.exec(CENSUS_SCHEMA);

const COLS = ['dot', 'legal_name', 'dba_name', 'status', 'operation', 'entity', 'is_carrier',
  'is_broker', 'is_shipper', 'is_forwarder', 'classdef', 'org', 'mc_number', 'mc_prefix',
  'mc_status', 'dockets', 'phone', 'cell', 'fax', 'officer1', 'officer2', 'street', 'city',
  'state', 'zip', 'country', 'mail_street', 'mail_city', 'mail_state', 'mail_zip',
  'power_units', 'truck_units', 'drivers', 'cdl', 'hazmat', 'safety_rating',
  'safety_rating_date', 'mcs150_date', 'add_date', 'cargo'];
const insert = db.prepare(
  `INSERT OR REPLACE INTO companies (${COLS.join(',')}) VALUES (${COLS.map(() => '?').join(',')})`);

const int = (v) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : null; };
const str = (v) => { const s = (v ?? '').trim(); return s === '' ? null : s; };
const up = (v) => { const s = str(v); return s ? s.toUpperCase() : null; };

let total = 0;
const t0 = Date.now();
for (const f of files) {
  const rows = parseCsv(fs.readFileSync(path.join(RAW, f), 'utf8'));
  const header = rows.shift();
  const ix = Object.fromEntries(header.map((h, i) => [h, i]));
  const g = (r, k) => (ix[k] === undefined ? '' : r[ix[k]] ?? '');
  db.exec('BEGIN');
  for (const r of rows) {
    const dot = int(g(r, 'dot_number'));
    if (!dot) continue;
    const entity = str(g(r, 'carship')) || '';
    const codes = new Set(entity.split(';'));
    const dockets = [];
    for (const k of [1, 2, 3]) {
      const number = str(g(r, `docket${k}`));
      if (number) dockets.push({ prefix: str(g(r, `docket${k}prefix`)), number, status: str(g(r, `docket${k}_status_code`)) });
    }
    const mc = dockets.find((d) => d.prefix === 'MC' && d.status === 'A') || dockets.find((d) => d.status === 'A')
      || dockets.find((d) => d.prefix === 'MC') || dockets[0] || null;
    const cargo = CARGO_COLUMNS.filter((c) => c !== 'crgo_cargoothr_desc' && str(g(r, c)) === 'X')
      .map((c) => c.replace('crgo_', ''));
    const other = str(g(r, 'crgo_cargoothr_desc'));
    insert.run(
      dot, str(g(r, 'legal_name')), str(g(r, 'dba_name')), str(g(r, 'status_code')),
      str(g(r, 'carrier_operation')), entity || null,
      codes.has('C') ? 1 : 0, codes.has('B') ? 1 : 0, codes.has('S') ? 1 : 0, codes.has('F') ? 1 : 0,
      str(g(r, 'classdef')), str(g(r, 'business_org_desc')),
      mc ? mc.number.replace(/^0+/, '') : null, mc?.prefix ?? null, mc?.status ?? null,
      dockets.length ? JSON.stringify(dockets) : null,
      str(g(r, 'phone')), str(g(r, 'cell_phone')), str(g(r, 'fax')),
      str(g(r, 'company_officer_1')), str(g(r, 'company_officer_2')),
      str(g(r, 'phy_street')), up(g(r, 'phy_city')), up(g(r, 'phy_state')), str(g(r, 'phy_zip')),
      str(g(r, 'phy_country')),
      str(g(r, 'carrier_mailing_street')), up(g(r, 'carrier_mailing_city')),
      up(g(r, 'carrier_mailing_state')), str(g(r, 'carrier_mailing_zip')),
      int(g(r, 'power_units')), int(g(r, 'truck_units')), int(g(r, 'total_drivers')),
      int(g(r, 'total_cdl')), str(g(r, 'hm_ind')) === 'Y' ? 1 : 0,
      str(g(r, 'safety_rating')), str(g(r, 'safety_rating_date')),
      str(g(r, 'mcs150_date')), str(g(r, 'add_date')),
      [...cargo, ...(other ? [`other:${other}`] : [])].join(',') || null,
    );
    total++;
  }
  db.exec('COMMIT');
  console.log(`${f}: ${rows.length.toLocaleString()} rows (total ${total.toLocaleString()}, ${((Date.now() - t0) / 1000).toFixed(0)}s)`);
}

console.log('Building indexes and full-text search...');
db.exec(CENSUS_INDEXES);
let manifest = {};
try { manifest = JSON.parse(fs.readFileSync(path.join(RAW, 'manifest.json'), 'utf8')); } catch {}
const setMeta = db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)');
setMeta.run('rows', String(total));
setMeta.run('pages', String(files.length));
setMeta.run('source_rows', String(manifest.rows ?? ''));
setMeta.run('fetched_at', manifest.fetchedAt ?? '');
setMeta.run('built_at', new Date().toISOString());
const states = db.prepare("SELECT state, count(*) AS n FROM companies WHERE status = 'A' AND state IS NOT NULL GROUP BY state ORDER BY state").all();
setMeta.run('states', JSON.stringify(states.map((r) => [r.state, r.n])));
const c = db.prepare("SELECT sum(status='A') AS active, sum(status='A' AND is_carrier=1) AS carriers, sum(status='A' AND is_broker=1) AS brokers, sum(status='A' AND mc_status='A') AS authorities FROM companies").get();
for (const [k, v] of Object.entries(c)) setMeta.run(k, String(v));
db.exec('ANALYZE');
db.close();
fs.renameSync(TMP, DB);
console.log(`Done: ${total.toLocaleString()} companies in ${DB} (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
