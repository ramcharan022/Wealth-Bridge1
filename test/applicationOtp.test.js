const test = require('node:test');
const assert = require('node:assert/strict');
process.env.APPLICATION_OTP_SECRET = 'test-only-application-otp-secret-0123456789';
const otp = require('../utils/applicationOtp');

test('application OTP is six digits and stored as a keyed digest', () => {
  const challenge = otp.generate('application-a', 'request-a');
  assert.match(challenge.code, /^\d{6}$/);
  assert.match(challenge.digest, /^[a-f0-9]{64}$/);
  assert.equal(challenge.digest, otp.digest('application-a', 'request-a', challenge.code));
});

test('application OTP digest is bound to application and request', () => {
  const original = otp.digest('application-a', 'request-a', '123456');
  assert.notEqual(original, otp.digest('application-b', 'request-a', '123456'));
  assert.notEqual(original, otp.digest('application-a', 'request-b', '123456'));
  assert.notEqual(original, otp.digest('application-a', 'request-a', '123457'));
});

test('application OTP delivery fails closed when email is disabled', async () => {
  const previous = process.env.EMAIL_ENABLED;
  process.env.EMAIL_ENABLED = 'false';
  try {
    await assert.rejects(otp.deliver('example@example.com', '123456'), /not configured/);
  } finally {
    if (previous === undefined) delete process.env.EMAIL_ENABLED;
    else process.env.EMAIL_ENABLED = previous;
  }
});
