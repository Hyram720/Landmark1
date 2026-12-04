// Sun Dispatch v1 server. Zero dependencies: node:http + node:sqlite.
// Binds to 127.0.0.1 by default so nothing is exposed until the owner says so.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { openCensus, openApp, ROOT } from './db.js';
import { Census, FLEET_BUCKETS, shape } from './census.js';
import { Loads, EQUIPMENT, ValidationError } from './loads.js';
import { LoadBoard } from './loadboard/index.js';
import { CARGO_LABELS } from '../scripts/columns.js';
import { toCsv } from './csv.js';

export function createApp({ censusDb = openCensus(), appDb = openApp(), env = process.env } = {}) {
  const census = censusDb ? new Census(censusDb) : null;
  const loads = new Loads(appDb, census);
  const board = new LoadBoard(loads, env);
  const PUBLIC = path.join(ROOT, 'public');
  const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

  const send = (res, code, body, headers = {}) => {
    const isStr = typeof body === 'string' || Buffer.isBuffer(body);
    res.writeHead(code, {
      'Content-Type': isStr ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      ...headers,
    });
    res.end(isStr ? body : JSON.stringify(body));
  };

  const readBody = (req) => new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > 64 * 1024) { reject(Object.assign(new Error('Body too large'), { status: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch { reject(Object.assign(new Error('Invalid JSON'), { status: 400 })); }
    });
    req.on('error', reject);
  });

  const needCensus = (res) => {
    if (census) return false;
    send(res, 503, { error: 'Census database not built yet. Run `npm run fetch-data` then `npm run build-db`.' });
    return true;
  };

  const LEAD_COLUMNS = ['USDOT', 'MC', 'Legal name', 'DBA', 'Type', 'USDOT status', 'Authority', 'Phone',
    'Officer 1', 'Officer 2', 'Street', 'City', 'State', 'ZIP', 'Power units', 'Drivers', 'Added'];

  async function route(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname;
    const q = Object.fromEntries(url.searchParams);
    const m = (re) => p.match(re);
    let mm;

    if (req.method === 'GET' && p === '/api/health') return send(res, 200, { ok: true, census: !!census });

    if (req.method === 'GET' && p === '/api/meta') {
      return send(res, 200, {
        census: census ? census.stats() : null,
        states: census ? census.states() : [],
        equipment: EQUIPMENT,
        fleetBuckets: Object.keys(FLEET_BUCKETS),
        cargo: Object.entries(CARGO_LABELS).map(([k, label]) => ({ key: k.replace('crgo_', ''), label })),
        loadSources: board.sources(),
      });
    }

    if (req.method === 'GET' && p === '/api/lookup') {
      if (needCensus(res)) return;
      const r = census.lookup(q.q);
      return send(res, r.error ? 400 : 200, r);
    }

    if (req.method === 'GET' && (mm = m(/^\/api\/companies\/(\d{1,9})$/))) {
      if (needCensus(res)) return;
      const r = census.byDot(mm[1]);
      if (!r) return send(res, 404, { error: 'No company with that USDOT number.' });
      return send(res, 200, shape(r, { full: true }));
    }

    if (req.method === 'GET' && p === '/api/search') {
      if (needCensus(res)) return;
      const limit = Math.min(Math.max(Number(q.limit) || 50, 1), 100);
      const page = Math.max(Number(q.page) || 1, 1);
      const t0 = Date.now();
      const r = census.search(q, { limit, offset: (page - 1) * limit });
      return send(res, 200, { ...r, page, limit, ms: Date.now() - t0 });
    }

    if (req.method === 'GET' && p === '/api/cities') {
      if (needCensus(res)) return;
      if (!q.state) return send(res, 400, { error: 'state is required' });
      return send(res, 200, census.cities(q.state, q.prefix || ''));
    }

    if (req.method === 'GET' && p === '/api/leads.csv') {
      if (needCensus(res)) return;
      const max = Math.min(Number(q.max) || 5000, 25000);
      const rows = [LEAD_COLUMNS];
      for (const r of census.iterate(q, max)) {
        const s = shape(r);
        rows.push([r.dot, s.mc, r.legal_name, r.dba_name, s.types.join(' + '), s.usdotStatus, s.authority.label,
          r.phone, r.officer1, r.officer2, r.street, r.city, r.state, r.zip, r.power_units, r.drivers, s.added]);
      }
      const name = `leads-${new Date().toISOString().slice(0, 10)}.csv`;
      return send(res, 200, toCsv(rows), { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"` });
    }

    // Lead lists (saved filters)
    if (p === '/api/lists' && req.method === 'GET') {
      return send(res, 200, appDb.prepare('SELECT * FROM lead_lists ORDER BY id DESC').all()
        .map((l) => ({ ...l, filters: JSON.parse(l.filters) })));
    }
    if (p === '/api/lists' && req.method === 'POST') {
      const b = await readBody(req);
      const name = String(b.name || '').trim().slice(0, 80);
      if (!name) return send(res, 400, { errors: { name: 'Name the list.' } });
      const allowed = ['q', 'state', 'city', 'type', 'status', 'authority', 'operation', 'fleet', 'cargo', 'hazmat', 'addedSince', 'hasPhone', 'sort'];
      const filters = Object.fromEntries(allowed.filter((k) => b.filters?.[k]).map((k) => [k, String(b.filters[k]).slice(0, 80)]));
      const r = appDb.prepare('INSERT INTO lead_lists (name, filters) VALUES (?, ?)').run(name, JSON.stringify(filters));
      return send(res, 201, { id: Number(r.lastInsertRowid), name, filters });
    }
    if ((mm = m(/^\/api\/lists\/(\d+)$/)) && req.method === 'DELETE') {
      appDb.prepare('DELETE FROM lead_lists WHERE id = ?').run(Number(mm[1]));
      return send(res, 200, { ok: true });
    }

    // Featured listing requests ("pay to be found"); no payment is taken in v1.
    if (p === '/api/listing-requests' && req.method === 'POST') {
      const b = await readBody(req);
      const dot = Number(b.dot), name = String(b.contactName || '').trim().slice(0, 80);
      const phone = String(b.contactPhone || '').trim().slice(0, 20), plan = String(b.plan || '');
      const errors = {};
      if (!dot || (census && !census.byDot(dot))) errors.dot = 'Enter a USDOT number that exists in the FMCSA census.';
      if (!name) errors.contactName = 'Enter your name.';
      if (!/^[0-9()+\-.\s]{7,20}$/.test(phone)) errors.contactPhone = 'Enter a phone number.';
      if (!['featured', 'leads'].includes(plan)) errors.plan = 'Choose a plan.';
      if (Object.keys(errors).length) return send(res, 400, { errors });
      appDb.prepare('INSERT INTO listing_requests (dot, contact_name, contact_phone, plan, note) VALUES (?,?,?,?,?)')
        .run(dot, name, phone, plan, String(b.note || '').slice(0, 500) || null);
      return send(res, 201, { ok: true });
    }

    // Loads
    if (p === '/api/loads' && req.method === 'GET') return send(res, 200, await board.search(q));
    if (p === '/api/loads' && req.method === 'POST') return send(res, 201, loads.create(await readBody(req)));
    if ((mm = m(/^\/api\/loads\/(\d+)$/)) && req.method === 'GET') {
      const l = loads.publicView(loads.get(mm[1]));
      return l ? send(res, 200, l) : send(res, 404, { error: 'Load not found.' });
    }
    if ((mm = m(/^\/api\/loads\/(\d+)\/interest$/)) && req.method === 'POST') {
      const r = loads.addInterest(mm[1], await readBody(req));
      return r ? send(res, 201, r) : send(res, 404, { error: 'Load not found or no longer open.' });
    }
    if ((mm = m(/^\/api\/loads\/(\d+)\/manage$/)) && req.method === 'GET') {
      const r = loads.interest(mm[1], req.headers['x-manage-token'] || q.token);
      if (r === null) return send(res, 404, { error: 'Load not found.' });
      if (r === false) return send(res, 403, { error: 'Wrong manage code for this load.' });
      return send(res, 200, r);
    }
    if ((mm = m(/^\/api\/loads\/(\d+)\/status$/)) && req.method === 'POST') {
      const b = await readBody(req);
      const r = loads.setStatus(mm[1], req.headers['x-manage-token'] || b.token, b.status);
      if (r === null) return send(res, 404, { error: 'Load not found.' });
      if (r === false) return send(res, 403, { error: 'Wrong manage code for this load.' });
      return send(res, 200, r);
    }

    if (p.startsWith('/api/')) return send(res, 404, { error: 'Not found' });

    // Static files
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
    const rel = p === '/' ? 'index.html' : decodeURIComponent(p).replace(/^\/+/, '');
    const file = path.resolve(PUBLIC, rel);
    if (!file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      return send(res, 404, 'Not found');
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'",
    });
    fs.createReadStream(file).pipe(res);
  }

  return http.createServer(async (req, res) => {
    try { await route(req, res); }
    catch (e) {
      if (e instanceof ValidationError) return send(res, 400, { errors: e.errors });
      if (e.status) return send(res, e.status, { error: e.message });
      console.error(e);
      send(res, 500, { error: 'Something went wrong on the server. Check the terminal log.' });
    }
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.env.PORT) || 4310;
  const host = process.env.HOST || '127.0.0.1';
  const server = createApp();
  server.listen(port, host, () => {
    console.log(`Sun Dispatch running at http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`);
  });
}
