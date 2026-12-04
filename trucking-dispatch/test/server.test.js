import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.js';
import { censusFixture, appFixture, validLoad } from './fixtures.js';

let server, base;
before(async () => {
  server = createApp({ censusDb: censusFixture(), appDb: appFixture(), env: {} });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const j = async (path, opts = {}) => {
  const res = await fetch(base + path, { ...opts, headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined });
  return { status: res.status, body: res.headers.get('content-type').includes('json') ? await res.json() : await res.text(), res };
};

test('meta, lookup, search, company', async () => {
  assert.equal((await j('/api/meta')).body.states.length, 2);
  assert.equal((await j('/api/lookup?q=MC111111')).body.matches[0].dot, 1000001);
  assert.equal((await j('/api/lookup?q=nope')).status, 400);
  const s = await j('/api/search?state=TX&type=broker');
  assert.equal(s.body.total, 1);
  assert.equal((await j('/api/companies/1000003')).body.name, 'PEACH STATE BROKERAGE');
  assert.equal((await j('/api/companies/9')).status, 404);
});

test('lead CSV export and saved lists', async () => {
  const csv = await j('/api/leads.csv?state=TX');
  assert.match(csv.res.headers.get('content-disposition'), /attachment/);
  assert.equal(csv.body.trim().split('\r\n').length, 1 + 4);
  const saved = await j('/api/lists', { method: 'POST', body: { name: 'TX', filters: { state: 'TX', evil: 'x' } } });
  assert.equal(saved.status, 201);
  assert.deepEqual(saved.body.filters, { state: 'TX' });
  assert.equal((await j('/api/lists')).body.length, 1);
});

test('post load, browse, interest, manage', async () => {
  const bad = await j('/api/loads', { method: 'POST', body: {} });
  assert.equal(bad.status, 400);
  assert.ok(bad.body.errors.posterName);
  const p = await j('/api/loads', { method: 'POST', body: validLoad() });
  assert.equal(p.status, 201);
  const id = p.body.load.id, token = p.body.manageToken;
  const board = await j('/api/loads?originState=GA');
  assert.equal(board.body.results.length, 1);
  assert.equal(board.body.results[0].poster.verified, true);
  assert.equal(JSON.stringify(board.body).includes(token), false, 'manage token must never leak on the board');
  assert.equal((await j(`/api/loads/${id}/interest`, { method: 'POST', body: { driverName: 'Sam', driverPhone: '2145550101' } })).status, 201);
  assert.equal((await j(`/api/loads/${id}/manage`, { headers: { 'X-Manage-Token': 'nope' } })).status, 403);
  const m = await j(`/api/loads/${id}/manage`, { headers: { 'X-Manage-Token': token } });
  assert.equal(m.body.interest[0].name, 'Sam');
  const st = await j(`/api/loads/${id}/status`, { method: 'POST', headers: { 'X-Manage-Token': token }, body: { status: 'covered' } });
  assert.equal(st.body.status, 'covered');
});

test('static files and path traversal', async () => {
  const r = await fetch(base + '/');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal((await fetch(base + '/..%2Fpackage.json')).status, 404);
  assert.equal((await fetch(base + '/%2e%2e/src/server.js')).status, 404);
});

test('listing request validation', async () => {
  assert.equal((await j('/api/listing-requests', { method: 'POST', body: { dot: 9 } })).status, 400);
  assert.equal((await j('/api/listing-requests', { method: 'POST', body: { dot: 1000003, contactName: 'Pat', contactPhone: '4045550103', plan: 'featured' } })).status, 201);
});
