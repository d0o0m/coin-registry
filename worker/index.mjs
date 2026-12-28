// The coin registry Worker (PLAN.md §0). Every request, page or API, passes
// the sign-in check first. Then /api/* is answered here and everything else is
// served from ./public.
import Ids from '../public/lib/ids.js';
import { authenticate, AuthError } from './auth.mjs';
import { ensureMigrated, migrationStatus } from './migrate.mjs';

const VERSION = 'phase-1a';
const MAX_RESERVE = 100;

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'geolocation=(), microphone=()',
};

function withHeaders(response, extra = {}) {
  const r = new Response(response.body, response);
  for (const [k, v] of Object.entries({ ...SECURITY_HEADERS, ...extra })) r.headers.set(k, v);
  return r;
}

function json(data, status = 200) {
  return withHeaders(new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  }));
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function deniedPage(message, status) {
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Coin registry</title>
<style>body{font:17px/1.5 system-ui,sans-serif;margin:0;padding:32px 20px;max-width:560px}</style></head>
<body><h1>Coin registry</h1><p>${escapeHtml(message)}</p>
<p><a href="/cdn-cgi/access/logout">Sign out and try another email</a></p></body></html>`;
  return withHeaders(new Response(html, {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  }));
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Changes must come from the app itself: a custom header (which another site
// can't add without our permission) and, when the browser sends it, our own Origin.
function checkSameApp(request) {
  if (request.method === 'GET' || request.method === 'HEAD') return;
  if (request.headers.get('X-Coin-Registry') !== '1') throw new HttpError(403, 'Request did not come from the app');
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) throw new HttpError(403, 'Request came from another site');
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    throw new HttpError(400, 'Expected a JSON body');
  }
}

async function getStatus(env) {
  const migrations = await migrationStatus(env.DB);
  const counters = ((await env.DB.prepare('SELECT prefix, next, width FROM counters ORDER BY prefix').all()).results || [])
    .map((c) => ({ prefix: c.prefix, next: c.next, nextId: Ids.formatId(c.prefix, c.next), widened: Ids.isWidened(c.prefix, c.next) }));
  const tables = ((await env.DB.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name"
  ).all()).results || []).map((t) => t.name);
  let photos = { ok: false };
  try {
    const list = await env.PHOTOS.list({ limit: 1 });
    photos = { ok: true, empty: !(list.objects && list.objects.length) };
  } catch (err) {
    photos = { ok: false, error: String(err && err.message || err) };
  }
  return { version: VERSION, database: { ok: true, tables, migrations }, photos, counters };
}

async function reserveIds(env, body) {
  const prefix = String(body.prefix || '').toUpperCase();
  const count = Number(body.count ?? 1);
  if (!Ids.isPrefix(prefix)) throw new HttpError(400, 'Unknown ID prefix');
  if (!Number.isInteger(count) || count < 1 || count > MAX_RESERVE) {
    throw new HttpError(400, `Count must be a whole number from 1 to ${MAX_RESERVE}`);
  }
  const note = body.note == null ? null : String(body.note).slice(0, 200);
  // One atomic statement: D1 runs writes one at a time, so no two calls can
  // ever be handed the same numbers (D-13).
  const row = await env.DB.prepare(
    'UPDATE counters SET next = next + ?1 WHERE prefix = ?2 RETURNING next - ?1 AS first'
  ).bind(count, prefix).first();
  if (!row) throw new HttpError(500, 'ID counter missing');
  const ids = [];
  for (let i = 0; i < count; i++) ids.push(Ids.formatId(prefix, row.first + i));
  await env.DB.batch(ids.map((id) =>
    env.DB.prepare('INSERT INTO id_reservations (id, prefix, note) VALUES (?, ?, ?)').bind(id, prefix, note)
  ));
  const lastNumber = row.first + count - 1;
  return { ids, widened: Ids.isWidened(prefix, lastNumber) };
}

async function listReservations(env, url) {
  const unusedOnly = url.searchParams.get('unused') === '1';
  const sql = 'SELECT id, prefix, reserved_at, used_at, note FROM id_reservations'
    + (unusedOnly ? ' WHERE used_at IS NULL' : '') + ' ORDER BY reserved_at DESC, id DESC LIMIT 500';
  return { reservations: (await env.DB.prepare(sql).all()).results || [] };
}

async function handleApi(request, env, url, user) {
  checkSameApp(request);
  await ensureMigrated(env.DB);
  const route = `${request.method} ${url.pathname}`;
  switch (route) {
    case 'GET /api/me':
      return json({ email: user.email });
    case 'GET /api/status':
      return json(await getStatus(env));
    case 'POST /api/ids/reserve':
      return json(await reserveIds(env, await readJson(request)));
    case 'GET /api/ids/reservations':
      return json(await listReservations(env, url));
    default:
      throw new HttpError(404, 'No such API route');
  }
}

export function createHandler(options = {}) {
  return {
    async fetch(request, env) {
      const url = new URL(request.url);
      const isApi = url.pathname === '/api' || url.pathname.startsWith('/api/');
      let user;
      try {
        user = await authenticate(request, env, options);
      } catch (err) {
        const status = err instanceof AuthError ? err.status : 403;
        const message = err instanceof AuthError ? err.message : 'Sign-in check failed';
        return isApi ? json({ error: message }, status) : deniedPage(message, status);
      }
      if (isApi) {
        try {
          return await handleApi(request, env, url, user);
        } catch (err) {
          if (err instanceof HttpError) return json({ error: err.message }, err.status);
          console.error(err);
          return json({ error: 'Something went wrong on the server' }, 500);
        }
      }
      const asset = await env.ASSETS.fetch(request);
      return withHeaders(asset, { 'Cache-Control': 'private, no-cache' });
    },
  };
}

export default createHandler();
