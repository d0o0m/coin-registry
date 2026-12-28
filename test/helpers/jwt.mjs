// Makes real RS256 tokens shaped like Cloudflare Access's, for tests.
const enc = new TextEncoder();
const b64url = (bytes) => Buffer.from(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function makeSigner(kid = 'test-key') {
  const { privateKey, publicKey } = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true, ['sign', 'verify']
  );
  const jwk = { ...(await crypto.subtle.exportKey('jwk', publicKey)), kid };
  async function sign(payload, headerOverrides = {}) {
    const header = { alg: 'RS256', kid, typ: 'JWT', ...headerOverrides };
    const data = b64url(enc.encode(JSON.stringify(header))) + '.' + b64url(enc.encode(JSON.stringify(payload)));
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, enc.encode(data));
    return data + '.' + b64url(new Uint8Array(sig));
  }
  return { jwk, sign };
}

export const TEAM = 'cointeam.cloudflareaccess.com';
export const AUD = 'aud-production-123';

export function goodPayload(overrides = {}) {
  const now = Math.floor(Date.now() / 1000);
  return { aud: [AUD], email: 'owner@example.com', exp: now + 3600, iat: now, nbf: now - 5, iss: `https://${TEAM}`, sub: 'x', ...overrides };
}
