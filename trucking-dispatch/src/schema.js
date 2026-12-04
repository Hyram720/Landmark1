// SQLite schemas. census.db is rebuilt from the FMCSA file and is read-only
// at runtime; app.db holds everything users create (loads, interest, lists).
export const CENSUS_SCHEMA = `
CREATE TABLE IF NOT EXISTS companies (
  dot INTEGER PRIMARY KEY,
  legal_name TEXT, dba_name TEXT,
  status TEXT,              -- USDOT status: A active, I inactive, P pending
  operation TEXT,           -- A interstate, B intrastate hazmat, C intrastate non-hazmat
  entity TEXT,              -- raw carship codes, e.g. "C;B"
  is_carrier INTEGER, is_broker INTEGER, is_shipper INTEGER, is_forwarder INTEGER,
  classdef TEXT, org TEXT,
  mc_number TEXT, mc_prefix TEXT, mc_status TEXT,  -- first MC/MX/FF docket
  dockets TEXT,             -- JSON [{prefix, number, status}]
  phone TEXT, cell TEXT, fax TEXT, officer1 TEXT, officer2 TEXT,
  street TEXT, city TEXT, state TEXT, zip TEXT, country TEXT,
  mail_street TEXT, mail_city TEXT, mail_state TEXT, mail_zip TEXT,
  power_units INTEGER, truck_units INTEGER, drivers INTEGER, cdl INTEGER,
  hazmat INTEGER, safety_rating TEXT, safety_rating_date TEXT,
  mcs150_date TEXT, add_date TEXT,
  cargo TEXT                -- comma list of cargo keys
);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
`;

export const CENSUS_INDEXES = `
CREATE INDEX IF NOT EXISTS idx_state_city ON companies(state, city);
CREATE INDEX IF NOT EXISTS idx_mc ON companies(mc_number);
CREATE INDEX IF NOT EXISTS idx_broker_state ON companies(is_broker, status, state);
CREATE INDEX IF NOT EXISTS idx_power ON companies(power_units);
CREATE INDEX IF NOT EXISTS idx_add_date ON companies(add_date);
CREATE INDEX IF NOT EXISTS idx_state_status_power ON companies(state, status, power_units);
CREATE VIRTUAL TABLE IF NOT EXISTS companies_fts USING fts5(
  legal_name, dba_name, content='companies', content_rowid='dot', tokenize='unicode61'
);
INSERT INTO companies_fts(companies_fts) VALUES('rebuild');
`;

export const APP_SCHEMA = `
CREATE TABLE IF NOT EXISTS loads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  source TEXT NOT NULL DEFAULT 'direct',   -- 'direct' or a partner id later
  external_id TEXT,
  status TEXT NOT NULL DEFAULT 'open',     -- open | covered | cancelled
  poster_role TEXT NOT NULL,               -- broker | owner | shipper
  poster_name TEXT NOT NULL, poster_company TEXT,
  poster_dot INTEGER, poster_mc TEXT, poster_phone TEXT NOT NULL,
  poster_verified INTEGER NOT NULL DEFAULT 0,
  origin_city TEXT NOT NULL, origin_state TEXT NOT NULL, origin_zip TEXT,
  dest_city TEXT NOT NULL, dest_state TEXT NOT NULL, dest_zip TEXT,
  pickup_date TEXT NOT NULL, delivery_date TEXT,
  equipment TEXT NOT NULL, full_partial TEXT NOT NULL DEFAULT 'full',
  weight_lbs INTEGER, length_ft INTEGER, miles INTEGER,
  rate_usd INTEGER, commodity TEXT, notes TEXT,
  manage_token TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_loads_open ON loads(status, pickup_date);
CREATE INDEX IF NOT EXISTS idx_loads_origin ON loads(origin_state, origin_city);

CREATE TABLE IF NOT EXISTS load_interest (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  load_id INTEGER NOT NULL REFERENCES loads(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  driver_name TEXT NOT NULL, driver_phone TEXT NOT NULL,
  driver_dot INTEGER, driver_mc TEXT, driver_verified INTEGER NOT NULL DEFAULT 0,
  truck_location TEXT, message TEXT
);

CREATE TABLE IF NOT EXISTS lead_lists (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  name TEXT NOT NULL, filters TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS listing_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  dot INTEGER NOT NULL, contact_name TEXT NOT NULL, contact_phone TEXT NOT NULL,
  plan TEXT NOT NULL, note TEXT
);
`;
