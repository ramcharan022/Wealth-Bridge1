const mongoose = require('mongoose');
const crypto = require('crypto');
const schema = new mongoose.Schema({
  digest: { type: String, required: true, unique: true },
  expiresAt: { type: Date, required: true, expires: 0 }
});
const RevokedSession = mongoose.models.RevokedSession || mongoose.model('RevokedSession', schema);
const digest = token => crypto.createHash('sha256').update(token).digest('hex');
async function revoke(token, exp) {
  await RevokedSession.updateOne({ digest: digest(token) },
    { $setOnInsert: { expiresAt: new Date(exp * 1000) } }, { upsert: true });
}
async function isRevoked(token) {
  return Boolean(await RevokedSession.exists({ digest: digest(token) }));
}
module.exports = { revoke, isRevoked, digest };
