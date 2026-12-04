import { DatabaseSync } from 'node:sqlite';
import { CENSUS_SCHEMA, CENSUS_INDEXES, APP_SCHEMA } from '../src/schema.js';

export function censusFixture() {
  const db = new DatabaseSync(':memory:');
  db.exec(CENSUS_SCHEMA);
  const ins = db.prepare(`INSERT INTO companies (dot, legal_name, dba_name, status, operation, entity, is_carrier, is_broker,
    is_shipper, is_forwarder, classdef, mc_number, mc_prefix, mc_status, dockets, phone, officer1, street, city, state, zip,
    power_units, drivers, hazmat, add_date, cargo) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const rows = [
    [1000001, 'LONE STAR FREIGHT LLC', null, 'A', 'A', 'C', 1, 0, 0, 0, 'AUTHORIZED FOR HIRE', '111111', 'MC', 'A', '[{"prefix":"MC","number":"111111","status":"A"}]', '2145550101', 'JANE DOE', '1 MAIN ST', 'DALLAS', 'TX', '75201', 1, 1, 0, '20260901', 'genfreight,coldfood'],
    [1000002, 'BIG RIG LOGISTICS INC', 'BRL', 'A', 'A', 'C;B', 1, 1, 0, 0, 'AUTHORIZED FOR HIRE', '222222', 'MC', 'A', '[{"prefix":"MC","number":"222222","status":"A"}]', '7135550102', 'JOHN ROE', '2 OAK AVE', 'HOUSTON', 'TX', '77001', 120, 130, 1, '20100105', 'genfreight'],
    [1000003, 'PEACH STATE BROKERAGE', null, 'A', 'A', 'B', 0, 1, 0, 0, null, '333333', 'MC', 'A', '[{"prefix":"MC","number":"333333","status":"A"}]', '4045550103', null, '3 PINE RD', 'ATLANTA', 'GA', '30301', 0, 0, 0, '20190310', null],
    [1000004, 'GONE TRUCKING', null, 'I', 'A', 'C', 1, 0, 0, 0, 'AUTHORIZED FOR HIRE', '444444', 'MC', 'I', '[{"prefix":"MC","number":"444444","status":"I"}]', null, null, '4 ELM', 'DALLAS', 'TX', '75202', 3, 3, 0, '20050101', null],
    [1000005, 'NO DOCKET HAULING', null, 'A', 'A', 'C', 1, 0, 0, 0, 'AUTHORIZED FOR HIRE', null, null, null, null, '2145550105', null, '5 ASH', 'DALLAS', 'TX', '75203', 4, 4, 0, '20250601', null],
    [1000006, 'FARM PRIVATE CARRIER', null, 'A', 'C', 'C', 1, 0, 0, 0, 'PRIVATE PROPERTY', null, null, null, null, '5125550106', null, '6 FARM RD', 'AUSTIN', 'TX', '73301', 2, 2, 0, '20150101', 'grainfeed'],
  ];
  for (const r of rows) ins.run(...r);
  db.exec(CENSUS_INDEXES);
  db.exec(`INSERT INTO meta VALUES ('rows','6'),('active','5'),('states','[["GA",1],["TX",4]]')`);
  return db;
}

export function appFixture() {
  const db = new DatabaseSync(':memory:');
  db.exec(APP_SCHEMA);
  return db;
}

export const inDays = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
export const validLoad = (over = {}) => ({
  posterRole: 'broker', posterName: 'Pat Broker', posterPhone: '404-555-0103', posterMc: 'MC-333333',
  originCity: 'Atlanta', originState: 'GA', destCity: 'Dallas', destState: 'TX',
  pickupDate: inDays(1), equipment: 'Dry Van', miles: '780', rateUsd: '$2,100', ...over,
});
