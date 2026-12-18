const { test } = require('node:test');
const assert = require('node:assert/strict');
process.env.JWT_SECRET = 'test-only-secret-for-totp-encryption-123456';
const { encodeBase32, codeAt, verifyCode, generateSecret, encryptSecret, decryptSecret } = require('../utils/totp');
const { recoveryCodes, hashRecovery, consumeFactor } = require('../utils/twoFactor');
const { User } = require('../models');

test('TOTP matches RFC 6238 SHA1 vectors truncated to six digits', () => {
  const secret = Buffer.from('12345678901234567890');
  for (const [seconds, expected] of [[59,'287082'],[1111111109,'081804'],[1111111111,'050471'],[1234567890,'005924'],[2000000000,'279037'],[20000000000,'353130']]) {
    assert.equal(codeAt(secret, Math.floor(seconds / 30)), expected);
  }
  assert.equal(encodeBase32(Buffer.from('foobar')), 'MZXW6YTBOI');
});
test('TOTP rejects replay, malformed and stale codes', () => {
  const secret = generateSecret();
  const now = 1700000000000;
  const step = Math.floor(now / 30000);
  const code = codeAt(secret, step);
  assert.equal(verifyCode(secret, code, now), step);
  assert.equal(verifyCode(secret, code, now, step), null);
  assert.equal(verifyCode(secret, 'abc123', now), null);
  assert.equal(verifyCode(secret, code, now + 120000), null);
});
test('encrypted authenticator secrets round-trip and reject tampering', () => {
  const secret = generateSecret();
  const encrypted = encryptSecret(secret);
  assert.deepEqual(decryptSecret(encrypted), secret);
  assert.notEqual(encryptSecret(secret), encrypted);
  const parts = encrypted.split(':');
  parts[1] = (parts[1][0] === '0' ? '1' : '0') + parts[1].slice(1);
  assert.throws(() => decryptSecret(parts.join(':')));
});
test('recovery codes are unique, hashed and consumed once', async () => {
  const codes = recoveryCodes();
  assert.equal(codes.length, 10);
  assert.equal(new Set(codes).size, 10);
  assert.match(codes[0], /^[A-F0-9]{24}$/);
  const hashes = new Set(codes.map(hashRecovery));
  const original = User.updateOne;
  User.updateOne = async (filter, update) => {
    if (!update.$pull || !hashes.has(filter.twoFactorRecovery)) return { modifiedCount: 0 };
    hashes.delete(update.$pull.twoFactorRecovery);
    return { modifiedCount: 1 };
  };
  try {
    const user = { _id: 'test-user', twoFactorSecret: encryptSecret(generateSecret()), twoFactorLastCounter: -1 };
    assert.equal(await consumeFactor(user, codes[0]), true);
    assert.equal(await consumeFactor(user, codes[0]), false);
  } finally { User.updateOne = original; }
});
