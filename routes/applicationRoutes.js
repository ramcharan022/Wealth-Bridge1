const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const express = require('express');
const multer = require('multer');
const mongoose = require('mongoose');
const { body, validationResult } = require('express-validator');
const { Application, LoanProduct, InvestmentScheme, InsurancePlan } = require('../models');
const { requireAuth } = require('../middleware/auth');
const asyncHandler = require('../utils/asyncHandler');
const { notifyAdmins, notifyUser } = require('../utils/notifications');

const router = express.Router();
const uploadDirectory = path.resolve(process.env.UPLOAD_DIRECTORY || path.join(__dirname, '..', 'uploads', 'applications'));
fs.mkdirSync(uploadDirectory, { recursive: true });
const allowedTypes = new Map([
  ['application/pdf', '.pdf'],
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp']
]);
const storage = multer.diskStorage({
  destination: (_req, _file, callback) => callback(null, uploadDirectory),
  filename: (_req, file, callback) => callback(null, `${crypto.randomUUID()}${allowedTypes.get(file.mimetype) || ''}`)
});
const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024, files: 5 },
  fileFilter: (_req, file, callback) => {
    if (!allowedTypes.has(file.mimetype)) {
      return callback(new Error('Documents must be PDF, JPEG, PNG, or WebP files (maximum 5 MB each).'));
    }
    return callback(null, true);
  }
});
const categories = new Set(['loan', 'investment', 'insurance']);
const productModels = {
  loan: 'LoanProduct',
  investment: 'InvestmentScheme',
  insurance: 'InsurancePlan'
};
const productCollections = {
  loan: LoanProduct,
  investment: InvestmentScheme,
  insurance: InsurancePlan
};
const cleanUploadedFiles = (files = []) => Promise.all(
  files.map((file) => fs.promises.unlink(file.path).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
  }))
);
const validateUploadedFiles = async (files = []) => {
  const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  for (const file of files) {
    const handle = await fs.promises.open(file.path, 'r');
    let header;
    try {
      header = Buffer.alloc(12);
      await handle.read(header, 0, header.length, 0);
    } finally {
      await handle.close();
    }
    const matches = file.mimetype === 'application/pdf'
      ? header.subarray(0, 5).toString('ascii') === '%PDF-'
      : file.mimetype === 'image/jpeg'
        ? header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff
        : file.mimetype === 'image/png'
          ? header.subarray(0, 8).equals(pngSignature)
          : file.mimetype === 'image/webp'
            ? header.subarray(0, 4).toString('ascii') === 'RIFF' && header.subarray(8, 12).toString('ascii') === 'WEBP'
            : false;
    if (!matches) return false;
  }
  return true;
};

router.post('/', requireAuth, upload.array('documents', 5), [
  body('category').isIn(['loan', 'investment', 'insurance']),
  body('amount').optional({ values: 'falsy' }).isFloat({ min: 0 }),
  body('details').optional().isString(),
  (req, res, next) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      const safeErrors = errors.array().map(({ value, ...error }) => error);
      return cleanUploadedFiles(req.files).then(() => res.status(400).json({
        success: false,
        message: safeErrors[0].msg || 'Request validation failed.',
        errors: safeErrors
      })).catch(next);
    }
    return next();
  }
], asyncHandler(async (req, res) => {
  if (!(await validateUploadedFiles(req.files))) {
    await cleanUploadedFiles(req.files);
    return res.status(400).json({ success: false, message: 'A document content signature does not match its file type.' });
  }
  const category = req.body.category;
  if (!categories.has(category)) {
    await cleanUploadedFiles(req.files);
    return res.status(400).json({ success: false, message: 'Category must be loan, investment, or insurance.' });
  }

  let details = {};
  try {
    details = req.body.details ? JSON.parse(req.body.details) : {};
  } catch (_error) {
    await cleanUploadedFiles(req.files);
    return res.status(400).json({ success: false, message: 'Application details must be valid JSON.' });
  }
  if (!details || Array.isArray(details) || typeof details !== 'object') {
    await cleanUploadedFiles(req.files);
    return res.status(400).json({ success: false, message: 'Application details must be an object.' });
  }
  if (req.body.product) {
    const Product = productCollections[category];
    const product = mongoose.isValidObjectId(req.body.product)
      ? await Product.findOne({ _id: req.body.product, active: { $ne: false } }).select('_id')
      : null;
    if (!product) {
      await cleanUploadedFiles(req.files);
      return res.status(400).json({ success: false, message: 'The selected financial product is unavailable.' });
    }
  }

  const documents = (req.files || []).map((file) => ({
    originalName: path.basename(file.originalname).slice(0, 255),
    filename: file.filename,
    mimeType: file.mimetype,
    size: file.size
  }));
  let persisted = false;
  try {
    const application = await Application.create({
      applicant: req.user._id,
      category,
      product: req.body.product || undefined,
      productModel: productModels[category],
      applicantName: req.user.name,
      applicantEmail: req.user.email,
      amount: req.body.amount ? Number(req.body.amount) : 0,
      details,
      documents,
      history: [{ previousStatus: null, status: 'Submitted', adminId: null, remarks: 'Application submitted.' }]
    });
    persisted = true;
    const io = req.app.get('io');
    await Promise.allSettled([
      notifyUser(req.user._id, `Your ${category} application has been submitted.`, 'success', application._id, io),
      notifyAdmins(`New ${category} application received from ${req.user.name}.`, application._id, io)
    ]);
    return res.status(201).json({ success: true, data: application });
  } catch (error) {
    if (!persisted) await cleanUploadedFiles(req.files);
    throw error;
  }
}));

router.get('/', requireAuth, asyncHandler(async (req, res) => {
  const applications = await Application.find({ applicant: req.user._id })
    .populate('product')
    .sort({ createdAt: -1 });
  res.json({ success: true, data: applications });
}));

router.post('/:id/documents', requireAuth, asyncHandler(async (req, res, next) => {
  if (req.user.role !== 'user') {
    return res.status(403).json({ success: false, message: 'Only the applicant can upload additional documents.' });
  }
  const application = await Application.findOne({ _id: req.params.id, applicant: req.user._id });
  if (!application) return res.status(404).json({ success: false, message: 'Application not found.' });
  if (['Approved', 'Rejected', 'Disbursed'].includes(application.status)) {
    return res.status(409).json({ success: false, message: 'Documents cannot be added to a closed application.' });
  }
  if (!application.documents.some((document) => ['Additional Required', 'Rejected'].includes(document.status))) {
    return res.status(409).json({ success: false, message: 'Additional documents have not been requested for this application.' });
  }
  req.application = application;
  return next();
}), upload.array('documents', 5), asyncHandler(async (req, res) => {
  if (!req.files || req.files.length === 0) {
    return res.status(400).json({ success: false, message: 'Select at least one document to upload.' });
  }
  if (!(await validateUploadedFiles(req.files))) {
    await cleanUploadedFiles(req.files);
    return res.status(400).json({ success: false, message: 'A document content signature does not match its file type.' });
  }
  const documents = req.files.map((file) => ({
    originalName: path.basename(file.originalname).slice(0, 255),
    filename: file.filename,
    mimeType: file.mimetype,
    size: file.size
  }));
  try {
    req.application.documents.push(...documents);
    if (req.application.consent?.requestId) req.application.consentHistory.push({ action: 'invalidated-by-upload', actor: req.user._id, requestId: req.application.consent.requestId, termsDigest: req.application.consent.termsDigest });
    req.application.consent = { state: 'Not Requested' };
    await req.application.save();
    await notifyAdmins(`Additional documents received for application #${String(req.application._id).slice(-8).toUpperCase()}.`, req.application._id, req.app.get('io')).catch(error => console.error('Notification failed:', error.message));
    return res.status(201).json({ success: true, data: req.application });
  } catch (error) {
    await cleanUploadedFiles(req.files);
    throw error;
  }
}));

// Consent challenges are scoped to the authenticated applicant and request.
const applicationOtp = require('../utils/applicationOtp');
const consentEvent = (req, action) => ({ action, actor: req.user._id, requestId: req.body.requestId, timestamp: new Date(), ...(action === 'confirmed' ? { termsDigest: req.body.termsDigest } : {}) });
const consentFilter = req => ({
  _id: req.params.id, applicant: req.user._id, status: 'Bank Review',
  'consent.state': 'Pending', 'consent.requestId': req.body.requestId
});
const validConsentRequest = (req, res, next) => {
  if (req.user.role !== 'user' || !mongoose.isValidObjectId(req.params.id) ||
      typeof req.body?.requestId !== 'string' || !/^[a-f0-9-]{36}$/i.test(req.body.requestId)) {
    return res.status(400).json({ success: false, message: 'Invalid verification request.' });
  }
  next();
};

router.post('/:id/verification/send', requireAuth, validConsentRequest, asyncHandler(async (req, res) => {
  const now = new Date();
  const challenge = applicationOtp.generate(req.params.id.toLowerCase(), req.body.requestId);
  const application = await Application.findOneAndUpdate({
    ...consentFilter(req),
    $or: [{ 'consent.otpSentAt': { $exists: false } }, { 'consent.otpSentAt': { $lte: new Date(now.getTime() - 60000) } }],
    $and: [
      { $or: [{ 'consent.otpAttempts': { $lt: 5 } }, { 'consent.otpAttempts': { $exists: false } }] },
      { $or: [{ 'consent.otpSends': { $lt: 5 } }, { 'consent.otpSends': { $exists: false } }] }
    ]
  }, { $set: {
    'consent.otpDigest': challenge.digest,
    'consent.otpEmail': req.user.email,
    'consent.otpSentAt': now,
    'consent.otpExpiresAt': new Date(now.getTime() + 300000)
  }, $inc: { __v: 1, 'consent.otpSends': 1, 'consent.otpAttempts': 0 }, $push: { consentHistory: consentEvent(req, 'otp-requested') } }, { new: true });
  if (!application) return res.status(409).json({ success: false, message: 'Request unavailable, send or attempt limit reached, or resend cooldown active. Ask the administrator for a fresh request if the limit is reached.' });
  try {
    await applicationOtp.deliver(req.user.email, challenge.code);
  } catch (error) {
    // Log only safe diagnostic fields, never SMTP credentials, recipient or OTP.
    const code = typeof error?.code === 'string' && /^[A-Z0-9_]+$/.test(error.code) ? error.code : 'UNKNOWN';
    const responseCode = Number.isInteger(error?.responseCode) ? error.responseCode : null;
    console.error('Application OTP delivery failed', { code, responseCode });
    await Application.updateOne({ ...consentFilter(req), 'consent.otpDigest': challenge.digest },
      { $unset: { 'consent.otpDigest': '', 'consent.otpExpiresAt': '', 'consent.otpEmail': '' }, $inc: { __v: 1 }, $push: { consentHistory: consentEvent(req, 'otp-delivery-failed') } });
    return res.status(503).json({ success: false, message: 'Email delivery unavailable. Try again later.' });
  }
  res.json({ success: true, message: 'Confirmation code sent. Valid for five minutes.' });
}));

router.post('/:id/verification/confirm', requireAuth, validConsentRequest, asyncHandler(async (req, res) => {
  if (typeof req.body.code !== 'string' || !/^\d{6}$/.test(req.body.code) || req.body.accepted !== true) {
    return res.status(400).json({ success: false, message: 'Enter the six-digit code and accept the terms.' });
  }
  const filter = { ...consentFilter(req), 'consent.otpExpiresAt': { $gt: new Date() },
    'consent.otpAttempts': { $lt: 5 }, 'consent.otpEmail': req.user.email, 'consent.termsDigest': req.body.termsDigest };
  if (typeof req.body.termsDigest !== 'string' || !/^[a-f0-9]{64}$/.test(req.body.termsDigest)) {
    return res.status(400).json({ success: false, message: 'Review the current application terms.' });
  }
  const digest = applicationOtp.digest(req.params.id.toLowerCase(), req.body.requestId, req.body.code);
  const application = await Application.findOneAndUpdate({ ...filter, 'consent.otpDigest': digest },
    { $set: { 'consent.state': 'Verified', 'consent.verifiedAt': new Date(), 'consent.verifiedEmail': req.user.email },
      $unset: { 'consent.otpDigest': '', 'consent.otpExpiresAt': '', 'consent.otpEmail': '' }, $inc: { __v: 1 }, $push: { consentHistory: consentEvent(req, 'confirmed') } }, { new: true });
  if (!application) {
    await Application.updateOne({ ...filter, 'consent.otpDigest': { $exists: true, $ne: digest } },
      { $inc: { 'consent.otpAttempts': 1, __v: 1 }, $push: { consentHistory: consentEvent(req, 'incorrect-code') } });
    return res.status(400).json({ success: false, message: 'Invalid or expired code, changed terms, or attempt limit reached.' });
  }
  await Promise.allSettled([
    require('../models').User.updateOne({ _id: req.user._id, email: req.user.email, role: 'user' }, { $set: { isVerified: true } }),
    notifyAdmins('Applicant confirmed financial application terms. Final review is required.', application._id, req.app.get('io')),
    notifyUser(req.user._id, 'Your application consent was verified.', 'success', application._id, req.app.get('io'))
  ]);
  res.json({ success: true, message: 'Application consent verified.' });
}));

router.post('/:id/verification/decline', requireAuth, validConsentRequest, asyncHandler(async (req, res) => {
  const application = await Application.findOneAndUpdate(consentFilter(req),
    { $set: { 'consent.state': 'Declined', 'consent.declinedAt': new Date() },
      $unset: { 'consent.otpDigest': '', 'consent.otpExpiresAt': '', 'consent.otpEmail': '' }, $inc: { __v: 1 }, $push: { consentHistory: consentEvent(req, 'declined') } }, { new: true });
  if (!application) return res.status(409).json({ success: false, message: 'Verification request unavailable.' });
  await Promise.allSettled([notifyAdmins('Applicant declined the financial application terms.', application._id, req.app.get('io'))]);
  res.json({ success: true, message: 'Application terms declined.' });
}));

router.get('/:id', requireAuth, asyncHandler(async (req, res) => {
  const application = await Application.findOne({ _id: req.params.id, applicant: req.user._id })
    .populate('product')
    .populate('history.adminId', 'name');
  if (!application) return res.status(404).json({ success: false, message: 'Application not found.' });
  res.json({ success: true, data: application });
}));

router.get('/:id/documents/:documentId', requireAuth, asyncHandler(async (req, res) => {
  const application = await Application.findById(req.params.id).select('applicant documents');
  if (!application) return res.status(404).json({ success: false, message: 'Application not found.' });
  if (req.user.role !== 'admin' && String(application.applicant) !== String(req.user._id)) {
    return res.status(403).json({ success: false, message: 'You cannot access this document.' });
  }
  const document = application.documents.id(req.params.documentId);
  if (!document) return res.status(404).json({ success: false, message: 'Document not found.' });
  const filePath = path.resolve(uploadDirectory, path.basename(document.filename));
  if (path.dirname(filePath) !== uploadDirectory) {
    return res.status(400).json({ success: false, message: 'Invalid document path.' });
  }
  return res.download(filePath, document.originalName);
}));

module.exports = router;
