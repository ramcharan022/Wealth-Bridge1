const crypto = require('crypto');
const { User } = require('../models');
const { verifyCode, decryptSecret } = require('./totp');
const hashRecovery = code => crypto.createHash('sha256').update(code.trim().toUpperCase()).digest('hex');
function recoveryCodes() {
  return Array.from({ length: 10 }, () => crypto.randomBytes(12).toString('hex').toUpperCase());
}
async function consumeFactor(user, code) {
  if (typeof code !== 'string') return false;
  const filter = { _id: user._id, twoFactorEnabled: true, twoFactorSecret: user.twoFactorSecret };
  const step = verifyCode(decryptSecret(user.twoFactorSecret), code, Date.now(), user.twoFactorLastCounter ?? -1);
  if (step !== null) {
    const result = await User.updateOne({ ...filter, twoFactorLastCounter: { $lt: step } }, { $set: { twoFactorLastCounter: step } });
    return result.modifiedCount === 1;
  }
  if (!/^[a-f0-9]{24}$/i.test(code.trim())) return false;
  const hash = hashRecovery(code);
  const result = await User.updateOne({ ...filter, twoFactorRecovery: hash }, { $pull: { twoFactorRecovery: hash } });
  return result.modifiedCount === 1;
}
module.exports = { hashRecovery, recoveryCodes, consumeFactor };
