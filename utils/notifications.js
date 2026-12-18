const { Notification, User } = require('../models');

const notifyUser = async (userId, message, type, applicationId, io) => {
  const notification = await Notification.create({
    user: userId,
    message,
    type,
    application: applicationId
  });
  if (io) io.to(`user:${userId}`).emit('notification', notification);
  if (process.env.EMAIL_ENABLED === 'true') {
    await require('./emailQueue').enqueue(userId, notification._id).catch(() => console.error('Email delivery failed'));
  }
  return notification;
};

const notifyAdmins = async (message, applicationId, io) => {
  const admins = await User.find({ role: 'admin', status: 'active' }).select('_id');
  if (!admins.length) return;
  const notifications = await Notification.insertMany(admins.map((admin) => ({
    user: admin._id,
    message,
    type: 'info',
    application: applicationId
  })));
  if (io) {
    notifications.forEach((notification) => {
      io.to(`user:${notification.user}`).emit('notification', notification);
    });
  }
};

module.exports = { notifyUser, notifyAdmins };
