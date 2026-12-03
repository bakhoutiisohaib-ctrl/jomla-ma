const mongoose = require('mongoose')
const { BUSINESS_TYPES, validBusinessTypes } = require('../utils/businessTypes')

const SupplierSchema = new mongoose.Schema({
  name:               { type: String, required: true },
  profilePending:     { type: Boolean, default: false },
  gender:             { type: String, enum: ['female', 'male', 'undisclosed'], default: 'undisclosed', select: false },
  city:               String,
  phone:              String,
  description:        String,
  avatar:             String,
  products:           [{ type: mongoose.Schema.Types.ObjectId, ref: 'Product' }],
  email:              { type: String, unique: true, required: true, trim: true, lowercase: true },
  password:           { type: String, required: true, select: false },
  role:               { type: String, enum: ['supplier', 'admin', 'buyer', 'staff'], default: 'supplier' },
  businessTypes:      { type: [String], enum: BUSINESS_TYPES, default: [], validate: validBusinessTypes },
  organization:       { type: String, default: '' }, // اسم الشركة أو المنظمة
  permissions:        [{ type: String }],            // صلاحيات الموظف (manage_products, manage_rfq, etc.)
  parentSupplierId:   { type: mongoose.Schema.Types.ObjectId, ref: 'Supplier' }, // للموظف التابع لمنظمة مورد
  organizationId:     { type: mongoose.Schema.Types.ObjectId, ref: 'Organization' },
  tokenVersion:       { type: Number, default: 0, select: false },
  // Deferred authentication identities, not public contact fields. No automatic indexes.
  authGoogleSubject:  { type: String, select: false, match: /^[\x21-\x7e]{1,255}(?![\s\S])/ },
  authGoogleLinkAuditId: { type: String, select: false, match: /^[a-f0-9]{24}(?![\s\S])/ },
  authPhoneLinkAuditId: { type: String, select: false, match: /^[a-f0-9]{24}(?![\s\S])/ },
  authPhoneE164:      { type: String, select: false, match: /^\+212[67][0-9]{8}(?![\s\S])/ },
  // Private deferred OIDC identities; explicit index migration required.
  authAppleIdentityHash: { type: String, select: false, match: /^[a-f0-9]{64}(?![\s\S])/ },
  authAppleLinkAuditId: { type: String, select: false, match: /^[a-f0-9]{24}(?![\s\S])/ },
  authMicrosoftIdentityHash: { type: String, select: false, match: /^[a-f0-9]{64}(?![\s\S])/ },
  authMicrosoftLinkAuditId: { type: String, select: false, match: /^[a-f0-9]{24}(?![\s\S])/ },
  passwordResetHash: { type: String, select: false },
  passwordResetExpiresAt: { type: Date, select: false },
  passwordResetVersion: { type: Number, select: false },
  passwordResetSentAt: { type: Date, select: false },
  isActive:           { type: Boolean, default: true },
  isVerified:         { type: Boolean, default: false },
  verificationStatus: { type: String, enum: ['unverified', 'pending', 'verified', 'rejected'], default: 'unverified' },
  verificationRevision: { type: Number, default: 0, min: 0, validate: Number.isSafeInteger },
  verificationOperation: { type: mongoose.Schema.Types.Mixed, select: false, default: undefined },
  iceNumber:          { type: String, default: '' }, // المعرف الموحد للمقاولة ICE
  tradeRegistry:      { type: String, default: '' }, // رقم السجل التجاري RC
  verificationDoc:    { type: String, default: '' }, // رابط وثيقة الترخيص أو السجل
  verifiedAt:         { type: Date },
  rejectionReason:    { type: String, default: '' },
  createdAt:          { type: Date, default: Date.now }
})

SupplierSchema.index({ 'verificationOperation.nextAttemptAt':1 }, { sparse:true })

module.exports = mongoose.model('Supplier', SupplierSchema)
