// Read-only queries over the FMCSA census (data/census.db).
import { CARGO_LABELS } from '../scripts/columns.js';

export const FLEET_BUCKETS = {
  '1': [1, 1], '2-5': [2, 5], '6-10': [6, 10], '11-50': [11, 50], '51-250': [51, 250], '251+': [251, null],
};

const SORTS = {
  fleet: 'power_units DESC',
  name: 'legal_name ASC',
  newest: 'add_date DESC',
  relevance: null,
};

const OPERATION = { A: 'Interstate', B: 'Intrastate (hazmat)', C: 'Intrastate (non-hazmat)' };
const STATUS = { A: 'Active', I: 'Inactive', P: 'Pending' };
const SAFETY = { S: 'Satisfactory', C: 'Conditional', U: 'Unsatisfactory' };

function fmtDate(d) {
  return d && /^\d{8}$/.test(d) ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : d || null;
}

export function shape(row, { full = false } = {}) {
  if (!row) return null;
  const types = [];
  if (row.is_carrier) types.push('Carrier');
  if (row.is_broker) types.push('Broker');
  if (row.is_shipper) types.push('Shipper');
  if (row.is_forwarder) types.push('Freight forwarder');
  const mc = row.mc_number ? `${row.mc_prefix || 'MC'}-${row.mc_number}` : null;
  const out = {
    dot: row.dot,
    name: row.legal_name,
    dba: row.dba_name,
    types,
    usdotStatus: STATUS[row.status] || row.status || 'Unknown',
    mc,
    authority: authority(row),
    city: row.city, state: row.state, zip: row.zip,
    phone: row.phone,
    powerUnits: row.power_units, drivers: row.drivers,
    added: fmtDate(row.add_date),
  };
  if (!full) return out;
  return {
    ...out,
    operation: OPERATION[row.operation] || row.operation,
    classification: row.classdef ? row.classdef.split(';') : [],
    organization: row.org,
    dockets: row.dockets ? JSON.parse(row.dockets).map((d) => ({
      docket: `${d.prefix || ''}-${String(d.number).replace(/^0+/, '')}`,
      status: STATUS[d.status] || (d.status ? d.status : 'Unknown'),
    })) : [],
    cell: row.cell, fax: row.fax,
    officers: [row.officer1, row.officer2].filter(Boolean),
    address: [row.street, row.city, row.state, row.zip].filter(Boolean).join(', '),
    country: row.country,
    mailing: [row.mail_street, row.mail_city, row.mail_state, row.mail_zip].filter(Boolean).join(', '),
    truckUnits: row.truck_units, cdlDrivers: row.cdl,
    hazmat: !!row.hazmat,
    safetyRating: SAFETY[row.safety_rating] || null,
    safetyRatingDate: fmtDate(row.safety_rating_date),
    mcs150Date: fmtDate(row.mcs150_date),
    cargo: (row.cargo ? row.cargo.split(',') : []).map((c) =>
      c.startsWith('other:') ? `Other: ${c.slice(6)}` : CARGO_LABELS[`crgo_${c}`] || c),
    saferUrl: `https://safer.fmcsa.dot.gov/query.asp?searchtype=ANY&query_type=queryCarrierSnapshot&query_param=USDOT&query_string=${row.dot}`,
  };
}

// A plain-language authority verdict from what the census file contains.
// The census only carries USDOT status and docket (MC/MX/FF) status; it does
// not carry insurance filings or authority type grants, which live in the
// FMCSA Licensing & Insurance system. The verdict says so.
export function authority(row) {
  if (row.status !== 'A') {
    return { level: 'bad', label: row.status === 'P' ? 'USDOT pending' : 'USDOT inactive',
      detail: 'USDOT number is not active. Do not tender freight.' };
  }
  if (row.operation === 'A' && row.is_carrier && !row.mc_number && !row.is_broker) {
    // Interstate for-hire carriers normally need an MC docket; private carriers do not.
    const forHire = (row.classdef || '').includes('AUTHORIZED FOR HIRE');
    if (forHire) return { level: 'warn', label: 'No MC docket', detail: 'Active USDOT, interstate for-hire, but no MC/MX/FF docket on file.' };
    return { level: 'ok', label: 'Active (private / exempt)', detail: 'Active USDOT; no operating authority docket required for private carriage.' };
  }
  if (row.mc_number && row.mc_status !== 'A') {
    return { level: 'bad', label: 'Docket inactive', detail: `USDOT active but ${row.mc_prefix || 'MC'} docket is ${row.mc_status === 'P' ? 'pending' : 'inactive'}.` };
  }
  if (row.mc_number) return { level: 'ok', label: 'Active authority', detail: `Active USDOT and active ${row.mc_prefix || 'MC'} docket.` };
  return { level: 'ok', label: 'Active USDOT', detail: 'Active USDOT (intrastate or no docket needed).' };
}

export function parseIdentifier(raw) {
  const s = String(raw || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!s) return null;
  let m = s.match(/^(MC|MX|FF)[-#]?0*(\d{1,8})$/);
  if (m) return { kind: 'mc', prefix: m[1], value: m[2] };
  m = s.match(/^(USDOT|DOT)[-#]?0*(\d{1,9})$/);
  if (m) return { kind: 'dot', value: Number(m[2]) };
  m = s.match(/^0*(\d{1,9})$/);
  if (m) return { kind: 'number', value: m[1] };
  return null;
}

export class Census {
  constructor(db) {
    this.db = db;
    this.q = {
      byDot: db.prepare('SELECT * FROM companies WHERE dot = ?'),
      byMc: db.prepare('SELECT * FROM companies WHERE mc_number = ? ORDER BY (mc_prefix = ?) DESC, status = \'A\' DESC LIMIT 5'),
    };
    this.meta = Object.fromEntries(db.prepare('SELECT key, value FROM meta').all().map((r) => [r.key, r.value]));
  }

  byDot(dot) { return this.q.byDot.get(Number(dot)) || null; }

  // Look up by USDOT or MC. A bare number is tried as both.
  lookup(raw) {
    const id = parseIdentifier(raw);
    if (!id) return { error: 'Enter a USDOT number (e.g. 1234567) or MC number (e.g. MC-123456).' };
    const matches = [];
    if (id.kind === 'dot' || id.kind === 'number') {
      const r = this.byDot(id.value);
      if (r) matches.push({ matchedOn: 'USDOT', ...shape(r, { full: true }) });
    }
    if (id.kind === 'mc' || id.kind === 'number') {
      for (const r of this.q.byMc.all(String(id.value), id.prefix || 'MC')) {
        if (!matches.some((m) => m.dot === r.dot)) matches.push({ matchedOn: r.mc_prefix || 'MC', ...shape(r, { full: true }) });
      }
    }
    return { query: raw, matches };
  }

  buildWhere(f) {
    const where = [], params = [];
    let fts = null;
    if (f.q) {
      const terms = String(f.q).toUpperCase().match(/[A-Z0-9&']+/g) || [];
      if (terms.length) fts = terms.slice(0, 6).map((t) => `"${t.replace(/"/g, '')}"*`).join(' ');
    }
    if (fts) { where.push('dot IN (SELECT rowid FROM companies_fts WHERE companies_fts MATCH ?)'); params.push(fts); }
    if (f.state) { where.push('state = ?'); params.push(String(f.state).toUpperCase()); }
    if (f.city) { where.push('city = ?'); params.push(String(f.city).toUpperCase().trim()); }
    if (f.type === 'carrier') where.push('is_carrier = 1');
    else if (f.type === 'broker') where.push('is_broker = 1');
    else if (f.type === 'carrier-only') where.push('is_carrier = 1 AND is_broker = 0');
    if (f.status === 'active' || !f.status) where.push("status = 'A'");
    else if (f.status === 'inactive') where.push("status = 'I'");
    if (f.authority === 'active') where.push("mc_number IS NOT NULL AND mc_status = 'A'");
    else if (f.authority === 'inactive') where.push("mc_number IS NOT NULL AND mc_status <> 'A'");
    else if (f.authority === 'none') where.push('mc_number IS NULL');
    if (f.operation === 'interstate') where.push("operation = 'A'");
    else if (f.operation === 'intrastate') where.push("operation IN ('B','C')");
    const bucket = FLEET_BUCKETS[f.fleet];
    if (bucket) {
      where.push('power_units >= ?'); params.push(bucket[0]);
      if (bucket[1] != null) { where.push('power_units <= ?'); params.push(bucket[1]); }
    }
    if (f.cargo && /^[a-z]+$/.test(f.cargo)) { where.push("(',' || cargo || ',') LIKE ?"); params.push(`%,${f.cargo},%`); }
    if (f.hazmat === '1') where.push('hazmat = 1');
    if (f.addedSince && /^\d{4}-\d{2}-\d{2}$/.test(f.addedSince)) { where.push('add_date >= ?'); params.push(f.addedSince.replace(/-/g, '')); }
    if (f.hasPhone === '1') where.push('phone IS NOT NULL');
    return { sql: where.length ? 'WHERE ' + where.join(' AND ') : '', params };
  }

  search(f, { limit = 50, offset = 0, countCap = 10000 } = {}) {
    const { sql, params } = this.buildWhere(f);
    const order = SORTS[f.sort] || (f.q ? null : SORTS.fleet);
    const orderSql = order ? `ORDER BY ${order}, dot` : '';
    const rows = this.db.prepare(`SELECT * FROM companies ${sql} ${orderSql} LIMIT ? OFFSET ?`)
      .all(...params, limit, offset);
    const cnt = this.db.prepare(`SELECT count(*) AS n FROM (SELECT 1 FROM companies ${sql} LIMIT ?)`)
      .get(...params, countCap + 1).n;
    return { total: Math.min(cnt, countCap), totalCapped: cnt > countCap, results: rows.map((r) => shape(r)) };
  }

  *iterate(f, max = 25000) {
    const { sql, params } = this.buildWhere(f);
    const order = SORTS[f.sort] || SORTS.fleet;
    const stmt = this.db.prepare(`SELECT * FROM companies ${sql} ORDER BY ${order}, dot LIMIT ?`);
    for (const r of stmt.iterate(...params, max)) yield r;
  }

  cities(state, prefix = '') {
    return this.db.prepare(
      `SELECT city, count(*) AS n FROM companies WHERE state = ? AND city LIKE ? AND status = 'A'
       GROUP BY city ORDER BY n DESC LIMIT 15`).all(String(state).toUpperCase(), String(prefix).toUpperCase() + '%');
  }

  states() {
    try { return JSON.parse(this.meta.states || '[]'); } catch { return []; }
  }

  stats() {
    const { states, ...rest } = this.meta;
    return rest;
  }
}
