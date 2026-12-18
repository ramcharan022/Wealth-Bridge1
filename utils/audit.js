const { ActivityLog } = require('../models');

const recordActivity = (admin, action, recordType, affectedRecord, details = {}) =>
  ActivityLog.create({ admin: admin._id, action, recordType, affectedRecord: String(affectedRecord), details });

module.exports = recordActivity;
