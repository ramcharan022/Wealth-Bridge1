const crypto = require('crypto');
const { User } = require('../models');
const emailOtp = require('./applicationOtp');

const digest = (user, challenge, code) => emailOtp.digest(
  'login:' + String(user._id), challenge + ':' + user.email, code
);

async function send(user) {
  const now = new Date();
  const challenge = crypto.randomBytes(32).toString('hex');
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const protectedCode = digest(user, challenge, code);
  const owner = { _id: user._id, email: user.email, role: 'user', status: 'active',
    isVerified: true, twoFactorEnabled: { $ne: true },
    sessionVersion: user.sessionVersion ?? 0 };
  const cutoff = new Date(now.getTime() - 3600000);
  const cooldown = { $or: [
    { loginOtpSentAt: { $exists: false } },
    { loginOtpSentAt: { $lte: new Date(now.getTime() - 60000) } }
  ] };
  const fields = {
    loginOtpChallenge: challenge, loginOtpDigest: protectedCode,
    loginOtpSentAt: now, loginOtpExpiresAt: new Date(now.getTime() + 300000),
    loginOtpAttempts: 0, loginOtpSessionVersion: user.sessionVersion ?? 0
  };
  let result = await User.updateOne({ ...owner, $and: [cooldown, { $or: [
    { loginOtpWindowAt: { $exists: false } },
    { loginOtpWindowAt: { $lte: cutoff } }
  ] }] }, { $set: { ...fields, loginOtpWindowAt: now, loginOtpSends: 1 } });
  if (!result.modifiedCount) {
    result = await User.updateOne({ ...owner, ...cooldown,
      loginOtpWindowAt: { $gt: cutoff }, loginOtpSends: { $lt: 5 }
    }, { $set: fields, $inc: { loginOtpSends: 1 } });
  }
  if (!result.modifiedCount) return { status: 409, message: 'Login verification unavailable or resend limit reached. Try again later.' };
  try {
    await emailOtp.deliver(user.email, code, 'login');
  } catch (_) {
    await User.updateOne({ ...owner, loginOtpChallenge: challenge, loginOtpDigest: protectedCode },
      { $unset: { loginOtpChallenge: '', loginOtpDigest: '', loginOtpExpiresAt: '', loginOtpSessionVersion: '' } });
    return { status: 503, message: 'Login email delivery unavailable. Try again later.' };
  }
  return { status: 200, challenge, expiresIn: 300, resendAfter: 60 };
}

module.exports = { send, digest };
