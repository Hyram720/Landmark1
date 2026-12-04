// Loads posted directly by brokers, owners and shippers, plus driver interest.
import crypto from 'node:crypto';
import { parseIdentifier } from './census.js';

export const EQUIPMENT = ['Dry Van', 'Reefer', 'Flatbed', 'Step Deck', 'RGN / Lowboy', 'Conestoga',
  'Power Only', 'Box Truck', 'Hotshot', 'Car Hauler', 'Tanker', 'Hopper / Bulk', 'Container', 'Other'];
export const ROLES = ['broker', 'owner', 'shipper'];

export class ValidationError extends Error {
  constructor(errors) { super('Validation failed'); this.errors = errors; }
}

const STATE_RE = /^[A-Z]{2}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PHONE_RE = /^[0-9()+\-.\s]{7,20}$/;

function clean(v, max) {
  if (v === undefined || v === null) return null;
  const s = String(v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  return s === '' ? null : s.slice(0, max);
}
function num(v, min, max) {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(String(v).replace(/[$,\s]/g, ''));
  if (!Number.isFinite(n) || n < min || n > max) return NaN;
  return Math.round(n);
}
const today = () => new Date().toISOString().slice(0, 10);

export class Loads {
  constructor(db, census = null) {
    this.db = db;
    this.census = census;
  }

  // Check a USDOT / MC the poster or driver typed against the census.
  verify(dotRaw, mcRaw, wantBroker = false) {
    if (!this.census) return { verified: 0, dot: null, mc: null, note: 'Census not loaded' };
    let row = null;
    const dot = dotRaw ? parseIdentifier(dotRaw) : null;
    if (dot && (dot.kind === 'dot' || dot.kind === 'number')) row = this.census.byDot(dot.value);
    if (!row && mcRaw) {
      const mc = parseIdentifier(mcRaw);
      if (mc && mc.kind !== 'dot') row = this.census.q.byMc.get(String(mc.value), mc.prefix || 'MC') || null;
    }
    if (!row) return { verified: 0, dot: null, mc: null };
    const active = row.status === 'A' && (!row.mc_number || row.mc_status === 'A');
    const ok = active && (!wantBroker || row.is_broker === 1 || row.is_carrier === 1);
    return { verified: ok ? 1 : 0, dot: row.dot, mc: row.mc_number ? `${row.mc_prefix || 'MC'}-${row.mc_number}` : null, name: row.legal_name };
  }

  validateLoad(b) {
    const e = {};
    const v = {
      poster_role: clean(b.posterRole, 20),
      poster_name: clean(b.posterName, 80),
      poster_company: clean(b.posterCompany, 120),
      poster_phone: clean(b.posterPhone, 20),
      poster_dot_raw: clean(b.posterDot, 15),
      poster_mc_raw: clean(b.posterMc, 15),
      origin_city: clean(b.originCity, 60),
      origin_state: clean(b.originState, 20)?.toUpperCase() ?? null,
      origin_zip: clean(b.originZip, 10),
      dest_city: clean(b.destCity, 60),
      dest_state: clean(b.destState, 20)?.toUpperCase() ?? null,
      dest_zip: clean(b.destZip, 10),
      pickup_date: clean(b.pickupDate, 10),
      delivery_date: clean(b.deliveryDate, 10),
      equipment: clean(b.equipment, 30),
      full_partial: clean(b.fullPartial, 10) || 'full',
      weight_lbs: num(b.weightLbs, 1, 200000),
      length_ft: num(b.lengthFt, 1, 100),
      miles: num(b.miles, 1, 6000),
      rate_usd: num(b.rateUsd, 1, 100000),
      commodity: clean(b.commodity, 80),
      notes: clean(b.notes, 1000),
    };
    if (!ROLES.includes(v.poster_role)) e.posterRole = 'Choose broker, owner or shipper.';
    if (!v.poster_name) e.posterName = 'Enter your name.';
    if (!v.poster_phone || !PHONE_RE.test(v.poster_phone)) e.posterPhone = 'Enter a phone number drivers can call.';
    if (v.poster_role === 'broker' && !v.poster_mc_raw && !v.poster_dot_raw) e.posterMc = 'Brokers must give an MC or USDOT number.';
    if (!v.origin_city) e.originCity = 'Enter the pickup city.';
    if (!v.origin_state || !STATE_RE.test(v.origin_state)) e.originState = 'Use a 2-letter state code.';
    if (!v.dest_city) e.destCity = 'Enter the delivery city.';
    if (!v.dest_state || !STATE_RE.test(v.dest_state)) e.destState = 'Use a 2-letter state code.';
    if (!v.pickup_date || !DATE_RE.test(v.pickup_date)) e.pickupDate = 'Pick a pickup date.';
    else if (v.pickup_date < today()) e.pickupDate = 'Pickup date is in the past.';
    if (v.delivery_date && (!DATE_RE.test(v.delivery_date) || v.delivery_date < (v.pickup_date || ''))) e.deliveryDate = 'Delivery must be on or after pickup.';
    if (!EQUIPMENT.includes(v.equipment)) e.equipment = 'Choose an equipment type.';
    if (!['full', 'partial'].includes(v.full_partial)) e.fullPartial = 'Choose full or partial.';
    for (const k of ['weight_lbs', 'length_ft', 'miles', 'rate_usd']) {
      if (Number.isNaN(v[k])) e[k.replace(/_(\w)/g, (_, c) => c.toUpperCase())] = 'Enter a sensible number.';
    }
    if (Object.keys(e).length) throw new ValidationError(e);
    return v;
  }

  create(body) {
    const v = this.validateLoad(body);
    const ver = this.verify(v.poster_dot_raw, v.poster_mc_raw, v.poster_role === 'broker');
    const token = crypto.randomBytes(18).toString('base64url');
    const r = this.db.prepare(`INSERT INTO loads (poster_role, poster_name, poster_company, poster_dot,
      poster_mc, poster_phone, poster_verified, origin_city, origin_state, origin_zip, dest_city,
      dest_state, dest_zip, pickup_date, delivery_date, equipment, full_partial, weight_lbs,
      length_ft, miles, rate_usd, commodity, notes, manage_token)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      v.poster_role, v.poster_name, v.poster_company || ver.name || null,
      ver.dot ?? (v.poster_dot_raw ? Number(String(v.poster_dot_raw).replace(/\D/g, '')) || null : null),
      ver.mc ?? v.poster_mc_raw, v.poster_phone, ver.verified,
      v.origin_city.toUpperCase(), v.origin_state, v.origin_zip, v.dest_city.toUpperCase(), v.dest_state,
      v.dest_zip, v.pickup_date, v.delivery_date, v.equipment, v.full_partial, v.weight_lbs,
      v.length_ft, v.miles, v.rate_usd, v.commodity, v.notes, token);
    const id = Number(r.lastInsertRowid);
    return { load: this.publicView(this.get(id)), manageToken: token, verification: ver };
  }

  get(id) { return this.db.prepare('SELECT * FROM loads WHERE id = ?').get(Number(id)) || null; }

  publicView(r) {
    if (!r) return null;
    return {
      id: r.id, source: r.source, status: r.status, postedAt: r.created_at,
      poster: { role: r.poster_role, name: r.poster_name, company: r.poster_company, phone: r.poster_phone,
        dot: r.poster_dot, mc: r.poster_mc, verified: !!r.poster_verified },
      origin: { city: r.origin_city, state: r.origin_state, zip: r.origin_zip },
      dest: { city: r.dest_city, state: r.dest_state, zip: r.dest_zip },
      pickupDate: r.pickup_date, deliveryDate: r.delivery_date,
      equipment: r.equipment, fullPartial: r.full_partial,
      weightLbs: r.weight_lbs, lengthFt: r.length_ft, miles: r.miles, rateUsd: r.rate_usd,
      ratePerMile: r.rate_usd && r.miles ? Math.round((r.rate_usd / r.miles) * 100) / 100 : null,
      commodity: r.commodity, notes: r.notes,
      interestCount: this.db.prepare('SELECT count(*) AS n FROM load_interest WHERE load_id = ?').get(r.id).n,
    };
  }

  search(f = {}) {
    const where = ["status = 'open'", 'pickup_date >= ?'], params = [f.includePast ? '0000-00-00' : today()];
    const st = (s) => String(s).toUpperCase().slice(0, 2);
    if (f.originState) { where.push('origin_state = ?'); params.push(st(f.originState)); }
    if (f.originCity) { where.push('origin_city LIKE ?'); params.push(String(f.originCity).toUpperCase().trim() + '%'); }
    if (f.destState) { where.push('dest_state = ?'); params.push(st(f.destState)); }
    if (f.equipment && EQUIPMENT.includes(f.equipment)) { where.push('equipment = ?'); params.push(f.equipment); }
    if (f.pickupFrom && DATE_RE.test(f.pickupFrom)) { where.push('pickup_date >= ?'); params.push(f.pickupFrom); }
    if (f.pickupTo && DATE_RE.test(f.pickupTo)) { where.push('pickup_date <= ?'); params.push(f.pickupTo); }
    if (f.minRate) { where.push('rate_usd >= ?'); params.push(Number(f.minRate) || 0); }
    if (f.verifiedOnly === '1') where.push('poster_verified = 1');
    return this.db.prepare(`SELECT * FROM loads WHERE ${where.join(' AND ')} ORDER BY pickup_date, id DESC LIMIT 200`)
      .all(...params).map((r) => this.publicView(r));
  }

  checkToken(id, token) {
    const r = this.get(id);
    if (!r) return null;
    const a = Buffer.from(String(token || '')), b = Buffer.from(r.manage_token);
    return a.length === b.length && crypto.timingSafeEqual(a, b) ? r : false;
  }

  setStatus(id, token, status) {
    if (!['open', 'covered', 'cancelled'].includes(status)) throw new ValidationError({ status: 'Unknown status.' });
    const r = this.checkToken(id, token);
    if (!r) return r;
    this.db.prepare("UPDATE loads SET status = ?, updated_at = datetime('now') WHERE id = ?").run(status, r.id);
    return this.publicView(this.get(r.id));
  }

  addInterest(id, b) {
    const load = this.get(id);
    if (!load || load.status !== 'open') return null;
    const e = {};
    const v = {
      driver_name: clean(b.driverName, 80), driver_phone: clean(b.driverPhone, 20),
      driver_dot: clean(b.driverDot, 15), driver_mc: clean(b.driverMc, 15),
      truck_location: clean(b.truckLocation, 80), message: clean(b.message, 500),
    };
    if (!v.driver_name) e.driverName = 'Enter your name.';
    if (!v.driver_phone || !PHONE_RE.test(v.driver_phone)) e.driverPhone = 'Enter a phone number.';
    if (Object.keys(e).length) throw new ValidationError(e);
    const ver = this.verify(v.driver_dot, v.driver_mc);
    this.db.prepare(`INSERT INTO load_interest (load_id, driver_name, driver_phone, driver_dot, driver_mc,
      driver_verified, truck_location, message) VALUES (?,?,?,?,?,?,?,?)`).run(
      load.id, v.driver_name, v.driver_phone, ver.dot, ver.mc ?? v.driver_mc, ver.verified, v.truck_location, v.message);
    return { ok: true, verification: ver };
  }

  interest(id, token) {
    const r = this.checkToken(id, token);
    if (!r) return r;
    return {
      load: this.publicView(r),
      interest: this.db.prepare('SELECT * FROM load_interest WHERE load_id = ? ORDER BY id DESC').all(r.id).map((i) => ({
        id: i.id, at: i.created_at, name: i.driver_name, phone: i.driver_phone, dot: i.driver_dot,
        mc: i.driver_mc, verified: !!i.driver_verified, truckLocation: i.truck_location, message: i.message,
      })),
    };
  }
}
