const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const { Schema } = mongoose;

const userSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  email: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    trim: true,
    validate: {
      validator(email) {
        return this.role === 'admin'
          ? /^[^\s@]+@admin\.com$/.test(email)
          : /^[^\s@]+@gmail\.com$/.test(email);
      },
      message: 'Users must use @gmail.com and admins must use @admin.com email addresses.'
    }
  },
  password: { type: String, required: true, minlength: 8, select: false },
  role: { type: String, enum: ['user', 'admin'], default: 'user', immutable: true },
  status: { type: String, enum: ['active', 'inactive'], default: 'active' },
  isVerified: { type: Boolean, default: false },
  emailVerificationDigest: { type: String, select: false },
  emailVerificationExpiresAt: Date,
  emailVerificationSentAt: Date,
  emailVerificationAttempts: { type: Number, default: 0 },
  emailVerificationWindowAt: Date,
  emailVerificationSends: { type: Number, default: 0 },
  // Separate, short-lived login challenge; never expose these fields in account responses.
  loginOtpChallenge: { type: String, select: false },
  loginOtpDigest: { type: String, select: false },
  loginOtpExpiresAt: { type: Date, select: false },
  loginOtpSentAt: { type: Date, select: false },
  loginOtpAttempts: { type: Number, default: 0, select: false },
  loginOtpWindowAt: { type: Date, select: false },
  loginOtpSends: { type: Number, default: 0, select: false },
  loginOtpSessionVersion: { type: Number, select: false },
  sessionVersion: { type: Number, default: 0 },
  twoFactorEnabled: { type: Boolean, default: false },
  twoFactorSecret: { type: String, select: false },
  twoFactorPending: { type: String, select: false },
  twoFactorPendingUntil: { type: Date, select: false },
  twoFactorLastCounter: { type: Number, default: -1, select: false },
  twoFactorRecovery: { type: [String], default: [], select: false },
  profile: { type: Schema.Types.Mixed, default: {} }
}, { timestamps: true });

userSchema.pre('save', async function hashPassword() {
  if (this.isModified('password')) this.password = await bcrypt.hash(this.password, 12);
});
userSchema.methods.comparePassword = function comparePassword(password) {
  return bcrypt.compare(password, this.password);
};
userSchema.index({ name: 'text', email: 'text' });

const bankSchema = new Schema({
  name: { type: String, required: true, trim: true },
  logo: String,
  type: String,
  rating: Number,
  baseInterestRate: Number
}, { timestamps: true, strict: false });

const productBase = {
  active: { type: Boolean, default: true },
  eligibilityCriteria: { type: String, default: '' }
};
const loanProductSchema = new Schema({
  ...productBase,
  bank: { type: Schema.Types.ObjectId, ref: 'Bank' },
  type: { type: String, required: true, trim: true },
  interestRate: { type: Number, required: true, min: 0 },
  processingFee: { type: Number, default: 0, min: 0 },
  minAmount: { type: Number, default: 0, min: 0 },
  maxAmount: { type: Number, default: 0, min: 0 },
  tenureMonths: { type: Number, default: 12, min: 1 },
  requiredDocuments: [String],
  faqs: [Schema.Types.Mixed]
}, { timestamps: true, strict: false });

const investmentSchemeSchema = new Schema({
  ...productBase,
  bank: { type: Schema.Types.ObjectId, ref: 'Bank' },
  type: { type: String, required: true, trim: true },
  interestRate: { type: Number, required: true, min: 0 },
  minAmount: { type: Number, default: 0, min: 0 },
  maxAmount: { type: Number, default: 0, min: 0 },
  lockInYears: { type: Number, default: 1, min: 0 },
  riskLevel: { type: String, default: 'Low' },
  description: String,
  taxBenefits: { type: Boolean, default: false },
  faqs: [Schema.Types.Mixed]
}, { timestamps: true, strict: false });

const insurancePlanSchema = new Schema({
  ...productBase,
  companyName: { type: String, required: true, trim: true },
  type: { type: String, required: true, trim: true },
  premiumBase: { type: Number, required: true, min: 0 },
  coverageAmount: { type: Number, required: true, min: 0 },
  waitingPeriodMonths: { type: Number, default: 0, min: 0 },
  claimSettlementRatio: Number,
  networkHospitals: Number,
  benefits: [String],
  exclusions: [String],
  faqs: [Schema.Types.Mixed]
}, { timestamps: true, strict: false });

const applicationSchema = new Schema({
  applicant: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  category: { type: String, enum: ['loan', 'investment', 'insurance'], required: true, index: true },
  product: { type: Schema.Types.ObjectId, refPath: 'productModel' },
  productModel: { type: String, enum: ['LoanProduct', 'InvestmentScheme', 'InsurancePlan'] },
  applicantName: { type: String, required: true, trim: true },
  applicantEmail: { type: String, required: true, lowercase: true, trim: true },
  amount: { type: Number, min: 0, default: 0 },
  details: { type: Schema.Types.Mixed, default: {} },
  status: {
    type: String,
    enum: ['Submitted', 'Documents Under Review', 'Bank Review', 'Approved', 'Rejected', 'Disbursed'],
    default: 'Submitted',
    index: true
  },
  documents: [{
    originalName: { type: String, required: true },
    filename: { type: String, required: true },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true },
    status: { type: String, enum: ['Pending', 'Verified', 'Rejected', 'Additional Required'], default: 'Pending' },
    reason: String,
    uploadedAt: { type: Date, default: Date.now },
    reviewedAt: Date,
    reviewedBy: { type: Schema.Types.ObjectId, ref: 'User' }
  }],
  history: [{
    previousStatus: { type: String, default: null },
    status: { type: String, required: true },
    adminId: { type: Schema.Types.ObjectId, ref: 'User' },
    remarks: { type: String, default: '' },
    timestamp: { type: Date, default: Date.now }
  }],
  consent: {
    state: { type: String, enum: ['Not Requested', 'Pending', 'Verified', 'Declined'], default: 'Not Requested' },
    requestId: String,
    requestedAt: Date,
    requestedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    terms: { type: Schema.Types.Mixed },
    termsDigest: String,
    verifiedAt: Date,
    verifiedEmail: String,
    declinedAt: Date,
    otpDigest: { type: String, select: false },
    otpExpiresAt: Date,
    otpSentAt: Date,
    otpEmail: { type: String, select: false },
    otpSends: { type: Number, default: 0 },
    otpAttempts: { type: Number, default: 0 }
  },
  consentHistory: [{
    action: { type: String, required: true },
    actor: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    requestId: String,
    termsDigest: String,
    timestamp: { type: Date, default: Date.now }
  }],
  officerRemarks: { type: String, default: '' },
  submittedAt: { type: Date, default: Date.now },
  completedAt: Date
}, { timestamps: true, optimisticConcurrency: true });
applicationSchema.index({ applicantName: 'text', applicantEmail: 'text' });

const notificationSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  message: { type: String, required: true, maxlength: 500 },
  type: { type: String, enum: ['info', 'success', 'warning', 'error'], default: 'info' },
  application: { type: Schema.Types.ObjectId, ref: 'Application' },
  read: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now }
});

const reviewSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  productId: { type: Schema.Types.ObjectId, required: true },
  category: { type: String, enum: ['loan', 'investment', 'insurance'], required: true },
  rating: { type: Number, min: 1, max: 5, required: true },
  comment: { type: String, maxlength: 2000 }
}, { timestamps: true });

const activityLogSchema = new Schema({
  admin: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  action: { type: String, required: true },
  affectedRecord: { type: String, required: true },
  recordType: { type: String, required: true },
  details: { type: Schema.Types.Mixed, default: {} },
  createdAt: { type: Date, default: Date.now, index: true }
});

const adminInvitationSchema = new Schema({
  email: { type: String, required: true, lowercase: true, trim: true },
  tokenHash: { type: String, required: true, select: false },
  createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  expiresAt: { type: Date, required: true },
  usedAt: Date
}, { timestamps: true });
adminInvitationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const model = (name, schema) => mongoose.models[name] || mongoose.model(name, schema);

module.exports = {
  User: model('User', userSchema),
  Bank: model('Bank', bankSchema),
  LoanProduct: model('LoanProduct', loanProductSchema),
  InvestmentScheme: model('InvestmentScheme', investmentSchemeSchema),
  InsurancePlan: model('InsurancePlan', insurancePlanSchema),
  Application: model('Application', applicationSchema),
  Notification: model('Notification', notificationSchema),
  Review: model('Review', reviewSchema),
  ActivityLog: model('ActivityLog', activityLogSchema),
  AdminInvitation: model('AdminInvitation', adminInvitationSchema)
};
