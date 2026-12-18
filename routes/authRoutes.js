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
const router = express.Router();
// Require verification for browser authentication requests; preserve non-browser API clients.
router.use((req, res, next) => req.get('Origin') ? csrfGuard(req, res, next) : next());
const emailRule = /^[^\s@]+@(gmail|admin)\.com$/i;
const publicUserEmailRule = /^[^\s@]+@gmail\.com$/i;
const issueToken = (user) => jwt.sign(
  { sub: user.id },
  process.env.JWT_SECRET,
  { expiresIn: '12h', issuer: 'wealthbridge', algorithm: 'HS256', jwtid: crypto.randomUUID() }
);

const publicUser = (user) => ({
  id: user.id,
  name: user.name,
  email: user.email,
  role: user.role,
  status: user.status,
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
  validateRequest
], asyncHandler(async (req, res) => {
  const email = req.body.email.trim().toLowerCase();
  const user = await User.findOne({ email }).select('+password');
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
  if (user.role === 'admin') {
    await recordActivity(user, 'admin.login', 'user', user._id, { email: user.email });
  }
  const token = issueToken(user);
  if (req.get('X-WealthBridge-Request') === '1') setSession(res, token);
  return res.json({ success: true, ...(req.get('X-WealthBridge-Request') === '1' ? {} : { token }), user: publicUser(user) });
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
