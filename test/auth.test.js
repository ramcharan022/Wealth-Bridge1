const { after, before, beforeEach, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const jwt = require('jsonwebtoken');

process.env.EMAIL_ENABLED = 'false';
process.env.LOGIN_EMAIL_OTP_ENABLED = 'false';
process.env.JWT_SECRET = 'unit-test-secret-that-is-long-enough-for-jwt-signing';
const { app, authRateLimiter } = require('../server');
const { ActivityLog, Application, Notification, User } = require('../models');

const RevokedSession = require('mongoose').model('RevokedSession');
const { digest } = require('../utils/revokedSessions');
const revoked = new Set();
const originalExists = RevokedSession.exists;
const originalUpdateOne = RevokedSession.updateOne;
const originalUserFindOne = User.findOne;

let server;
let baseUrl;
const originalFindById = User.findById;
const originalApplicationFindById = Application.findById;
const originalApplicationFindOne = Application.findOne;
const originalActivityCreate = ActivityLog.create;
const originalNotificationCreate = Notification.create;

const makeToken = (id) => jwt.sign(
  { sub: id },
  process.env.JWT_SECRET,
  { expiresIn: '5m', issuer: 'wealthbridge' }
);
const request = (path, token, options = {}) => fetch(`${baseUrl}${path}`, {
  ...options,
  headers: {
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {})
  }
});

before(async () => {
  RevokedSession.exists = async ({ digest }) => revoked.has(digest) ? { _id: 'revoked' } : null;
  RevokedSession.updateOne = async ({ digest }) => { revoked.add(digest); return { acknowledged: true }; };
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(async () => {
  await authRateLimiter.resetKey('::ffff:127.0.0.1');
  await authRateLimiter.resetKey('127.0.0.1');
});

after(async () => {
  RevokedSession.exists = originalExists;
  RevokedSession.updateOne = originalUpdateOne;
  User.findOne = originalUserFindOne;
  User.findById = originalFindById;
  Application.findById = originalApplicationFindById;
  Application.findOne = originalApplicationFindOne;
  ActivityLog.create = originalActivityCreate;
  Notification.create = originalNotificationCreate;
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

test('admin APIs reject unauthenticated requests', async () => {
  const response = await request('/api/admin/stats');
  assert.equal(response.status, 401);
});

test('a normal user cannot access admin APIs', async () => {
  User.findById = () => ({
    select: async () => ({ _id: 'user-id', name: 'Test User', email: 'person@gmail.com', role: 'user', status: 'active', isVerified: true })
  });
  const response = await request('/api/admin/stats', makeToken('user-id'));
  assert.equal(response.status, 403);
});

test('public registration rejects admin account creation and non-Gmail user email', async () => {
  const adminResponse = await request('/api/auth/register', null, {
    method: 'POST',
    body: JSON.stringify({ name: 'Admin Example', email: 'admin@admin.com', password: 'a-very-long-password', role: 'admin' })
  });
  assert.equal(adminResponse.status, 400);

  const emailResponse = await request('/api/auth/register', null, {
    method: 'POST',
    body: JSON.stringify({ name: 'User Example', email: 'person@example.com', password: 'a-long-password', role: 'user' })
  });
  assert.equal(emailResponse.status, 400);
  const errorBody = await emailResponse.json();
  assert.equal(JSON.stringify(errorBody).includes('a-long-password'), false);
});

test('user application lookup is scoped to the authenticated owner', async () => {
  User.findById = () => ({
    select: async () => ({ _id: 'user-id', name: 'Test User', email: 'person@gmail.com', role: 'user', status: 'active', isVerified: true })
  });
  let filter;
  Application.findOne = (query) => {
    filter = query;
    return {
      populate() { return this; },
      then(resolve, reject) { return Promise.resolve(null).then(resolve, reject); }
    };
  };
  const response = await request('/api/applications/application-id', makeToken('user-id'));
  assert.equal(response.status, 404);
  assert.equal(String(filter.applicant), 'user-id');
});

test('document uploads reject spoofed MIME types and clean up rejected files', async () => {
  User.findById = () => ({
    select: async () => ({ _id: 'user-id', name: 'Test User', email: 'person@gmail.com', role: 'user', status: 'active', isVerified: true })
  });
  const uploadDirectory = path.resolve(__dirname, '..', 'uploads', 'applications');
  const beforeFiles = (await fs.readdir(uploadDirectory)).sort();
  const form = new FormData();
  form.append('category', 'loan');
  form.append('documents', new Blob(['this is not a PDF'], { type: 'application/pdf' }), 'fake.pdf');
  const response = await fetch(`${baseUrl}/api/applications`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${makeToken('user-id')}` },
    body: form
  });
  assert.equal(response.status, 400);
  assert.match((await response.json()).message, /signature/);
  assert.deepEqual((await fs.readdir(uploadDirectory)).sort(), beforeFiles);
});

test('application workflow rejects an invalid status jump', async () => {
  User.findById = () => ({
    select: async () => ({ _id: 'admin-id', name: 'Test Admin', email: 'admin@admin.com', role: 'admin', status: 'active' })
  });
  let saved = false;
  Application.findById = async () => ({
    _id: 'application-id',
    status: 'Submitted',
    save: async () => { saved = true; }
  });
  const response = await request('/api/admin/applications/application-id/status', makeToken('admin-id'), {
    method: 'PATCH',
    body: JSON.stringify({ status: 'Disbursed', remarks: 'Invalid jump' })
  });
  assert.equal(response.status, 409);
  assert.equal(saved, false);
});

test('valid application status updates record history and notify the applicant', async () => {
  User.findById = () => ({
    select: async () => ({ _id: 'admin-id', name: 'Test Admin', email: 'admin@admin.com', role: 'admin', status: 'active' })
  });
  const application = {
    _id: 'application-id',
    applicant: 'user-id',
    category: 'loan',
    status: 'Submitted',
    history: [],
    save: async () => {}
  };
  Application.findById = async () => application;
  ActivityLog.create = async () => ({ _id: 'audit-id' });
  Notification.create = async (value) => ({ ...value, _id: 'notification-id', createdAt: new Date() });

  const response = await request('/api/admin/applications/application-id/status', makeToken('admin-id'), {
    method: 'PATCH',
    body: JSON.stringify({ status: 'Documents Under Review', remarks: 'Checking documents.' })
  });
  const result = await response.json();
  assert.equal(response.status, 200);
  assert.equal(application.status, 'Documents Under Review');
  assert.equal(application.history[0].previousStatus, 'Submitted');
  assert.equal(String(application.history[0].adminId), 'admin-id');
  assert.equal(result.data.history[0].remarks, 'Checking documents.');
});

test('browser login sets HTTP-only cookie without exposing JWT and logout revokes it', async () => {
  const user = { id: 'cookie-user', _id: 'cookie-user', name: 'Cookie User', email: 'cookie@gmail.com', role: 'user', status: 'active', isVerified: true, comparePassword: async () => true };
  User.findOne = () => ({ select: async () => user });
  User.findById = () => ({ select: async () => user });
  const headers = { 'X-WealthBridge-Request': '1', Origin: 'http://localhost:5173' };
  const login = await request('/api/auth/login', null, {
    method: 'POST', headers, body: JSON.stringify({ email: user.email, password: 'test-password' })
  });
  assert.equal(login.status, 200);
  assert.equal((await login.json()).token, undefined);
  const setCookie = login.headers.get('set-cookie');
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Strict/i);
  const cookie = setCookie.split(';')[0];
  const token = cookie.slice(cookie.indexOf('=') + 1);
  assert.equal((await request('/api/auth/me', null, { headers: { Cookie: cookie } })).status, 200);
  assert.equal((await request('/api/auth/admin-invitations', null, { method: 'POST', headers: { Cookie: cookie } })).status, 403);
  assert.equal((await request('/api/auth/logout', null, { method: 'POST', headers: { Cookie: cookie } })).status, 403);
  const logout = await request('/api/auth/logout', null, { method: 'POST', headers: { ...headers, Cookie: cookie } });
  assert.equal(logout.status, 204);
  assert.match(logout.headers.get('set-cookie'), /Expires=/i);
  assert.equal(revoked.has(digest(token)), true);
  assert.equal((await request('/api/auth/me', null, { headers: { Cookie: cookie } })).status, 401);
  assert.equal((await request('/api/auth/me', token)).status, 401);
});

test('browser login without request verification header is rejected', async () => {
  const response = await request('/api/auth/login', null, {
    method: 'POST', headers: { Origin: 'http://localhost:5173' },
    body: JSON.stringify({ email: 'cookie@gmail.com', password: 'test-password' })
  });
  assert.equal(response.status, 403);
});

test('2FA login requires a valid unused second factor before issuing a session', async () => {
  const { generateSecret, encryptSecret, codeAt } = require('../utils/totp');
  const secret = generateSecret();
  const user = { id: 'factor-user', _id: 'factor-user', name: 'Factor User', email: 'factor@gmail.com', role: 'user', status: 'active', isVerified: true, twoFactorEnabled: true, twoFactorSecret: encryptSecret(secret), twoFactorLastCounter: -1, comparePassword: async () => true };
  User.findOne = () => ({ select: async () => user });
  const originalUpdate = User.updateOne;
  User.updateOne = async (filter, update) => {
    if (!filter.twoFactorLastCounter || user.twoFactorLastCounter >= filter.twoFactorLastCounter.$lt) return { modifiedCount: 0 };
    user.twoFactorLastCounter = update.$set.twoFactorLastCounter;
    return { modifiedCount: 1 };
  };
  const login = otp => request('/api/auth/login', null, { method: 'POST', headers: { 'X-WealthBridge-Request': '1' }, body: JSON.stringify({ email: user.email, password: 'test-password', ...(otp ? { otp } : {}) }) });
  try {
    const challenge = await login();
    assert.equal((await challenge.json()).requiresTwoFactor, true);
    assert.equal(challenge.headers.get('set-cookie'), null);
    const invalid = await login('invalid');
    assert.equal(invalid.status, 401);
    assert.equal(invalid.headers.get('set-cookie'), null);
    const otp = codeAt(secret, Math.floor(Date.now() / 30000));
    const valid = await login(otp);
    assert.equal(valid.status, 200);
    assert.match(valid.headers.get('set-cookie'), /HttpOnly/i);
    const replay = await login(otp);
    assert.equal(replay.status, 401);
    assert.equal(replay.headers.get('set-cookie'), null);
  } finally { User.updateOne = originalUpdate; }
});

test('approval requires verified documents and applicant consent', async () => {
  User.findById = () => ({ select: async () => ({ _id: 'admin-id', role: 'admin', status: 'active' }) });
  let saved = false;
  Application.findById = async () => ({
    status: 'Bank Review', documents: [{ status: 'Verified' }],
    consent: { state: 'Pending' }, save: async () => { saved = true; }
  });
  const response = await request('/api/admin/applications/application-id/status', makeToken('admin-id'), {
    method: 'PATCH', body: JSON.stringify({ status: 'Approved' })
  });
  assert.equal(response.status, 409);
  assert.equal(saved, false);
});

test('verification cannot be requested before bank review', async () => {
  User.findById = () => ({ select: async () => ({ _id: 'admin-id', role: 'admin', status: 'active' }) });
  Application.findById = () => ({ populate: async () => ({ status: 'Submitted', documents: [] }) });
  const response = await request('/api/admin/applications/application-id/verification', makeToken('admin-id'), {
    method: 'POST', body: '{}'
  });
  assert.equal(response.status, 409);
});

test('OTP confirmation is scoped to owner, pending request, terms and expiry', async () => {
  User.findById = () => ({ select: async () => ({ _id: 'user-id', role: 'user', status: 'active', isVerified: true, email: 'person@gmail.com' }) });
  const originalFind = Application.findOneAndUpdate;
  const originalUpdate = Application.updateOne;
  const id = '507f1f77bcf86cd799439011';
  const requestId = '12345678-1234-1234-1234-123456789abc';
  const termsDigest = 'a'.repeat(64);
  let filter;
  try {
    Application.findOneAndUpdate = async query => { filter = query; return null; };
    Application.updateOne = async () => ({ modifiedCount: 0 });
    const response = await request('/api/applications/' + id + '/verification/confirm', makeToken('user-id'), {
      method: 'POST', body: JSON.stringify({ requestId, termsDigest, code: '123456', accepted: true })
    });
    assert.equal(response.status, 400);
    assert.equal(filter.applicant, 'user-id');
    assert.equal(filter._id, id);
    assert.equal(filter.status, 'Bank Review');
    assert.equal(filter['consent.state'], 'Pending');
    assert.equal(filter['consent.requestId'], requestId);
    assert.equal(filter['consent.termsDigest'], termsDigest);
    assert.equal(filter['consent.otpEmail'], 'person@gmail.com');
    assert.equal(filter['consent.otpAttempts'].$lt, 5);
    assert.ok(filter['consent.otpExpiresAt'].$gt instanceof Date);
    assert.match(filter['consent.otpDigest'], /^[a-f0-9]{64}$/);
  } finally {
    Application.findOneAndUpdate = originalFind;
    Application.updateOne = originalUpdate;
  }
});

test('OTP send enforces cooldown and cleans up failed delivery', async () => {
  User.findById = () => ({ select: async () => ({ _id: 'user-id', role: 'user', status: 'active', isVerified: true, email: 'person@gmail.com' }) });
  const originalFind = Application.findOneAndUpdate;
  const originalUpdate = Application.updateOne;
  const otp = require('../utils/applicationOtp');
  const originalDeliver = otp.deliver;
  const id = '507f1f77bcf86cd799439011';
  const requestId = '12345678-1234-1234-1234-123456789abc';
  let filter, update, cleanup;
  try {
    Application.findOneAndUpdate = async (q, u) => { filter = q; update = u; return { _id: id }; };
    Application.updateOne = async (q, u) => { cleanup = { q, u }; return { modifiedCount: 1 }; };
    otp.deliver = async () => { throw new Error('Simulated SMTP failure'); };
    const send = () => request('/api/applications/' + id + '/verification/send', makeToken('user-id'), {
      method: 'POST', body: JSON.stringify({ requestId })
    });
    assert.equal((await send()).status, 503);
    assert.equal(filter.applicant, 'user-id');
    assert.equal(filter['consent.state'], 'Pending');
    assert.ok(filter.$or[1]['consent.otpSentAt'].$lte instanceof Date);
    assert.equal(update.$set['consent.otpEmail'], 'person@gmail.com');
    assert.equal(cleanup.q['consent.otpDigest'], update.$set['consent.otpDigest']);
    assert.equal(cleanup.u.$unset['consent.otpDigest'], '');
    assert.equal(cleanup.u.$unset['consent.otpEmail'], '');
    Application.findOneAndUpdate = async () => null;
    assert.equal((await send()).status, 409);
  } finally {
    Application.findOneAndUpdate = originalFind;
    Application.updateOne = originalUpdate;
    otp.deliver = originalDeliver;
  }
});

test('OTP confirmation rejects malformed codes before database mutation', async () => {
  User.findById = () => ({ select: async () => ({ _id: 'user-id', role: 'user', status: 'active', isVerified: true }) });
  const originalFind = Application.findOneAndUpdate;
  try {
    Application.findOneAndUpdate = async () => { assert.fail('Malformed code must not reach database'); };
    const response = await request('/api/applications/507f1f77bcf86cd799439011/verification/confirm', makeToken('user-id'), {
      method: 'POST', body: JSON.stringify({ requestId: '12345678-1234-1234-1234-123456789abc', code: 'abc', accepted: true })
    });
    assert.equal(response.status, 400);
  } finally { Application.findOneAndUpdate = originalFind; }
});

test('unverified users cannot bypass email verification through protected APIs', async () => {
  const previous = User.findById;
  User.findById = () => ({ select: async () => ({ _id: 'unverified-user', role: 'user', status: 'active', email: 'unverified@gmail.com', isVerified: false }) });
  const token = makeToken('unverified-user');
  try {
    for (const path of ['/api/applications', '/api/notifications', '/api/auth/2fa/status']) {
      const response = await request(path, token);
      assert.equal(response.status, 403);
      assert.equal((await response.json()).code, 'EMAIL_VERIFICATION_REQUIRED');
    }
    const me = await request('/api/auth/me', token);
    assert.equal(me.status, 200);
    assert.equal((await me.json()).user.isVerified, false);
    const malformed = await request('/api/auth/email-verification/confirm', token, { method: 'POST', body: JSON.stringify({ code: 'bad' }) });
    assert.equal(malformed.status, 400);
  } finally { User.findById = previous; }
});

test('account OTP confirmation binds digest to owner and email and consumes code once', async () => {
  const previousFind = User.findById;
  const previousUpdate = User.updateOne;
  const user = { _id: 'email-user', role: 'user', status: 'active', email: 'email@gmail.com', isVerified: false };
  const otp = require('../utils/applicationOtp');
  const expected = otp.digest('account:' + user._id, user.email, '123456');
  let consumed = false;
  User.findById = () => ({ select: async () => user });
  User.updateOne = async (filter, update) => {
    assert.equal(filter._id, user._id);
    assert.equal(filter.email, user.email);
    assert.equal(filter.isVerified.$ne, true);
    assert.equal(filter.emailVerificationAttempts.$lt, 5);
    assert.ok(filter.emailVerificationExpiresAt.$gt instanceof Date);
    if (filter.emailVerificationDigest !== expected || consumed) return { modifiedCount: 0 };
    assert.equal(update.$set.isVerified, true);
    assert.equal(update.$unset.emailVerificationDigest, '');
    consumed = true;
    user.isVerified = true;
    return { modifiedCount: 1 };
  };
  const confirm = code => request('/api/auth/email-verification/confirm', makeToken(user._id), { method: 'POST', body: JSON.stringify({ code }) });
  try {
    assert.equal((await confirm('000000')).status, 400);
    assert.equal((await confirm('123456')).status, 200);
    assert.equal((await confirm('123456')).status, 400);
  } finally { User.findById = previousFind; User.updateOne = previousUpdate; }
});

test('account OTP send reserves budget atomically and cleans up failed delivery', async () => {
  const previousFind = User.findById;
  const previousUpdate = User.updateOne;
  const otp = require('../utils/applicationOtp');
  const previousDeliver = otp.deliver;
  const user = { _id: 'send-user', role: 'user', status: 'active', email: 'send@gmail.com', isVerified: false };
  User.findById = () => ({ select: async () => user });
  let reservation, cleanup, deliveries = 0;
  const queries = [];
  User.updateOne = async (filter, update) => {
    queries.push(filter);
    if (update.$unset) { cleanup = { filter, update }; return { modifiedCount: 1 }; }
    if (reservation) return { modifiedCount: 0 };
    reservation = { filter, update };
    return { modifiedCount: 1 };
  };
  otp.deliver = async (email, code, purpose) => {
    deliveries++;
    assert.equal(email, user.email);
    assert.match(code, /^[0-9]{6}$/);
    assert.equal(purpose, 'account');
    throw new Error('Simulated SMTP failure');
  };
  const send = () => request('/api/auth/email-verification/send', makeToken(user._id), { method: 'POST' });
  try {
    const results = await Promise.all([send(), send()]);
    assert.deepEqual(results.map(r => r.status).sort(), [409, 503]);
    assert.equal(deliveries, 1);
    assert.equal(reservation.filter._id, user._id);
    assert.equal(reservation.update.$set.emailVerificationSends, 1);
    assert.equal(reservation.update.$set.emailVerificationAttempts, 0);
    assert.equal(reservation.update.$set.emailVerificationExpiresAt - reservation.update.$set.emailVerificationSentAt, 300000);
    assert.equal(cleanup.filter.emailVerificationDigest, reservation.update.$set.emailVerificationDigest);
    assert.equal(cleanup.update.$unset.emailVerificationDigest, '');
    assert.ok(queries.some(q => q.emailVerificationSends?.$lt === 5));
  } finally {
    User.findById = previousFind;
    User.updateOne = previousUpdate;
    otp.deliver = previousDeliver;
  }
});

test('account OTP confirmation rejects expired or exhausted codes without verifying user', async () => {
  const previousFind = User.findById;
  const previousUpdate = User.updateOne;
  const user = { _id: 'expired-user', role: 'user', status: 'active', email: 'expired@gmail.com', isVerified: false };
  User.findById = () => ({ select: async () => user });
  let calls = 0;
  User.updateOne = async (filter, update) => {
    calls++;
    assert.ok(filter.emailVerificationExpiresAt.$gt instanceof Date);
    assert.equal(filter.emailVerificationAttempts.$lt, 5);
    assert.equal(filter.isVerified.$ne, true);
    return { modifiedCount: 0 };
  };
  try {
    const response = await request('/api/auth/email-verification/confirm', makeToken(user._id), { method: 'POST', body: JSON.stringify({ code: '123456' }) });
    assert.equal(response.status, 400);
    assert.equal(calls, 2);
    assert.equal(user.isVerified, false);
  } finally { User.findById = previousFind; User.updateOne = previousUpdate; }
});

test('concurrent admin status updates return conflict and notify only for the winning save', async () => {
  const previous = [User.findById, Application.findById, ActivityLog.create, Notification.create];
  User.findById = () => ({ select: async () => ({ _id: 'admin-id', role: 'admin', status: 'active' }) });
  let saved = false, notifications = 0, audits = 0;
  Application.findById = async () => ({
    _id: 'application-id', applicant: 'user-id', status: 'Submitted', history: [],
    save: async () => {
      if (saved) { const error = new Error('Stale version'); error.name = 'VersionError'; throw error; }
      saved = true;
    }
  });
  ActivityLog.create = async () => { audits++; return {}; };
  Notification.create = async value => { notifications++; return { ...value, _id: 'notification-id', createdAt: new Date() }; };
  const change = () => request('/api/admin/applications/application-id/status', makeToken('admin-id'), {
    method: 'PATCH', body: JSON.stringify({ status: 'Documents Under Review' })
  });
  try {
    const responses = await Promise.all([change(), change()]);
    assert.deepEqual(responses.map(r => r.status).sort(), [200, 409]);
    assert.equal(notifications, 1);
    assert.equal(audits, 1);
  } finally { [User.findById, Application.findById, ActivityLog.create, Notification.create] = previous; }
});

test('duplicate pending verification is rejected and explicit reissue replaces old request', async () => {
  const previous = [User.findById, Application.findById, ActivityLog.create, Notification.create];
  User.findById = () => ({ select: async () => ({ _id: 'admin-id', role: 'admin', status: 'active' }) });
  const oldRequest = '12345678-1234-1234-1234-123456789abc';
  let saves = 0;
  const application = {
    _id: 'application-id', applicant: 'user-id', category: 'loan', amount: 10000, status: 'Bank Review',
    documents: [{ status: 'Verified' }], product: { _id: 'product-id', type: 'Personal', interestRate: 10 },
    consent: { state: 'Pending', requestId: oldRequest, otpDigest: 'old-digest', otpAttempts: 3, otpSends: 4 },
    consentHistory: [], save: async () => { saves++; }
  };
  Application.findById = () => ({ populate: async () => application });
  ActivityLog.create = async () => ({});
  Notification.create = async value => ({ ...value, _id: 'notification-id', createdAt: new Date() });
  const issue = reissue => request('/api/admin/applications/application-id/verification', makeToken('admin-id'), {
    method: 'POST', body: JSON.stringify({ reissue })
  });
  try {
    assert.equal((await issue(false)).status, 409);
    assert.equal(saves, 0);
    assert.equal((await issue(true)).status, 200);
    assert.equal(saves, 1);
    assert.notEqual(application.consent.requestId, oldRequest);
    assert.equal(application.consent.otpDigest, undefined);
    assert.equal(application.consent.otpAttempts, 0);
    assert.equal(application.consent.otpSends, 0);
    assert.equal(application.consentHistory[0].action, 'superseded');
    assert.equal(application.consentHistory[0].requestId, oldRequest);
  } finally { [User.findById, Application.findById, ActivityLog.create, Notification.create] = previous; }
});

test('saved admin status remains successful when notification delivery fails', async () => {
  const previous = [User.findById, Application.findById, ActivityLog.create, Notification.create];
  User.findById = () => ({ select: async () => ({ _id: 'admin-id', role: 'admin', status: 'active' }) });
  let saved = false;
  Application.findById = async () => ({
    _id: 'application-id', applicant: 'user-id', status: 'Submitted', history: [],
    save: async () => { saved = true; }
  });
  ActivityLog.create = async () => ({});
  Notification.create = async () => { throw new Error('Simulated notification failure'); };
  try {
    const response = await request('/api/admin/applications/application-id/status', makeToken('admin-id'), {
      method: 'PATCH', body: JSON.stringify({ status: 'Documents Under Review' })
    });
    assert.equal(response.status, 200);
    assert.equal(saved, true);
    assert.equal((await response.json()).data.status, 'Documents Under Review');
  } finally { [User.findById, Application.findById, ActivityLog.create, Notification.create] = previous; }
});


test('email login requires password, issues no session before OTP, and preserves existing authenticator', async () => {
  const loginOtp = require('../utils/loginOtp');
  const previous = [User.findOne, loginOtp.send];
  const user = { _id: 'login-user', id: 'login-user', email: 'login@gmail.com', role: 'user', status: 'active', isVerified: true, sessionVersion: 0, comparePassword: async p => p === 'correct-password' };
  let sends = 0;
  process.env.LOGIN_EMAIL_OTP_ENABLED = 'true';
  User.findOne = () => ({ select: async () => user });
  loginOtp.send = async () => { sends++; return { status: 200, challenge: 'a'.repeat(64), expiresIn: 300, resendAfter: 60 }; };
  const login = password => request('/api/auth/login', null, { method: 'POST', body: JSON.stringify({ email: user.email, password }) });
  try {
    assert.equal((await login('wrong-password')).status, 401);
    assert.equal(sends, 0);
    const response = await login('correct-password');
    const data = await response.json();
    assert.equal(response.status, 200);
    assert.equal(data.requiresEmailOtp, true);
    assert.equal(data.token, undefined);
    assert.equal(data.user, undefined);
    assert.equal(response.headers.get('set-cookie'), null);
    assert.equal(sends, 1);
    user.twoFactorEnabled = true;
    const legacy = await (await login('correct-password')).json();
    assert.equal(legacy.requiresTwoFactor, true);
    assert.equal(legacy.token, undefined);
    assert.equal(sends, 1);
  } finally { [User.findOne, loginOtp.send] = previous; process.env.LOGIN_EMAIL_OTP_ENABLED = 'false'; }
});

test('login OTP rejects wrong, expired, exhausted and replayed codes and consumes once', async () => {
  const loginOtp = require('../utils/loginOtp');
  const previous = [User.findOne, User.findOneAndUpdate, User.updateOne];
  const user = { _id: 'login-user', id: 'login-user', email: 'login@gmail.com', role: 'user', status: 'active', isVerified: true, sessionVersion: 3 };
  const challenge = 'b'.repeat(64);
  const expected = loginOtp.digest(user, challenge, '123456');
  let consumed = false, expired = false, attempts = 0;
  process.env.LOGIN_EMAIL_OTP_ENABLED = 'true';
  User.findOne = async () => user;
  User.findOneAndUpdate = async (filter, update) => {
    assert.equal(filter._id, user._id);
    assert.equal(filter.email, user.email);
    assert.equal(filter.loginOtpSessionVersion, 3);
    assert.equal(filter.sessionVersion, 3);
    assert.equal(filter.twoFactorEnabled.$ne, true);
    assert.equal(filter.loginOtpAttempts.$lt, 5);
    assert.ok(filter.loginOtpExpiresAt.$gt instanceof Date);
    if (consumed || expired || attempts >= 5 || filter.loginOtpChallenge !== challenge || filter.loginOtpDigest !== expected) return null;
    assert.equal(update.$unset.loginOtpDigest, '');
    assert.equal(update.$unset.loginOtpChallenge, '');
    consumed = true;
    return user;
  };
  User.updateOne = async (filter, update) => {
    if (!consumed && !expired && attempts < 5 && filter.loginOtpChallenge === challenge && filter.loginOtpDigest.$ne !== expected) attempts += update.$inc.loginOtpAttempts;
    return { modifiedCount: 0 };
  };
  const verify = (code, id = challenge) => request('/api/auth/login/verify-otp', null, { method: 'POST', body: JSON.stringify({ email: user.email, challenge: id, code }) });
  try {
    assert.equal((await verify('bad')).status, 400);
    assert.equal((await verify('123456', 'c'.repeat(64))).status, 401);
    assert.equal((await verify('000000')).status, 401);
    assert.equal(attempts, 1);
    expired = true;
    assert.equal((await verify('123456')).status, 401);
    expired = false; attempts = 5;
    assert.equal((await verify('123456')).status, 401);
    attempts = 0;
    const responses = await Promise.all([verify('123456'), verify('123456')]);
    assert.deepEqual(responses.map(r => r.status).sort(), [200, 401]);
    const success = await responses.find(r => r.status === 200).json();
    assert.equal(jwt.verify(success.token, process.env.JWT_SECRET).sv, 3);
    assert.equal((await verify('123456')).status, 401);
  } finally { [User.findOne, User.findOneAndUpdate, User.updateOne] = previous; process.env.LOGIN_EMAIL_OTP_ENABLED = 'false'; }
});

test('login OTP send reserves cooldown and hourly budget and clears failed delivery', async () => {
  const loginOtp = require('../utils/loginOtp');
  const otp = require('../utils/applicationOtp');
  const previous = [User.updateOne, otp.deliver];
  const user = { _id: 'login-user', email: 'login@gmail.com', sessionVersion: 0 };
  let reservation, cleanup, deliveries = 0;
  const filters = [];
  User.updateOne = async (filter, update) => {
    filters.push(filter);
    if (update.$unset) { cleanup = { filter, update }; return { modifiedCount: 1 }; }
    if (reservation) return { modifiedCount: 0 };
    reservation = { filter, update }; return { modifiedCount: 1 };
  };
  otp.deliver = async (email, code, purpose) => {
    deliveries++;
    assert.equal(email, user.email);
    assert.match(code, /^\d{6}$/);
    assert.equal(purpose, 'login');
    throw new Error('Simulated delivery failure');
  };
  try {
    const results = await Promise.all([loginOtp.send(user), loginOtp.send(user)]);
    assert.deepEqual(results.map(r => r.status).sort(), [409, 503]);
    assert.equal(deliveries, 1);
    assert.equal(reservation.update.$set.loginOtpSends, 1);
    assert.equal(reservation.update.$set.loginOtpExpiresAt - reservation.update.$set.loginOtpSentAt, 300000);
    assert.equal(cleanup.filter.loginOtpDigest, reservation.update.$set.loginOtpDigest);
    assert.ok(filters.some(f => f.loginOtpSends?.$lt === 5));
  } finally { [User.updateOne, otp.deliver] = previous; }
});

test('email login rollout blocks new user authenticator setup and enable', async () => {
  const previous = User.findById;
  process.env.LOGIN_EMAIL_OTP_ENABLED = 'true';
  User.findById = () => ({ select: async () => ({ _id: 'login-user', role: 'user', status: 'active', isVerified: true }) });
  try {
    for (const route of ['setup', 'enable']) {
      const response = await request('/api/auth/2fa/' + route, makeToken('login-user'), { method: 'POST', body: JSON.stringify({}) });
      assert.equal(response.status, 403);
    }
  } finally { User.findById = previous; process.env.LOGIN_EMAIL_OTP_ENABLED = 'false'; }
});
