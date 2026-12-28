// Sign-in check (D-16). Cloudflare Access does the email login and then adds a
// signed token to every request it lets through (Cf-Access-Jwt-Assertion).
// The Worker never trusts that header blindly: it verifies the signature
// against Access's published keys, the audience, issuer and expiry, and then
// checks the email is the owner's.

const enc = new TextEncoder();
const dec = new TextDecoder();

export function base64UrlToBytes(s) {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function normaliseTeamDomain(teamDomain) {
  return String(teamDomain || '').trim().replace(/^https?:\/\//, '').replace(/\/+$/, '').toLowerCase();
}

export function splitList(value) {
  return String(value || '').split(/[\s,]+/).map((v) => v.trim()).filter(Boolean);
}

// Fetches Access's public keys, cached for an hour per Worker isolate.
const keyCache = new Map();
export async function fetchAccessKeys(teamDomain, fetchImpl = fetch) {
  const domain = normaliseTeamDomain(teamDomain);
  const hit = keyCache.get(domain);
  if (hit && hit.expires > Date.now()) return hit.keys;
  const res = await fetchImpl(`https://${domain}/cdn-cgi/access/certs`);
  if (!res.ok) throw new AuthError('Could not load the sign-in keys from Cloudflare Access', 503);
  const body = await res.json();
  const keys = Array.isArray(body.keys) ? body.keys : [];
  keyCache.set(domain, { keys, expires: Date.now() + 60 * 60 * 1000 });
  return keys;
}

export class AuthError extends Error {
  constructor(message, status = 403) {
    super(message);
    this.status = status;
  }
}

export async function verifyAccessJwt(token, { teamDomain, audiences, getKeys, now = Date.now() }) {
  if (!token) throw new AuthError('Not signed in through Cloudflare Access');
  const parts = token.split('.');
  if (parts.length !== 3) throw new AuthError('Malformed sign-in token');
  let header, payload;
  try {
    header = JSON.parse(dec.decode(base64UrlToBytes(parts[0])));
    payload = JSON.parse(dec.decode(base64UrlToBytes(parts[1])));
  } catch {
    throw new AuthError('Malformed sign-in token');
  }
  if (header.alg !== 'RS256') throw new AuthError('Unexpected sign-in token type');

  const keys = await getKeys();
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) throw new AuthError('Sign-in token key not recognised');
  const key = await crypto.subtle.importKey(
    'jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']
  );
  const ok = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5', key, base64UrlToBytes(parts[2]), enc.encode(parts[0] + '.' + parts[1])
  );
  if (!ok) throw new AuthError('Sign-in token signature is invalid');

  const nowSec = Math.floor(now / 1000);
  if (typeof payload.exp !== 'number' || payload.exp < nowSec - 30) throw new AuthError('Sign-in has expired');
  if (typeof payload.nbf === 'number' && payload.nbf > nowSec + 30) throw new AuthError('Sign-in token not valid yet');
  const expectedIss = `https://${normaliseTeamDomain(teamDomain)}`;
  if (payload.iss !== expectedIss) throw new AuthError('Sign-in token is from the wrong Access team');
  const tokenAuds = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!tokenAuds.some((a) => audiences.includes(a))) throw new AuthError('Sign-in token is for a different app');
  if (!payload.email) throw new AuthError('Sign-in token has no email');
  return payload;
}

export function isAllowedEmail(email, allowList) {
  const e = String(email || '').trim().toLowerCase();
  return !!e && splitList(allowList).map((x) => x.toLowerCase()).includes(e);
}

// The whole check for one request. Returns { email } or throws AuthError.
export async function authenticate(request, env, { getKeys } = {}) {
  const teamDomain = normaliseTeamDomain(env.TEAM_DOMAIN);
  const audiences = splitList(env.ACCESS_AUD);
  if (!teamDomain || audiences.length === 0 || splitList(env.OWNER_EMAILS).length === 0) {
    // Fail closed until setup is finished.
    throw new AuthError('Setup not finished: TEAM_DOMAIN, ACCESS_AUD and OWNER_EMAILS must be set (see SETUP.md)', 503);
  }
  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  const payload = await verifyAccessJwt(token, {
    teamDomain,
    audiences,
    getKeys: getKeys || (() => fetchAccessKeys(teamDomain)),
  });
  if (!isAllowedEmail(payload.email, env.OWNER_EMAILS)) {
    throw new AuthError('This email is not allowed to use the coin registry');
  }
  return { email: String(payload.email).toLowerCase() };
}
