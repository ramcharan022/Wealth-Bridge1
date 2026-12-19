const jwt = require('jsonwebtoken');
const {readCookie,csrfGuard}=require('../utils/sessionCookie');
const { User } = require('../models');
const { isRevoked } = require('../utils/revokedSessions');

const requireAuth = async (req, res, next) => {
  const authorization = req.get('authorization') || '';
  const [scheme, bearer] = authorization.split(' ');
  const cookie=readCookie(req.headers.cookie);
  const token=cookie || (scheme==='Bearer' ? bearer : '');
  if (!token) {
    return res.status(401).json({ success: false, message: 'Authentication required.' });
  }

  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET, { issuer: 'wealthbridge', algorithms: ['HS256'] });
    if (await isRevoked(token)) return res.status(401).json({ success: false, message: 'Session revoked.' });
    const user = await User.findById(payload.sub).select('_id name email role status sessionVersion twoFactorEnabled isVerified');
    if (!user || user.status !== 'active') {
      return res.status(401).json({ success: false, message: 'Account is unavailable.' });
    }
    if ((payload.sv ?? 0) !== (user.sessionVersion ?? 0)) return res.status(401).json({ success: false, message: 'Security settings changed. Sign in again.' });
    const verificationAllowed = req.baseUrl === '/api/auth' &&
      ((req.method === 'GET' && req.path === '/me') ||
       (req.method === 'POST' && ['/email-verification/send', '/email-verification/confirm'].includes(req.path)));
    if (user.role === 'user' && user.isVerified !== true && !verificationAllowed) {
      return res.status(403).json({ success: false, code: 'EMAIL_VERIFICATION_REQUIRED', message: 'Verify your email address before accessing this feature.' });
    }
    req.user = user;
    return cookie ? csrfGuard(req,res,next) : next();
  } catch (error) {
    if (error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError') {
      return res.status(401).json({ success: false, message: 'Invalid or expired session.' });
    }
    return next(error);
  }
};

const requireAdmin = (req, res, next) => {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ success: false, message: 'Administrator access required.' });
  }
  return next();
};

module.exports = { requireAuth, requireAdmin };
