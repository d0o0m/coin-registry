import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyAccessJwt, authenticate, isAllowedEmail, normaliseTeamDomain } from '../worker/auth.mjs';
import { makeSigner, TEAM, AUD, goodPayload } from './helpers/jwt.mjs';

const signer = await makeSigner();
const getKeys = async () => [signer.jwk];
const opts = { teamDomain: TEAM, audiences: [AUD], getKeys };

test('accepts a valid Access token', async () => {
  const p = await verifyAccessJwt(await signer.sign(goodPayload()), opts);
  assert.equal(p.email, 'owner@example.com');
});

test('rejects expired, wrong audience, wrong team and tampered tokens', async () => {
  const now = Math.floor(Date.now() / 1000);
  await assert.rejects(verifyAccessJwt(await signer.sign(goodPayload({ exp: now - 120 })), opts), /expired/);
  await assert.rejects(verifyAccessJwt(await signer.sign(goodPayload({ aud: ['other'] })), opts), /different app/);
  await assert.rejects(verifyAccessJwt(await signer.sign(goodPayload({ iss: 'https://evil.cloudflareaccess.com' })), opts), /wrong Access team/);
  const good = await signer.sign(goodPayload());
  const [h, , s] = good.split('.');
  const forged = Buffer.from(JSON.stringify(goodPayload({ email: 'thief@example.com' }))).toString('base64url');
  await assert.rejects(verifyAccessJwt(`${h}.${forged}.${s}`, opts), /signature/);
  await assert.rejects(verifyAccessJwt(await signer.sign(goodPayload(), { alg: 'none' }), opts), /type/);
  await assert.rejects(verifyAccessJwt('', opts), /Not signed in/);
});

test('rejects a token signed by a key Access did not publish', async () => {
  const other = await makeSigner('test-key'); // same kid, different key
  await assert.rejects(verifyAccessJwt(await other.sign(goodPayload()), opts), /signature/);
});

test('owner email check is exact and case-insensitive', () => {
  assert.ok(isAllowedEmail('Owner@Example.com', 'owner@example.com'));
  assert.ok(isAllowedEmail('b@x.ca', 'a@x.ca, b@x.ca'));
  assert.ok(!isAllowedEmail('owner@example.com.evil', 'owner@example.com'));
  assert.ok(!isAllowedEmail('', 'owner@example.com'));
});

test('team domain may be pasted with https:// or a trailing slash', () => {
  assert.equal(normaliseTeamDomain('https://CoinTeam.cloudflareaccess.com/'), TEAM);
});

test('fails closed until setup is finished', async () => {
  const req = new Request('https://x.workers.dev/', { headers: { 'Cf-Access-Jwt-Assertion': await signer.sign(goodPayload()) } });
  await assert.rejects(authenticate(req, {}, { getKeys }), (e) => e.status === 503);
  await assert.rejects(authenticate(req, { TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD }, { getKeys }), (e) => e.status === 503);
});

test('accepts the owner and refuses anyone else', async () => {
  const env = { TEAM_DOMAIN: TEAM, ACCESS_AUD: `${AUD}, aud-preview-456`, OWNER_EMAILS: 'owner@example.com' };
  const mk = async (p) => new Request('https://x.workers.dev/', { headers: { 'Cf-Access-Jwt-Assertion': await signer.sign(p) } });
  assert.deepEqual(await authenticate(await mk(goodPayload()), env, { getKeys }), { email: 'owner@example.com' });
  assert.ok(await authenticate(await mk(goodPayload({ aud: ['aud-preview-456'] })), env, { getKeys }));
  await assert.rejects(authenticate(await mk(goodPayload({ email: 'someone@else.com' })), env, { getKeys }), /not allowed/);
});
