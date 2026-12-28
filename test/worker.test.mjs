import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHandler } from '../worker/index.mjs';
import { _resetMigratedFlag } from '../worker/migrate.mjs';
import { createD1 } from './helpers/d1.mjs';
import { makeSigner, TEAM, AUD, goodPayload } from './helpers/jwt.mjs';

const signer = await makeSigner();
const worker = createHandler({ getKeys: async () => [signer.jwk] });
const BASE = 'https://coin-registry.example.workers.dev';

function makeEnv() {
  _resetMigratedFlag();
  return {
    TEAM_DOMAIN: TEAM,
    ACCESS_AUD: AUD,
    OWNER_EMAILS: 'owner@example.com',
    DB: createD1(),
    PHOTOS: { list: async () => ({ objects: [] }) },
    ASSETS: { fetch: async () => new Response('<!DOCTYPE html><title>app</title>', { headers: { 'Content-Type': 'text/html' } }) },
  };
}

async function call(env, path, { method = 'GET', body, token, headers = {} } = {}) {
  const h = new Headers(headers);
  if (token !== null) h.set('Cf-Access-Jwt-Assertion', token ?? await signer.sign(goodPayload()));
  if (body !== undefined) h.set('Content-Type', 'application/json');
  const res = await worker.fetch(new Request(BASE + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }), env);
  const type = res.headers.get('Content-Type') || '';
  return { res, data: type.includes('json') ? await res.json() : await res.text() };
}

const APP = { 'X-Coin-Registry': '1', Origin: BASE };

test('the page and the API refuse anyone without a valid sign-in', async () => {
  const env = makeEnv();
  const page = await call(env, '/', { token: null });
  assert.equal(page.res.status, 403);
  assert.match(page.data, /Not signed in/);
  const api = await call(env, '/api/status', { token: null });
  assert.equal(api.res.status, 403);
  const stranger = await call(env, '/api/me', { token: await signer.sign(goodPayload({ email: 'stranger@example.com' })) });
  assert.equal(stranger.res.status, 403);
});

test('everything is closed until the secrets are set', async () => {
  const env = makeEnv();
  delete env.OWNER_EMAILS;
  const r = await call(env, '/');
  assert.equal(r.res.status, 503);
  assert.match(r.data, /Setup not finished/);
});

test('the owner gets the page and their email', async () => {
  const env = makeEnv();
  const page = await call(env, '/');
  assert.equal(page.res.status, 200);
  assert.equal(page.res.headers.get('X-Frame-Options'), 'DENY');
  const me = await call(env, '/api/me');
  assert.deepEqual(me.data, { email: 'owner@example.com' });
});

test('status reports the database, photo storage and next IDs', async () => {
  const env = makeEnv();
  const { res, data } = await call(env, '/api/status');
  assert.equal(res.status, 200);
  assert.equal(data.database.ok, true);
  assert.deepEqual(data.database.migrations.pending, []);
  assert.ok(data.database.tables.includes('items'));
  assert.equal(data.photos.ok, true);
  assert.equal(data.counters.find((c) => c.prefix === 'PB').nextId, 'PB-001');
});

test('reserving IDs hands out each number once, in order', async () => {
  const env = makeEnv();
  const a = await call(env, '/api/ids/reserve', { method: 'POST', body: { prefix: 'PB', count: 3 }, headers: APP });
  assert.deepEqual(a.data.ids, ['PB-001', 'PB-002', 'PB-003']);
  const b = await call(env, '/api/ids/reserve', { method: 'POST', body: { prefix: 'pb' }, headers: APP });
  assert.deepEqual(b.data.ids, ['PB-004']);
  const all = await Promise.all([1, 2, 3, 4, 5].map(() =>
    call(env, '/api/ids/reserve', { method: 'POST', body: { prefix: 'PB', count: 2 }, headers: APP })));
  const ids = all.flatMap((r) => r.data.ids);
  assert.equal(new Set(ids).size, 10);
  const list = await call(env, '/api/ids/reservations?unused=1');
  assert.equal(list.data.reservations.length, 14);
  const status = await call(env, '/api/status');
  assert.equal(status.data.counters.find((c) => c.prefix === 'PB').nextId, 'PB-015');
});

test('reserve refuses bad input and requests from other sites', async () => {
  const env = makeEnv();
  const bad = (body, headers = APP) => call(env, '/api/ids/reserve', { method: 'POST', body, headers });
  assert.equal((await bad({ prefix: 'ZZ' })).res.status, 400);
  assert.equal((await bad({ prefix: 'PB', count: 0 })).res.status, 400);
  assert.equal((await bad({ prefix: 'PB', count: 101 })).res.status, 400);
  assert.equal((await bad({ prefix: 'PB', count: 2.5 })).res.status, 400);
  assert.equal((await bad({ prefix: 'PB' }, {})).res.status, 403);
  assert.equal((await bad({ prefix: 'PB' }, { 'X-Coin-Registry': '1', Origin: 'https://evil.example' })).res.status, 403);
  const status = await call(env, '/api/status');
  assert.equal(status.data.counters.find((c) => c.prefix === 'PB').nextId, 'PB-001');
});

test('unknown API routes are a clean 404', async () => {
  const env = makeEnv();
  const r = await call(env, '/api/nope');
  assert.equal(r.res.status, 404);
});
