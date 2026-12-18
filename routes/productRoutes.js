const express = require('express');
const { body } = require('express-validator');
const { Bank, LoanProduct, InvestmentScheme, InsurancePlan } = require('../models');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const recordActivity = require('../utils/audit');
const asyncHandler = require('../utils/asyncHandler');
const validateRequest = require('../utils/validateRequest');

const cache = require('../utils/catalogCache');
const router = express.Router();
const categories = {
  loan: { model: LoanProduct, recordType: 'loan-product' },
  investment: { model: InvestmentScheme, recordType: 'investment-scheme' },
  insurance: { model: InsurancePlan, recordType: 'insurance-plan' }
};
const checkCategory = (req, res, next) => {
  if (!categories[req.params.category]) {
    return res.status(400).json({ success: false, message: 'Category must be loan, investment, or insurance.' });
  }
  return next();
};
const editableFields = new Set([
  'type', 'interestRate', 'processingFee', 'minAmount', 'maxAmount', 'tenureMonths',
  'lockInYears', 'riskLevel', 'description', 'taxBenefits', 'companyName', 'premiumBase',
  'coverageAmount', 'waitingPeriodMonths', 'claimSettlementRatio', 'networkHospitals',
  'benefits', 'exclusions', 'requiredDocuments', 'eligibilityCriteria', 'faqs', 'bank', 'active'
]);

router.get('/banks', asyncHandler(async (req, res) => {
  const banks = await Bank.find().sort({ name: 1 });
  res.json({ success: true, data: banks });
}));

router.get('/:category', checkCategory, asyncHandler(async (req, res) => {
  const { model: Product } = categories[req.params.category];
  const cacheable = !req.query.search;
  if (cacheable) { const cached = await cache.read(req.params.category); if (cached) return res.json({success:true,data:cached}); }
  const query = { active: { $ne: false } };
  if (req.query.search) {
    const search = String(req.query.search).trim().slice(0, 100);
    query.$or = [
      { type: new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') },
      { companyName: new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') },
      { description: new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }
    ];
  }
  const cursor = Product.find(query);
  if (req.params.category !== 'insurance') cursor.populate('bank', 'name logo rating');
  const products = await cursor.sort({ createdAt: -1 });
  if (cacheable) await cache.write(req.params.category, products);
  res.json({ success: true, data: products });
}));

router.post('/:category', requireAuth, requireAdmin, checkCategory, [
  body('type').optional().trim().isLength({ min: 2, max: 120 }),
  body('interestRate').optional().isFloat({ min: 0 }),
  body('premiumBase').optional().isFloat({ min: 0 }),
  body('coverageAmount').optional().isFloat({ min: 0 }),
  validateRequest
], asyncHandler(async (req, res) => {
  const { model: Product, recordType } = categories[req.params.category];
  const payload = Object.fromEntries(
    Object.entries(req.body || {}).filter(([field]) => editableFields.has(field))
  );
  const product = await Product.create(payload);
  await cache.invalidate(req.params.category);
  await recordActivity(req.user, 'product.created', recordType, product._id, { category: req.params.category });
  res.status(201).json({ success: true, data: product });
}));

router.patch('/:category/:id', requireAuth, requireAdmin, checkCategory, [
  body('interestRate').optional().isFloat({ min: 0 }),
  body('premiumBase').optional().isFloat({ min: 0 }),
  body('coverageAmount').optional().isFloat({ min: 0 }),
  validateRequest
], asyncHandler(async (req, res) => {
  const { model: Product, recordType } = categories[req.params.category];
  const updates = Object.fromEntries(
    Object.entries(req.body || {}).filter(([field]) => editableFields.has(field))
  );
  if (!Object.keys(updates).length) {
    return res.status(400).json({ success: false, message: 'No editable product fields were provided.' });
  }
  const product = await Product.findByIdAndUpdate(req.params.id, updates, { new: true, runValidators: true });
  if (!product) return res.status(404).json({ success: false, message: 'Product not found.' });
  await cache.invalidate(req.params.category);
  await recordActivity(req.user, 'product.updated', recordType, product._id, { fields: Object.keys(updates) });
  res.json({ success: true, data: product });
}));

router.delete('/:category/:id', requireAuth, requireAdmin, checkCategory, asyncHandler(async (req, res) => {
  const { model: Product, recordType } = categories[req.params.category];
  const product = await Product.findByIdAndUpdate(req.params.id, { active: false }, { new: true });
  if (!product) return res.status(404).json({ success: false, message: 'Product not found.' });
  await cache.invalidate(req.params.category);
  await recordActivity(req.user, 'product.deactivated', recordType, product._id);
  res.json({ success: true, data: product });
}));

module.exports = router;
