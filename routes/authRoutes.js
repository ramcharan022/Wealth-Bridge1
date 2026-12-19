const crypto = require('crypto');
const express = require('express');
const jwt = require('jsonwebtoken');
const { body } = require('express-validator');
const { AdminInvitation, User } = require('../models');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const recordActivity = require('../utils/audit');
const asyncHandler = require('../utils/asyncHandler');
const validateRequest = require('../utils/validateRequest');

const { revoke, digest } = require('../utils/revokedSessions');
const { readCookie, setSession, clearSession, csrfGuard } = require('../utils/sessionCookie');
const { generateSecret, encodeBase32, encryptSecret, decryptSecret, verifyCode } = require('../utils/totp');
const { recoveryCodes, hashRecovery, consumeFactor } = require('../utils/twoFactor');
const loginOtp = require('../utils/loginOtp');
const router = express.Router();
// Require verification for browser authentication requests; preserve non-browser API clients.
router.use((req, res, next) => req.get('Origin') ? csrfGuard(req, res, next) : next());
const emailRule = /^[^\s@]+@(gmail|admin)\.com$/i;
const publicUserEmailRule = /^[^\s@]+@gmail\.com$/i;
const issueToken = (user) => jwt.sign(
  { sub: user.id, sv: user.sessionVersion ?? 0 },
  process.env.JWT_SECRET,
  { expiresIn: '12h', issuer: 'wealthbridge', algorithm: 'HS256', jwtid: crypto.randomUUID() }
);

const publicUser = (user) => ({
  id: user.id,
  name: user.name,
  email: user.email,
  role: user.role,
  status: user.status,
  isVerified: Boolean(user.isVerified),
  twoFactorEnabled: Boolean(user.twoFactorEnabled),
  createdAt: user.createdAt
});

router.post('/register', [
  body('name').trim().isLength({ min: 2, max: 120 }),
  body('email').trim().isEmail().custom((email) => publicUserEmailRule.test(email)),
  body('password').isString().isLength({ min: 8, max: 128 }),
  body('role').optional().equals('user'),
  validateRequest
], asyncHandler(async (req, res) => {
  if (req.body.role && req.body.role !== 'user') {
    return res.status(403).json({ success: false, message: 'Admin accounts require an administrator invitation.' });
  }
  const email = req.body.email.trim().toLowerCase();
  if (await User.exists({ email })) {
    return res.status(409).json({ success: false, message: 'An account with this email already exists.' });
  }
  const user = await User.create({
    name: req.body.name.trim(),
    email,
    password: req.body.password,
    role: 'user'
  });
  const token = issueToken(user);
  if (req.get('X-WealthBridge-Request') === '1') setSession(res, token);
  return res.status(201).json({ success: true, ...(req.get('X-WealthBridge-Request') === '1' ? {} : { token }), user: publicUser(user) });
}));

router.post('/register-admin', [
  body('name').trim().isLength({ min: 2, max: 120 }),
  body('email').trim().isEmail().custom((email) => /^[^\s@]+@admin\.com$/i.test(email)),
  body('password').isString().isLength({ min: 12, max: 128 }),
  body('invitationToken').isString().isLength({ min: 32, max: 256 }),
  validateRequest
], asyncHandler(async (req, res) => {
  const email = req.body.email.trim().toLowerCase();
  const invitation = await AdminInvitation.findOne({
    email,
    usedAt: null,
    expiresAt: { $gt: new Date() }
  }).select('+tokenHash');
  if (!invitation) return res.status(403).json({ success: false, message: 'The administrator invitation is invalid or expired.' });

  const tokenHash = crypto.createHash('sha256').update(req.body.invitationToken).digest('hex');
  const expected = Buffer.from(invitation.tokenHash, 'hex');
  const actual = Buffer.from(tokenHash, 'hex');
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
    return res.status(403).json({ success: false, message: 'The administrator invitation is invalid or expired.' });
  }
  if (await User.exists({ email })) {
    return res.status(409).json({ success: false, message: 'An account with this email already exists.' });
  }

  const consumed = await AdminInvitation.findOneAndUpdate(
    { _id: invitation._id, usedAt: null, expiresAt: { $gt: new Date() } },
    { $set: { usedAt: new Date() } },
    { new: true }
  );
  if (!consumed) return res.status(409).json({ success: false, message: 'The administrator invitation has already been used.' });

  const user = await User.create({
    name: req.body.name.trim(),
    email,
    password: req.body.password,
    role: 'admin',
    isVerified: true
  });
  const token = issueToken(user);
  if (req.get('X-WealthBridge-Request') === '1') setSession(res, token);
  return res.status(201).json({ success: true, ...(req.get('X-WealthBridge-Request') === '1' ? {} : { token }), user: publicUser(user) });
}));

router.post('/login', [
  body('email').trim().isEmail().custom((email) => emailRule.test(email)),
  body('password').isString().notEmpty(),
  body('otp').optional().isString().isLength({ max: 24 }),
  body('emailOtp').optional().isBoolean(),
  validateRequest
], asyncHandler(async (req, res) => {
  const email = req.body.email.trim().toLowerCase();
  const user = await User.findOne({ email }).select('+password +twoFactorSecret +twoFactorLastCounter +twoFactorRecovery');
  if (!user || !(await user.comparePassword(req.body.password))) {
    return res.status(401).json({ success: false, message: 'Email or password is incorrect.' });
  }
  if (user.status !== 'active') {
    return res.status(403).json({ success: false, message: 'This account has been deactivated.' });
  }
  if ((user.role === 'admin' && !/@admin\.com$/i.test(email)) ||
      (user.role === 'user' && !/@gmail\.com$/i.test(email))) {
    return res.status(403).json({ success: false, message: 'This account email does not match its account type.' });
  }
  // Staged rollout: enable only after the browser verification screen is ready.
  if (req.body.emailOtp === true && process.env.LOGIN_EMAIL_OTP_ENABLED === 'true' && user.role === 'user' &&
      user.isVerified === true && !user.twoFactorEnabled) {
    const result = await loginOtp.send(user);
    if (result.status !== 200) return res.status(result.status).json({ success: false, message: result.message });
    return res.json({ success: false, requiresEmailOtp: true, challenge: result.challenge,
      expiresIn: result.expiresIn, resendAfter: result.resendAfter });
  }
  if (user.twoFactorEnabled) {
    if (!req.body.otp) return res.json({ success: false, requiresTwoFactor: true });
    if (!(await consumeFactor(user, req.body.otp))) return res.status(401).json({ success: false, message: 'Invalid or already used verification code.' });
  }
  if (user.role === 'admin') {
    await recordActivity(user, 'admin.login', 'user', user._id, { email: user.email });
  }
  const token = issueToken(user);
  if (req.get('X-WealthBridge-Request') === '1') setSession(res, token);
  return res.json({ success: true, ...(req.get('X-WealthBridge-Request') === '1' ? {} : { token }), user: publicUser(user) });
}));

router.post('/login/verify-otp', [
  body('email').trim().isEmail().custom(email => publicUserEmailRule.test(email)),
  body('challenge').isString().matches(/^[a-f0-9]{64}$/),
  body('code').isString().matches(/^\d{6}$/),
  validateRequest
], asyncHandler(async (req, res) => {
  if (process.env.LOGIN_EMAIL_OTP_ENABLED !== 'true') return res.status(403).json({ message: 'Email login verification is not enabled.' });
  const email = req.body.email.trim().toLowerCase();
  const user = await User.findOne({ email, role: 'user', status: 'active', isVerified: true, twoFactorEnabled: { $ne: true } });
  const invalid = () => res.status(401).json({ success: false, message: 'Invalid or expired login code. Request a new code if necessary.' });
  if (!user) return invalid();
  const version = user.sessionVersion ?? 0;
  const filter = { _id: user._id, email, role: 'user', status: 'active', isVerified: true,
    twoFactorEnabled: { $ne: true }, sessionVersion: version, loginOtpSessionVersion: version,
    loginOtpChallenge: req.body.challenge, loginOtpExpiresAt: { $gt: new Date() },
    loginOtpAttempts: { $lt: 5 } };
  const protectedCode = loginOtp.digest(user, req.body.challenge, req.body.code);
  const consumed = await User.findOneAndUpdate({ ...filter, loginOtpDigest: protectedCode },
    { $unset: { loginOtpChallenge: '', loginOtpDigest: '', loginOtpExpiresAt: '', loginOtpSessionVersion: '' } },
    { new: true });
  if (!consumed) {
    await User.updateOne({ ...filter, loginOtpDigest: { $exists: true, $ne: protectedCode } },
      { $inc: { loginOtpAttempts: 1 } });
    return invalid();
  }
  const token = issueToken(consumed);
  if (req.get('X-WealthBridge-Request') === '1') setSession(res, token);
  return res.json({ success: true, ...(req.get('X-WealthBridge-Request') === '1' ? {} : { token }), user: publicUser(consumed) });
}));

// Resend requires the password again; the same account-wide cooldown applies.
router.post('/login/resend-otp', [
  body('email').trim().isEmail().custom(email => publicUserEmailRule.test(email)),
  body('password').isString().isLength({ min: 1, max: 128 }),
  validateRequest
], asyncHandler(async (req, res) => {
  if (process.env.LOGIN_EMAIL_OTP_ENABLED !== 'true') return res.status(403).json({ message: 'Email login verification is not enabled.' });
  const user = await User.findOne({ email: req.body.email.trim().toLowerCase(), role: 'user',
    status: 'active', isVerified: true, twoFactorEnabled: { $ne: true } }).select('+password');
  if (!user || !(await user.comparePassword(req.body.password))) return res.status(401).json({ message: 'Email or password is incorrect.' });
  const result = await loginOtp.send(user);
  if (result.status !== 200) return res.status(result.status).json({ success: false, message: result.message });
  return res.json({ success: false, requiresEmailOtp: true, challenge: result.challenge,
    expiresIn: result.expiresIn, resendAfter: result.resendAfter });
}));

router.post('/logout', csrfGuard, asyncHandler(async (req, res) => {
  const token = readCookie(req.headers.cookie) || (req.get('authorization') || '').match(/^Bearer (.+)$/)?.[1];
  if (token) {
    let payload;
    try { payload = jwt.verify(token, process.env.JWT_SECRET, { issuer: 'wealthbridge', algorithms: ['HS256'] }); }
    catch (error) { if (!['JsonWebTokenError', 'TokenExpiredError', 'NotBeforeError'].includes(error.name)) throw error; }
    if (payload) {
      await revoke(token, payload.exp);
      req.app.get('io')?.in(`session:${digest(token)}`).disconnectSockets(true);
    }
  }
  clearSession(res);
  return res.status(204).end();
}));

router.get('/2fa/status', requireAuth, asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).select('twoFactorEnabled');
  res.json({ enabled: Boolean(user.twoFactorEnabled), emailLoginEnabled: process.env.LOGIN_EMAIL_OTP_ENABLED === 'true' && req.user.role === 'user' && req.user.isVerified === true });
}));

router.post('/2fa/setup', requireAuth, asyncHandler(async (req, res) => {
  if (process.env.LOGIN_EMAIL_OTP_ENABLED === 'true' && req.user.role === 'user') return res.status(403).json({ message: 'User accounts use email login verification.' });
  const user = await User.findById(req.user._id).select('+password');
  if (!user || typeof req.body.password !== 'string' || !(await user.comparePassword(req.body.password))) return res.status(401).json({ message: 'Password verification failed.' });
  const secret = generateSecret();
  const result = await User.updateOne({ _id: user._id, twoFactorEnabled: { $ne: true } }, { $set: { twoFactorPending: encryptSecret(secret), twoFactorPendingUntil: new Date(Date.now() + 600000) } });
  if (!result.matchedCount) return res.status(409).json({ message: 'Two-factor authentication is already enabled.' });
  const encoded = encodeBase32(secret);
  res.json({ secret: encoded, uri: 'otpauth://totp/WealthBridge:' + encodeURIComponent(user.email) + '?secret=' + encoded + '&issuer=WealthBridge&digits=6&period=30' });
}));

router.post('/2fa/enable', requireAuth, asyncHandler(async (req, res) => {
  if (process.env.LOGIN_EMAIL_OTP_ENABLED === 'true' && req.user.role === 'user') return res.status(403).json({ message: 'User accounts use email login verification.' });
  const user = await User.findById(req.user._id).select('+twoFactorPending +twoFactorPendingUntil');
  if (!user || user.twoFactorEnabled || !user.twoFactorPending || !(user.twoFactorPendingUntil > new Date())) return res.status(409).json({ message: 'Start a new two-factor setup.' });
  const step = verifyCode(decryptSecret(user.twoFactorPending), req.body.otp);
  if (step === null) return res.status(400).json({ message: 'Invalid verification code.' });
  const codes = recoveryCodes();
  const result = await User.updateOne({ _id: user._id, twoFactorEnabled: { $ne: true }, twoFactorPending: user.twoFactorPending, twoFactorPendingUntil: { $gt: new Date() } }, {
    $inc: { sessionVersion: 1 },
    $set: { twoFactorEnabled: true, twoFactorSecret: user.twoFactorPending, twoFactorLastCounter: step, twoFactorRecovery: codes.map(hashRecovery) },
    $unset: { twoFactorPending: '', twoFactorPendingUntil: '' }
  });
  if (!result.modifiedCount) return res.status(409).json({ message: 'Setup changed. Please retry.' });
  req.app.get('io')?.in(`user:${user._id}`).disconnectSockets(true);
  setSession(res, issueToken({ id: user.id, sessionVersion: (user.sessionVersion ?? 0) + 1 }));
  res.json({ enabled: true, recoveryCodes: codes });
}));

router.post('/2fa/disable', requireAuth, asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).select('+password +twoFactorSecret +twoFactorLastCounter +twoFactorRecovery');
  if (!user || typeof req.body.password !== 'string' || !(await user.comparePassword(req.body.password))) return res.status(401).json({ message: 'Password verification failed.' });
  if (process.env.LOGIN_EMAIL_OTP_ENABLED === 'true' && user.role === 'user' && user.isVerified !== true) return res.status(403).json({ message: 'Verify your email before switching authentication methods.' });
  if (!user.twoFactorEnabled || !(await consumeFactor(user, req.body.otp))) return res.status(400).json({ message: 'Valid second factor required.' });
  const result = await User.updateOne({ _id: user._id, twoFactorEnabled: true, twoFactorSecret: user.twoFactorSecret }, { $inc: { sessionVersion: 1 }, $set: { twoFactorEnabled: false, twoFactorLastCounter: -1, twoFactorRecovery: [] }, $unset: { twoFactorSecret: '', twoFactorPending: '', twoFactorPendingUntil: '' } });
  if (!result.modifiedCount) return res.status(409).json({ message: 'Security settings changed. Please retry.' });
  req.app.get('io')?.in(`user:${user._id}`).disconnectSockets(true);
  setSession(res, issueToken({ id: user.id, sessionVersion: (user.sessionVersion ?? 0) + 1 }));
  res.json({ enabled: false });
}));


const emailOtp = require('../utils/applicationOtp');
const accountDigest = (user, code) => emailOtp.digest('account:' + String(user._id), user.email, code);
router.post('/email-verification/send', requireAuth, asyncHandler(async (req, res) => {
  if (req.user.role !== 'user') return res.status(403).json({ message: 'User account required.' });
  const now = new Date();
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const digest = accountDigest(req.user, code);
  const owner = { _id: req.user._id, email: req.user.email, role: 'user', status: 'active', isVerified: { $ne: true } };
  // Reserve each send atomically, with a one-hour window starting at the first send.
  const cutoff = new Date(now.getTime() - 3600000);
  const cooldown = { $or: [
    { emailVerificationSentAt: { $exists: false } },
    { emailVerificationSentAt: { $lte: new Date(now.getTime() - 60000) } }
  ] };
  const fields = { emailVerificationDigest: digest, emailVerificationSentAt: now,
    emailVerificationExpiresAt: new Date(now.getTime() + 300000), emailVerificationAttempts: 0 };
  let result = await User.updateOne({ ...owner, $and: [cooldown, { $or: [
    { emailVerificationWindowAt: { $exists: false } },
    { emailVerificationWindowAt: { $lte: cutoff } }
  ] }] }, { $set: { ...fields, emailVerificationWindowAt: now, emailVerificationSends: 1 } });
  if (!result.modifiedCount) {
    result = await User.updateOne({ ...owner, ...cooldown, emailVerificationWindowAt: { $gt: cutoff },
      emailVerificationSends: { $lt: 5 } }, { $set: fields, $inc: { emailVerificationSends: 1 } });
  }
  if (!result.modifiedCount) return res.status(409).json({ message: 'Already verified, resend cooldown active, or hourly limit reached. Try again later.' });
  try { await emailOtp.deliver(req.user.email, code, 'account'); }
  catch (_) {
    await User.updateOne({ ...owner, emailVerificationDigest: digest }, { $unset: { emailVerificationDigest: '', emailVerificationExpiresAt: '' } });
    return res.status(503).json({ message: 'Email delivery unavailable. Try again later.' });
  }
  res.json({ success: true, message: 'Email verification code sent.' });
}));

router.post('/email-verification/confirm', requireAuth, asyncHandler(async (req, res) => {
  if (req.user.role !== 'user') return res.status(403).json({ message: 'User account required.' });
  if (typeof req.body?.code !== 'string' || !/^\d{6}$/.test(req.body.code)) return res.status(400).json({ message: 'Enter a six-digit code.' });
  const digest = accountDigest(req.user, req.body.code);
  const filter = { _id: req.user._id, email: req.user.email, role: 'user', status: 'active',
    isVerified: { $ne: true }, emailVerificationExpiresAt: { $gt: new Date() }, emailVerificationAttempts: { $lt: 5 } };
  const result = await User.updateOne({ ...filter, emailVerificationDigest: digest },
    { $set: { isVerified: true }, $unset: { emailVerificationDigest: '', emailVerificationExpiresAt: '' } });
  if (!result.modifiedCount) {
    await User.updateOne({ ...filter, emailVerificationDigest: { $exists: true, $ne: digest } }, { $inc: { emailVerificationAttempts: 1 } });
    return res.status(400).json({ message: 'Invalid or expired code. Request a new code if necessary.' });
  }
  res.json({ success: true, message: 'Email verified.' });
}));

router.get('/me', requireAuth, (req, res) => {
  res.json({ success: true, user: publicUser(req.user) });
});

router.post('/admin-invitations', requireAuth, requireAdmin, [
  body('email').trim().isEmail().custom((email) => /^[^\s@]+@admin\.com$/i.test(email)),
  validateRequest
], asyncHandler(async (req, res) => {
  const email = req.body.email.trim().toLowerCase();
  if (await User.exists({ email })) {
    return res.status(409).json({ success: false, message: 'An account with this email already exists.' });
  }
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const invitation = await AdminInvitation.create({
    email,
    tokenHash,
    createdBy: req.user._id,
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000)
  });
  await recordActivity(req.user, 'admin.invitation.created', 'invitation', invitation._id, { email });
  return res.status(201).json({
    success: true,
    invitation: { email, token, expiresAt: invitation.expiresAt }
  });
}));

module.exports = router;
