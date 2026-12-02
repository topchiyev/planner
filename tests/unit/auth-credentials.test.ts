import assert from 'node:assert/strict';
import test from 'node:test';
import { loginInputSchema, passwordSchema } from '../../packages/contracts/src/auth.ts';
import { passwordChangeSchema, profileUpdateSchema } from '../../packages/contracts/src/accounts.ts';
import { reauthenticateMfaInputSchema } from '../../packages/contracts/src/mfa.ts';
import {
  createLoginRateLimit, csrfToken, hasValidCsrf, newToken, normalizeIdentifier, readSessionCookie, sessionCookie, tokenDigest,
} from '../../apps/backend/src/application/auth/credentials.ts';
import {
  createPasswordHasher, HashCapacityError, isPasswordVerifier, isPlankaPasswordVerifier,
} from '../../apps/backend/src/application/auth/password.ts';

test('password verification uses fresh salted scrypt and admits at most two derivations', async () => {
  const hasher = createPasswordHasher();
  const password = '  ä long p@sswörd 🔐  ';
  assert.equal(passwordSchema.safeParse('🔐'.repeat(128)).success, true);
  assert.equal(passwordSchema.safeParse('🔐'.repeat(129)).success, false);
  assert.equal(passwordSchema.safeParse('x'.repeat(11) + '\ud800').success, false);
  const first = hasher.encode(password);
  const second = hasher.encode(password);
  await assert.rejects(hasher.verify(password, null), HashCapacityError);
  const [a, b] = await Promise.all([first, second]);
  assert.match(a.salt, /^[0-9a-f]{32}$/u);
  assert.match(a.key, /^[0-9a-f]{64}$/u);
  assert.notEqual(a.salt, b.salt);
  assert.notEqual(a.key, b.key);
  assert.deepEqual(await Promise.all([hasher.verify(password, a), hasher.verify(password.trim(), a)]), [true, false]);
  assert.deepEqual(await Promise.all([hasher.verify(password, undefined), hasher.verify('short', a)]), [false, false]);
});

test('legacy verification accepts only canonical PLANKA 2.3.1 hashes and shares bounded hash capacity', async () => {
  // Fixed synthetic vectors generated independently with bcrypt 6.0.0 and a fixed test salt.
  const legacy = { version: 'planka-bcrypt-v1', hash: '$2b$10$abcdefghijklmnopqrstuu44plMRnsFGU75mYWUDNbruCJFlNo1NK' };
  assert.equal(isPlankaPasswordVerifier(legacy), true);
  assert.equal(isPasswordVerifier(legacy), false);
  const malformed = [
    legacy.hash.replace('$2b$', '$2a$'), legacy.hash.replace('$2b$', '$2y$'),
    legacy.hash.replace('$10$', '$04$'), legacy.hash.replace('$10$', '$31$'),
    legacy.hash.replace('uu', 'uv'), legacy.hash.slice(0, -1) + '/', legacy.hash + '\n',
    legacy.hash.slice(1),
  ].map((hash) => ({ ...legacy, hash }));
  for (const value of [...malformed, legacy.hash, { ...legacy, version: 'unknown' }, null]) {
    assert.equal(isPlankaPasswordVerifier(value), false);
  }

  const hasher = createPasswordHasher();
  const right = hasher.verify('été🔑', legacy);
  const wrong = hasher.verify('e\u0301té🔑', legacy);
  await assert.rejects(hasher.verify('été🔑', undefined), HashCapacityError);
  assert.deepEqual(await Promise.all([right, wrong]), [true, false]);
  assert.deepEqual(await Promise.all([hasher.verify('été🔑', malformed[3]), hasher.verify('x'.repeat(257), legacy)]), [false, false]);
});

test('legacy comparison preserves bcrypt UTF-8 bytes, including truncation and Node replacement encoding', async () => {
  const hasher = createPasswordHasher();
  const tagged = (hash: string) => ({ version: 'planka-bcrypt-v1', hash });
  const truncating = tagged('$2b$10$abcdefghijklmnopqrstuu7s9fRblVdiqC1B2Evk3IkhrNfGLMF3q');
  const prefix = 'a'.repeat(71);
  assert.deepEqual(await Promise.all([
    hasher.verify(prefix + '🦄different suffix', truncating),
    hasher.verify(prefix + 'ésuffix', truncating),
  ]), [true, false]);
  assert.equal(await hasher.verify('ab\0cd', tagged('$2b$10$abcdefghijklmnopqrstuulXMckEUFqZkjiE7/HJG7bnkx5jOHVlW')), true);
  assert.equal(await hasher.verify('a\ud800b', tagged('$2b$10$abcdefghijklmnopqrstuu55aE0tg3S3tGO99sD6kQcai7He3NGxG')), true);
});

test('existing-password inputs are bounded separately from the unchanged new-password policy', () => {
  const input = 'été🔑';
  const replacement = 'A new synthetic password';
  for (const [candidate, accepted] of [[input, true], ['x'.repeat(256), true], ['x'.repeat(257), false]] as const) {
    assert.equal(loginInputSchema.safeParse({ identifier: 'legacy@example.test', password: candidate }).success, accepted);
    assert.equal(passwordChangeSchema.safeParse({ currentPassword: candidate, password: replacement }).success, accepted);
    assert.equal(profileUpdateSchema.safeParse({ revision: 1, name: 'Synthetic', currentPassword: candidate }).success, accepted);
    assert.equal(reauthenticateMfaInputSchema.safeParse({ password: candidate, totpCode: '001234' }).success, accepted);
  }
  assert.equal(passwordChangeSchema.safeParse({ currentPassword: replacement, password: input }).success, false);
});

test('opaque cookies accept one canonical token and CSRF is bound to the exact session', () => {
  const token = newToken();
  const header = sessionCookie(token);
  const cookie = header.split(';', 1)[0];
  assert.match(header, /^__Host-planner-session=[A-Za-z0-9_-]{43}; Path=\/; Secure; HttpOnly; SameSite=Lax$/u);
  assert.equal(readSessionCookie(`another=example; ${cookie}`), token);
  assert.equal(readSessionCookie(`${cookie}; ${cookie}`), null);
  assert.equal(readSessionCookie(`__Host-planner-session=${token}=`), null);
  assert.equal(tokenDigest(token).length, 64);
  assert.equal(hasValidCsrf(token, csrfToken(token)), true);
  assert.equal(hasValidCsrf(newToken(), csrfToken(token)), false);
  assert.equal(hasValidCsrf(token, [csrfToken(token)]), false);
});

test('login limits normalized identifiers and source addresses independently and expires buckets', () => {
  let now = 0;
  const rate = createLoginRateLimit({ now: () => now, windowMs: 100, maximumBuckets: 64 });
  assert.equal(normalizeIdentifier('  Éxample  '), normalizeIdentifier('e\u0301xample'));
  for (let index = 0; index < 5; index++) assert.equal(rate('one', `192.0.2.${index + 1}`), true);
  assert.equal(rate('one', '192.0.2.9'), false);
  for (let index = 0; index < 30; index++) assert.equal(rate(`other-${index}`, '192.0.2.11'), true);
  assert.equal(rate('independent-user', '192.0.2.11'), false);
  assert.equal(rate('independent-user', '192.0.2.12'), true);
  now = 100;
  assert.equal(rate('one', '192.0.2.11'), true);
});
