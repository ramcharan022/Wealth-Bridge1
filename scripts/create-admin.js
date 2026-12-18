require('dotenv').config();
const mongoose = require('mongoose');
const connectDB = require('../config/db');
const { User } = require('../models');

const createAdmin = async () => {
  const { ADMIN_NAME, ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
  if (!ADMIN_NAME || !ADMIN_EMAIL || !ADMIN_PASSWORD) {
    throw new Error('Set ADMIN_NAME, ADMIN_EMAIL, and ADMIN_PASSWORD in the environment before running this command.');
  }
  const name = ADMIN_NAME.trim();
  const email = ADMIN_EMAIL.trim().toLowerCase();
  if (!name) throw new Error('ADMIN_NAME cannot be empty.');
  if (!/^[^\s@]+@admin\.com$/i.test(email)) {
    throw new Error('ADMIN_EMAIL must use the @admin.com domain.');
  }
  if (ADMIN_PASSWORD.length < 12) {
    throw new Error('ADMIN_PASSWORD must contain at least 12 characters.');
  }

  await connectDB();
  if (await User.exists({ email })) throw new Error('An account with ADMIN_EMAIL already exists.');
  const admin = await User.create({
    name,
    email,
    password: ADMIN_PASSWORD,
    role: 'admin',
    isVerified: true
  });
  console.log(`Administrator created: ${admin.email}`);
};

createAdmin()
  .catch((error) => {
    console.error(`Admin creation failed: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState) await mongoose.disconnect();
  });
