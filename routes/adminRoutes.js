const express = require('express');
const crypto = require('crypto');
const mongoose = require('mongoose');
const { Application, User, LoanProduct, InvestmentScheme, InsurancePlan, ActivityLog } = require('../models');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const asyncHandler = require('../utils/asyncHandler');
const recordActivity = require('../utils/audit');
const { notifyUser } = require('../utils/notifications');

const router = express.Router();
router.use(requireAuth, requireAdmin);

const productModels = {
  loan: LoanProduct,
  investment: InvestmentScheme,
  insurance: InsurancePlan
};
const transitions = {
  Submitted: ['Documents Under Review', 'Rejected'],
  'Documents Under Review': ['Bank Review', 'Rejected'],
  'Bank Review': ['Approved', 'Rejected'],
  Approved: ['Disbursed'],
  Rejected: [],
  Disbursed: []
};
const snapshotTerms = (application, product) => {
  const terms = {
    category: application.category,
    productId: String(product._id),
    productType: product.type,
    amount: application.amount,
    interestRate: product.interestRate ?? null,
    tenureMonths: product.tenureMonths ?? null,
    processingFee: product.processingFee ?? null,
    premiumBase: product.premiumBase ?? null,
    coverageAmount: product.coverageAmount ?? null,
    lockInYears: product.lockInYears ?? null,
    riskLevel: product.riskLevel ?? null,
    waitingPeriodMonths: product.waitingPeriodMonths ?? null
  };
  return terms;
};
const termsDigest = terms => crypto.createHash('sha256').update(JSON.stringify(terms)).digest('hex');
const documentsVerified = (application) => application.documents.length > 0 &&
  application.documents.every(document => document.status === 'Verified');
// A status flag alone is not evidence of applicant OTP confirmation.
const hasConfirmedConsent = application => {
  const c = application.consent;
  if (c?.state !== 'Verified' || !c.requestId || !c.termsDigest || !c.verifiedAt ||
      !c.verifiedEmail || !c.otpSentAt || !application.applicantEmail ||
      c.verifiedEmail !== application.applicantEmail ||
      !Number.isFinite(new Date(c.verifiedAt).getTime()) ||
      !Number.isFinite(new Date(c.otpSentAt).getTime()) ||
      new Date(c.verifiedAt) < new Date(c.otpSentAt) ||
      new Date(c.verifiedAt) - new Date(c.otpSentAt) > 300000) return false;
  return (application.consentHistory || []).some(event =>
    event.action === 'confirmed' && String(event.actor) === String(application.applicant) &&
    event.requestId === c.requestId && event.termsDigest === c.termsDigest);
};
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const dateRange = (query) => {
  const range = {};
  if (query.from && !Number.isNaN(Date.parse(query.from))) range.$gte = new Date(query.from);
  if (query.to && !Number.isNaN(Date.parse(query.to))) {
    const to = new Date(query.to);
    to.setHours(23, 59, 59, 999);
    range.$lte = to;
  }
  return Object.keys(range).length ? range : null;
};
const validateDateFilters = (req, res, next) => {
  const from = req.query.from ? Date.parse(req.query.from) : null;
  const to = req.query.to ? Date.parse(req.query.to) : null;
  if ((req.query.from && Number.isNaN(from)) || (req.query.to && Number.isNaN(to))) {
    return res.status(400).json({ success: false, message: 'Date filters must be valid dates.' });
  }
  if (from !== null && to !== null && from > to) {
    return res.status(400).json({ success: false, message: 'The start date must be on or before the end date.' });
  }
  return next();
};
const validateApplicationFilters = (req, res, next) => {
  if (req.query.category && !['loan', 'investment', 'insurance'].includes(req.query.category)) {
    return res.status(400).json({ success: false, message: 'Category must be loan, investment, or insurance.' });
  }
  if (req.query.status && !['Submitted', 'Documents Under Review', 'Bank Review', 'Approved', 'Rejected', 'Disbursed'].includes(req.query.status)) {
    return res.status(400).json({ success: false, message: 'Application status filter is invalid.' });
  }
  return validateDateFilters(req, res, next);
};
const fillMonthlySeries = (items) => {
  const values = new Map(items.map(({ _id, count }) => [_id, count]));
  const now = new Date();
  return Array.from({ length: 12 }, (_value, index) => {
    const date = new Date(now.getFullYear(), now.getMonth() - 11 + index, 1);
    const month = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    return { month, count: values.get(month) || 0 };
  });
};
const pageOptions = (query) => ({
  page: Math.max(1, Number.parseInt(query.page, 10) || 1),
  limit: Math.min(100, Math.max(1, Number.parseInt(query.limit, 10) || 20))
});
const applicationMatch = (query) => {
  const match = {};
  if (['loan', 'investment', 'insurance'].includes(query.category)) match.category = query.category;
  if (['Submitted', 'Documents Under Review', 'Bank Review', 'Approved', 'Rejected', 'Disbursed'].includes(query.status)) {
    match.status = query.status;
  }
  const range = dateRange(query);
  if (range) match.createdAt = range;
  if (query.search) {
    const search = String(query.search).trim().slice(0, 100);
    const searchExpression = new RegExp(escapeRegex(search), 'i');
    const or = [{ applicantName: searchExpression }, { applicantEmail: searchExpression }];
    if (mongoose.isValidObjectId(search)) or.push({ _id: search });
    match.$or = or;
  }
  return match;
};

router.get('/stats', asyncHandler(async (_req, res) => {
  const [
    totalUsers,
    totalApplications,
    categoryCounts,
    statusCounts,
    monthlyApplications,
    monthlyUsers,
    processing
  ] = await Promise.all([
    User.countDocuments({ role: 'user' }),
    Application.countDocuments(),
    Application.aggregate([
      { $group: { _id: '$category', count: { $sum: 1 } } }
    ]),
    Application.aggregate([
      { $group: { _id: '$status', count: { $sum: 1 } } }
    ]),
    Application.aggregate([
      { $match: { createdAt: { $gte: new Date(new Date().getFullYear(), new Date().getMonth() - 11, 1) } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$createdAt' } }, count: { $sum: 1 } } },
      { $sort: { _id: 1 } }
    ]),
    User.aggregate([
      { $match: { role: 'user', createdAt: { $gte: new Date(new Date().getFullYear(), new Date().getMonth() - 11, 1) } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$createdAt' } }, count: { $sum: 1 } } },
      { $sort: { _id: 1 } }
    ]),
    Application.aggregate([
      { $match: { status: { $in: ['Approved', 'Rejected', 'Disbursed'] } } },
      { $project: { days: { $divide: [{ $subtract: [{ $ifNull: ['$completedAt', '$updatedAt'] }, '$submittedAt'] }, 86400000] } } },
      { $group: { _id: null, averageDays: { $avg: '$days' } } }
    ])
  ]);
  const statuses = Object.fromEntries(statusCounts.map(({ _id, count }) => [_id, count]));
  const categories = Object.fromEntries(categoryCounts.map(({ _id, count }) => [_id, count]));
  const approved = (statuses.Approved || 0) + (statuses.Disbursed || 0);
  const rejected = statuses.Rejected || 0;
  const decided = approved + rejected;
  res.json({
    success: true,
    data: {
      totalUsers,
      totalApplications,
      categoryCounts: {
        loan: categories.loan || 0,
        investment: categories.investment || 0,
        insurance: categories.insurance || 0
      },
      statusCounts: {
        submitted: statuses.Submitted || 0,
        documentsUnderReview: statuses['Documents Under Review'] || 0,
        bankReview: statuses['Bank Review'] || 0,
        approved: statuses.Approved || 0,
        rejected,
        disbursed: statuses.Disbursed || 0
      },
      pendingApplications: (statuses.Submitted || 0) + (statuses['Documents Under Review'] || 0) + (statuses['Bank Review'] || 0),
      approvalRate: decided ? Number(((approved / decided) * 100).toFixed(1)) : 0,
      rejectionRate: decided ? Number(((rejected / decided) * 100).toFixed(1)) : 0,
      averageProcessingDays: Number((processing[0]?.averageDays || 0).toFixed(1)),
      monthlyApplications: fillMonthlySeries(monthlyApplications),
      monthlyUsers: fillMonthlySeries(monthlyUsers)
    }
  });
}));

router.get('/reports', validateApplicationFilters, asyncHandler(async (req, res) => {
  const match = applicationMatch(req.query);
  const [
    total,
    byCategory,
    byStatus,
    monthly,
    processing
  ] = await Promise.all([
    Application.countDocuments(match),
    Application.aggregate([{ $match: match }, { $group: { _id: '$category', count: { $sum: 1 } } }]),
    Application.aggregate([{ $match: match }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    Application.aggregate([
      { $match: match },
      { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$createdAt' } }, count: { $sum: 1 } } },
      { $sort: { _id: 1 } }
    ]),
    Application.aggregate([
      { $match: { ...match, status: { $in: ['Approved', 'Rejected', 'Disbursed'] } } },
      { $project: { days: { $divide: [{ $subtract: [{ $ifNull: ['$completedAt', '$updatedAt'] }, '$submittedAt'] }, 86400000] } } },
      { $group: { _id: null, averageDays: { $avg: '$days' } } }
    ])
  ]);
  const statusCounts = Object.fromEntries(byStatus.map(({ _id, count }) => [_id, count]));
  const approved = (statusCounts.Approved || 0) + (statusCounts.Disbursed || 0);
  const rejected = statusCounts.Rejected || 0;
  const decided = approved + rejected;
  res.json({
    success: true,
    data: {
      total,
      approved,
      rejected,
      pending: (statusCounts.Submitted || 0) + (statusCounts['Documents Under Review'] || 0) + (statusCounts['Bank Review'] || 0),
      approvalRate: decided ? Number(((approved / decided) * 100).toFixed(1)) : 0,
      averageProcessingDays: Number((processing[0]?.averageDays || 0).toFixed(1)),
      byCategory: byCategory.map(({ _id, count }) => ({ category: _id, count })),
      byStatus: byStatus.map(({ _id, count }) => ({ status: _id, count })),
      monthly: monthly.map(({ _id, count }) => ({ month: _id, count }))
    }
  });
}));

router.get('/users', validateDateFilters, asyncHandler(async (req, res) => {
  const { page, limit } = pageOptions(req.query);
  const filter = { role: 'user' };
  if (req.query.status && !['active', 'inactive'].includes(req.query.status)) {
    return res.status(400).json({ success: false, message: 'User status filter must be active or inactive.' });
  }
  if (['active', 'inactive'].includes(req.query.status)) filter.status = req.query.status;
  const range = dateRange(req.query);
  if (range) filter.createdAt = range;
  if (req.query.search) {
    const expression = new RegExp(escapeRegex(String(req.query.search).trim().slice(0, 100)), 'i');
    filter.$or = [{ name: expression }, { email: expression }];
  }
  const [users, total] = await Promise.all([
    User.find(filter).select('_id name email role status isVerified createdAt').sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
    User.countDocuments(filter)
  ]);
  res.json({ success: true, data: users, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
}));

router.get('/users/:id', asyncHandler(async (req, res) => {
  const user = await User.findOne({ _id: req.params.id, role: 'user' }).select('_id name email role status isVerified profile createdAt updatedAt');
  if (!user) return res.status(404).json({ success: false, message: 'User not found.' });
  const applications = await Application.find({ applicant: user._id }).sort({ createdAt: -1 }).select('-documents.filename');
  res.json({ success: true, data: { user, applications } });
}));

router.patch('/users/:id/status', asyncHandler(async (req, res) => {
  const { status } = req.body || {};
  if (!['active', 'inactive'].includes(status)) {
    return res.status(400).json({ success: false, message: 'Status must be active or inactive.' });
  }
  const user = await User.findOneAndUpdate(
    { _id: req.params.id, role: 'user' },
    { status },
    { new: true, runValidators: true }
  ).select('_id name email role status createdAt');
  if (!user) return res.status(404).json({ success: false, message: 'User not found.' });
  await recordActivity(req.user, status === 'active' ? 'user.activated' : 'user.deactivated', 'user', user._id, { email: user.email });
  res.json({ success: true, data: user });
}));

router.get('/applications', validateApplicationFilters, asyncHandler(async (req, res) => {
  const { page, limit } = pageOptions(req.query);
  const filter = applicationMatch(req.query);
  const [applications, total] = await Promise.all([
    Application.find(filter)
      .populate('applicant', 'name email status createdAt')
      .populate('product')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Application.countDocuments(filter)
  ]);
  res.json({ success: true, data: applications, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
}));

router.get('/applications/:id', asyncHandler(async (req, res) => {
  const application = await Application.findById(req.params.id)
    .populate('applicant', 'name email status profile createdAt')
    .populate('product')
    .populate('history.adminId', 'name email')
    .populate('documents.reviewedBy', 'name');
  if (!application) return res.status(404).json({ success: false, message: 'Application not found.' });
  res.json({ success: true, data: application });
}));

router.post('/applications/:id/verification', asyncHandler(async (req, res) => {
  const application = await Application.findById(req.params.id).populate('product');
  if (!application) return res.status(404).json({ success: false, message: 'Application not found.' });
  if (application.status !== 'Bank Review' || !documentsVerified(application)) {
    return res.status(409).json({ success: false, message: 'Move to bank review and verify all documents first.' });
  }
  const reissue = req.body?.reissue === true;
  if (hasConfirmedConsent(application) || (['Pending', 'Verified'].includes(application.consent?.state) && !reissue)) {
    return res.status(409).json({ success: false, message: 'A verification request already exists.' });
  }
  const product = application.product;
  if (!product || product.active === false) return res.status(409).json({ success: false, message: 'A valid financial product is required.' });
  const terms = snapshotTerms(application, product);
  if (['Pending', 'Verified'].includes(application.consent?.state)) {
    application.consentHistory.push({ action: 'superseded', actor: req.user._id, requestId: application.consent.requestId, termsDigest: application.consent.termsDigest });
  }
  application.consent = {
    otpAttempts: 0, otpSends: 0,
    state: 'Pending',
    requestId: crypto.randomUUID(),
    requestedAt: new Date(),
    requestedBy: req.user._id,
    terms,
    termsDigest: termsDigest(terms)
  };
  application.consentHistory.push({ action: 'requested', actor: req.user._id, requestId: application.consent.requestId, termsDigest: application.consent.termsDigest });
  await application.save();
  await Promise.allSettled([
    recordActivity(req.user, 'application.verification-requested', 'application', application._id, { requestId: application.consent.requestId }),
    notifyUser(application.applicant, 'Please review your financial application terms and confirm your consent.', 'info', application._id, req.app.get('io'))
  ]);
  res.json({ success: true, data: application });
}));

router.patch('/applications/:id/status', asyncHandler(async (req, res) => {
  const { status, remarks = '' } = req.body || {};
  const application = await Application.findById(req.params.id);
  if (!application) return res.status(404).json({ success: false, message: 'Application not found.' });
  if (!Object.prototype.hasOwnProperty.call(transitions, status)) {
    return res.status(400).json({ success: false, message: 'Invalid application status.' });
  }
  if (!transitions[application.status].includes(status)) {
    return res.status(409).json({ success: false, message: `Cannot move an application from ${application.status} to ${status}.` });
  }
  if (typeof remarks !== 'string' || remarks.length > 2000) {
    return res.status(400).json({ success: false, message: 'Remarks must be 2,000 characters or fewer.' });
  }
  if (['Approved', 'Disbursed'].includes(status) && (!documentsVerified(application) || !hasConfirmedConsent(application))) {
    return res.status(409).json({ success: false, message: 'Verified documents and recorded applicant OTP confirmation are required before approval or disbursement.' });
  }
  if (status === 'Approved') {
    const Product = productModels[application.category];
    const product = await Product.findOne({ _id: application.product, active: { $ne: false } });
    if (!product || termsDigest(snapshotTerms(application, product)) !== application.consent.termsDigest ||
        termsDigest(application.consent.terms) !== application.consent.termsDigest) {
      application.consentHistory.push({ action: 'invalidated-by-terms-change', actor: req.user._id, requestId: application.consent.requestId, termsDigest: application.consent.termsDigest });
      application.consent = { state: 'Not Requested' };
      await application.save();
      return res.status(409).json({ success: false, message: 'Financial terms changed. Request fresh user consent.' });
    }
  }
  const previousStatus = application.status;
  application.status = status;
  application.officerRemarks = remarks.trim();
  application.history.push({
    previousStatus,
    status,
    adminId: req.user._id,
    remarks: remarks.trim(),
    timestamp: new Date()
  });
  if (status === 'Approved') application.consentHistory.push({ action: 'approved', actor: req.user._id, requestId: application.consent.requestId, termsDigest: application.consent.termsDigest });
  if (['Approved', 'Rejected', 'Disbursed'].includes(status)) application.completedAt = new Date();
  await application.save();

  const messages = {
    'Documents Under Review': 'Your documents are under review.',
    'Bank Review': 'Your application has moved to bank review.',
    Approved: 'Your application has been approved.',
    Rejected: `Your application has been rejected.${remarks.trim() ? ` Reason: ${remarks.trim()}` : ''}`,
    Disbursed: 'Your application has been disbursed.'
  };
  // The state is already committed; a notification failure must not report it as unsaved.
  const effects = await Promise.allSettled([
    recordActivity(req.user, `application.${status.toLowerCase().replace(/\s+/g, '-')}`, 'application', application._id, { previousStatus, status, remarks: remarks.trim() }),
    notifyUser(application.applicant, messages[status], status === 'Rejected' ? 'error' : 'success', application._id, req.app.get('io'))
  ]);
  if (effects.some(effect => effect.status === 'rejected')) console.error('Application status side effect failed:', String(application._id));
  res.json({ success: true, data: application });
}));

router.patch('/applications/:id/documents/:documentId', asyncHandler(async (req, res) => {
  const { action, reason = '' } = req.body || {};
  if (!['verify', 'reject', 'request-additional'].includes(action)) {
    return res.status(400).json({ success: false, message: 'Action must be verify, reject, or request-additional.' });
  }
  if (typeof reason !== 'string' || reason.length > 2000 || (action !== 'verify' && !reason.trim())) {
    return res.status(400).json({ success: false, message: 'A reason is required for rejected or additional documents.' });
  }
  const application = await Application.findById(req.params.id);
  if (!application) return res.status(404).json({ success: false, message: 'Application not found.' });
  const document = application.documents.id(req.params.documentId);
  if (!document) return res.status(404).json({ success: false, message: 'Document not found.' });

  if (['Approved', 'Rejected', 'Disbursed'].includes(application.status)) {
    return res.status(409).json({ success: false, message: 'Document review is closed for this application.' });
  }
  if (['Pending', 'Verified'].includes(application.consent?.state)) {
    application.consentHistory.push({ action: 'invalidated-by-document-review', actor: req.user._id, requestId: application.consent.requestId, termsDigest: application.consent.termsDigest });
    application.consent = { state: 'Not Requested' };
  }
  const currentStatus = application.status;
  if (currentStatus === 'Submitted') {
    application.status = 'Documents Under Review';
    application.history.push({
      previousStatus: currentStatus,
      status: 'Documents Under Review',
      adminId: req.user._id,
      remarks: 'Document review started.',
      timestamp: new Date()
    });
  }
  document.status = action === 'verify' ? 'Verified' : action === 'reject' ? 'Rejected' : 'Additional Required';
  document.reason = reason.trim();
  document.reviewedAt = new Date();
  document.reviewedBy = req.user._id;
  await application.save();
  await recordActivity(req.user, `document.${action}`, 'application', application._id, {
    documentId: String(document._id),
    reason: reason.trim()
  });
  const message = action === 'verify'
    ? `A document for your ${application.category} application has been verified.`
    : action === 'reject'
      ? `A document for your ${application.category} application was rejected: ${reason.trim()}`
      : `Additional documents are required for your ${application.category} application: ${reason.trim()}`;
  await notifyUser(application.applicant, message, action === 'verify' ? 'success' : 'warning', application._id, req.app.get('io'));
  res.json({ success: true, data: application });
}));

router.get('/products/:category', asyncHandler(async (req, res) => {
  const Product = productModels[req.params.category];
  if (!Product) return res.status(400).json({ success: false, message: 'Category must be loan, investment, or insurance.' });
  const query = Product.find().sort({ createdAt: -1 });
  if (Product.schema.path('bank')) query.populate('bank', 'name logo');
  const products = await query;
  res.json({ success: true, data: products });
}));

router.get('/activity', validateDateFilters, asyncHandler(async (req, res) => {
  const { page, limit } = pageOptions(req.query);
  const filter = {};
  if (req.query.adminId) {
    if (!mongoose.isValidObjectId(req.query.adminId)) {
      return res.status(400).json({ success: false, message: 'Administrator ID is invalid.' });
    }
    filter.admin = req.query.adminId;
  }
  if (req.query.action) filter.action = new RegExp(escapeRegex(String(req.query.action).slice(0, 100)), 'i');
  if (req.query.search) {
    const expression = new RegExp(escapeRegex(String(req.query.search).trim().slice(0, 100)), 'i');
    filter.$or = [
      { action: expression },
      { recordType: expression },
      { affectedRecord: expression }
    ];
  }
  const range = dateRange(req.query);
  if (range) filter.createdAt = range;
  const [logs, total] = await Promise.all([
    ActivityLog.find(filter).populate('admin', 'name email').sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
    ActivityLog.countDocuments(filter)
  ]);
  res.json({ success: true, data: logs, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
}));

module.exports = router;
