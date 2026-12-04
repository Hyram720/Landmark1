import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, toCsv } from '../src/csv.js';
import { Census, parseIdentifier } from '../src/census.js';
import { Loads, ValidationError } from '../src/loads.js';
import { censusFixture, appFixture, validLoad, inDays } from './fixtures.js';

test('csv parser handles quotes, commas and newlines', () => {
  const rows = parseCsv('a,b,c\n"x, y","he said ""hi""","line1\nline2"\n1,,3\n');
  assert.deepEqual(rows, [['a', 'b', 'c'], ['x, y', 'he said "hi"', 'line1\nline2'], ['1', '', '3']]);
});

test('csv export escapes and blocks formula injection', () => {
  assert.equal(toCsv([['=SUM(A1)', 'a,b', null]]), "'=SUM(A1),\"a,b\",\r\n");
});

test('parseIdentifier understands USDOT and MC forms', () => {
  assert.deepEqual(parseIdentifier('MC-012345'), { kind: 'mc', prefix: 'MC', value: '12345' });
  assert.deepEqual(parseIdentifier('mc 12345'), { kind: 'mc', prefix: 'MC', value: '12345' });
  assert.deepEqual(parseIdentifier('USDOT 1000001'), { kind: 'dot', value: 1000001 });
  assert.deepEqual(parseIdentifier('1000001'), { kind: 'number', value: '1000001' });
  assert.equal(parseIdentifier('hello'), null);
});

test('lookup by USDOT, MC and bare number', () => {
  const c = new Census(censusFixture());
  assert.equal(c.lookup('1000002').matches[0].name, 'BIG RIG LOGISTICS INC');
  const mc = c.lookup('MC-333333').matches;
  assert.equal(mc[0].dot, 1000003);
  assert.equal(mc[0].authority.level, 'ok');
  assert.ok(c.lookup('333333').matches.some((m) => m.dot === 1000003));
  assert.equal(c.lookup('MC-999999').matches.length, 0);
  assert.ok(c.lookup('???').error);
});

test('authority verdicts', () => {
  const c = new Census(censusFixture());
  const v = (dot) => c.lookup(String(dot)).matches.find((m) => m.dot === dot).authority;
  assert.equal(v(1000001).label, 'Active authority');
  assert.equal(v(1000004).level, 'bad');
  assert.equal(v(1000005).label, 'No MC docket');
  assert.equal(v(1000006).level, 'ok');
});

test('directory search filters', () => {
  const c = new Census(censusFixture());
  const names = (f) => c.search(f).results.map((r) => r.dot);
  assert.deepEqual(names({ state: 'TX', type: 'broker' }), [1000002]);
  assert.deepEqual(names({ state: 'tx', city: 'dallas' }).sort(), [1000001, 1000005]);
  assert.deepEqual(names({ state: 'TX', status: 'inactive' }), [1000004]);
  assert.deepEqual(names({ fleet: '51-250' }), [1000002]);
  assert.deepEqual(names({ fleet: '1' }), [1000001]);
  assert.deepEqual(names({ authority: 'none', state: 'TX' }).sort(), [1000005, 1000006]);
  assert.deepEqual(names({ q: 'lone star' }), [1000001]);
  assert.deepEqual(names({ q: 'peach' }), [1000003]);
  assert.deepEqual(names({ cargo: 'coldfood' }), [1000001]);
  assert.deepEqual(names({ addedSince: '2025-01-01', sort: 'newest' }), [1000001, 1000005]);
  assert.deepEqual(names({ type: 'carrier-only', state: 'TX', operation: 'intrastate' }), [1000006]);
  assert.equal(c.search({}).total, 5);
});

test('posting a load validates and verifies the poster', () => {
  const loads = new Loads(appFixture(), new Census(censusFixture()));
  assert.throws(() => loads.create(validLoad({ originState: 'Georgia', posterPhone: '' })), (e) => {
    assert.ok(e instanceof ValidationError);
    assert.ok(e.errors.originState && e.errors.posterPhone);
    return true;
  });
  assert.throws(() => loads.create(validLoad({ pickupDate: '2000-01-01' })), ValidationError);
  assert.throws(() => loads.create(validLoad({ posterMc: '', posterDot: '' })), ValidationError);
  const r = loads.create(validLoad());
  assert.equal(r.load.poster.verified, true);
  assert.equal(r.load.poster.company, 'PEACH STATE BROKERAGE');
  assert.equal(r.load.rateUsd, 2100);
  assert.equal(r.load.ratePerMile, 2.69);
  const unverified = loads.create(validLoad({ posterMc: 'MC-444444' }));
  assert.equal(unverified.load.poster.verified, false);
});

test('driver board search, interest and manage token', () => {
  const loads = new Loads(appFixture(), new Census(censusFixture()));
  const a = loads.create(validLoad());
  loads.create(validLoad({ originState: 'TX', originCity: 'Houston', destState: 'GA', equipment: 'Reefer', pickupDate: inDays(3) }));
  assert.equal(loads.search({}).length, 2);
  assert.equal(loads.search({ originState: 'tx' }).length, 1);
  assert.equal(loads.search({ equipment: 'Reefer', originCity: 'hou' }).length, 1);
  assert.equal(loads.search({ minRate: 5000 }).length, 0);

  assert.throws(() => loads.addInterest(a.load.id, { driverName: '' }), ValidationError);
  const i = loads.addInterest(a.load.id, { driverName: 'Sam Driver', driverPhone: '214 555 0101', driverDot: '1000001' });
  assert.equal(i.verification.verified, 1);
  assert.equal(loads.interest(a.load.id, 'wrong'), false);
  const m = loads.interest(a.load.id, a.manageToken);
  assert.equal(m.interest.length, 1);
  assert.equal(m.interest[0].verified, true);
  assert.equal(loads.setStatus(a.load.id, a.manageToken, 'covered').status, 'covered');
  assert.equal(loads.search({}).length, 1);
  assert.equal(loads.addInterest(a.load.id, { driverName: 'x', driverPhone: '2145550101' }), null);
});
