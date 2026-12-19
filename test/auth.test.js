const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const jwt = require('jsonwebtoken');

process.env.EMAIL_ENABLED = 'false';
process.env.JWT_SECRET = 'unit-test-secret-that-is-long-enough-for-jwt-signing';
const { app } = require('../server');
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
    select: async () => ({ _id: 'user-id', name: 'Test User', email: 'person@gmail.com', role: 'user', status: 'active' })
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
    select: async () => ({ _id: 'user-id', name: 'Test User', email: 'person@gmail.com', role: 'user', status: 'active' })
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
    select: async () => ({ _id: 'user-id', name: 'Test User', email: 'person@gmail.com', role: 'user', status: 'active' })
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
  const user = { id: 'cookie-user', _id: 'cookie-user', name: 'Cookie User', email: 'cookie@gmail.com', role: 'user', status: 'active', comparePassword: async () => true };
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
  const user = { id: 'factor-user', _id: 'factor-user', name: 'Factor User', email: 'factor@gmail.com', role: 'user', status: 'active', twoFactorEnabled: true, twoFactorSecret: encryptSecret(secret), twoFactorLastCounter: -1, comparePassword: async () => true };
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
  User.findById = () => ({ select: async () => ({ _id: 'user-id', role: 'user', status: 'active', email: 'person@gmail.com' }) });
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
  User.findById = () => ({ select: async () => ({ _id: 'user-id', role: 'user', status: 'active', email: 'person@gmail.com' }) });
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
  User.findById = () => ({ select: async () => ({ _id: 'user-id', role: 'user', status: 'active' }) });
  const originalFind = Application.findOneAndUpdate;
  try {
    Application.findOneAndUpdate = async () => { assert.fail('Malformed code must not reach database'); };
    const response = await request('/api/applications/507f1f77bcf86cd799439011/verification/confirm', makeToken('user-id'), {
      method: 'POST', body: JSON.stringify({ requestId: '12345678-1234-1234-1234-123456789abc', code: 'abc', accepted: true })
    });
    assert.equal(response.status, 400);
  } finally { Application.findOneAndUpdate = originalFind; }
});
