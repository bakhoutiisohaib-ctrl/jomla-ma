// Internal identity-binding foundation only. No HTTP route or provider verifier.
// Callers in a future integration MUST consume provider proof and reauthenticate
// the current account; never pass request-body claims directly into this module.
const Supplier = require('../models/Supplier')
const bcrypt = require('bcryptjs')
const FIELDS = Object.freeze({ google: 'authGoogleSubject', phone: 'authPhoneE164' })
const INDEXES = Object.freeze(Object.entries(FIELDS).map(([provider, field]) => Object.freeze({
  name: 'external_identity_' + provider + '_v1',
  key: { [field]: 1 },
  unique: true,
  partialFilterExpression: { [field]: { $type: 'string' } },
  collation: { locale: 'simple' }
})))
const fail = (code, status) => Object.assign(new Error(code), { code, status })
const eligible = { role: { $in: ['buyer', 'supplier'] }, isActive: true }
const exactKeys = (obj, keys) => obj && typeof obj === 'object' && !Array.isArray(obj) &&
  Object.keys(obj).length === keys.length && keys.every(k => Object.prototype.hasOwnProperty.call(obj,k))
function identity(proof) {
  if (!exactKeys(proof, ['provider','subject']) || typeof proof.provider !== 'string' || !Object.prototype.hasOwnProperty.call(FIELDS, proof.provider) ||
      typeof proof.subject !== 'string') throw fail('EXTERNAL_IDENTITY_INVALID',400)
  const {provider,subject} = proof
  if (provider === 'google' ? !/^[\x21-\x7e]{1,255}(?![\s\S])/.test(subject) : !/^\+212[67][0-9]{8}(?![\s\S])/.test(subject))
    throw fail('EXTERNAL_IDENTITY_INVALID',400)
  return {field:FIELDS[provider],subject}
}
function indexMatches(index, spec) {
  const field = Object.keys(spec.key)[0]
  return index.name === spec.name && index.unique === true && !index.sparse &&
    exactKeys(index.key,[field]) && index.key[field]===1 &&
    exactKeys(index.partialFilterExpression,[field]) &&
    exactKeys(index.partialFilterExpression[field],['$type']) &&
    index.partialFilterExpression[field].$type==='string' &&
    (!index.collation || index.collation.locale==='simple')
}
async function requireIndexes() {
  let actual
  try { actual=await Supplier.collection.indexes() }
  catch { throw fail('EXTERNAL_IDENTITY_UNAVAILABLE',503) }
  if (!INDEXES.every(spec => actual.some(index => indexMatches(index,spec))))
    throw fail('EXTERNAL_IDENTITY_UNAVAILABLE',503)
}
function accountId(value) {
  if (typeof value!=='string'||! /^[a-f0-9]{24}$/i.test(value)) throw fail('EXTERNAL_IDENTITY_INVALID',400)
  return value
}
async function findLinkedAccount(proof) {
  const {field,subject}=identity(proof)
  await requireIndexes()
  // Exact provider subject, never email or public contact phone.
  const user=await Supplier.findOne({[field]:subject,...eligible}).collation({locale:'simple'}).select('_id role +tokenVersion +'+field).read('primary').maxTimeMS(5000).lean()
  // A Mongo equality predicate also matches array elements. Never accept a
  // malformed stored identity or token version as a valid linked account.
  if (!user) return null
  if (user[field]!==subject || (user.tokenVersion!==undefined &&
      (!Number.isSafeInteger(user.tokenVersion)||user.tokenVersion<0)))
    throw fail('EXTERNAL_IDENTITY_UNAVAILABLE',503)
  return {id:String(user._id),role:user.role,tokenVersion:user.tokenVersion||0}
}
async function bindToExistingAccount({id,tokenVersion,password,proof,auditId}) {
  accountId(id)
  const {field,subject}=identity(proof)
  if(auditId!==undefined&&(typeof auditId!=='string'||! /^[a-f0-9]{24}(?![\s\S])/.test(auditId)))throw fail('EXTERNAL_IDENTITY_INVALID',400)
  if (!Number.isSafeInteger(tokenVersion)||tokenVersion<0||typeof password!=='string'||!password||Buffer.byteLength(password,'utf8')>72)
    throw fail('EXTERNAL_REAUTH_REQUIRED',403)
  await requireIndexes()
  const version=tokenVersion===0?{$or:[{tokenVersion:0},{tokenVersion:{$exists:false}}]}:{tokenVersion}
  const filter={_id:id,...eligible,...version}
  const account=await Supplier.findOne(filter).select('+password +'+field).read('primary').maxTimeMS(5000).lean()
  if (!account||!await bcrypt.compare(password,account.password)) throw fail('EXTERNAL_REAUTH_REQUIRED',403)
  if (account[field]!==undefined&&account[field]!==subject) throw fail('EXTERNAL_IDENTITY_CONFLICT',409)
  try {
    // Same document CAS fences concurrent logout, password change, role change,
    // disablement and competing links. The database unique index fences two accounts.
    const result=await Supplier.updateOne({...filter,password:account.password, [field]: account[field]===undefined?{$exists:false}:subject},
      {$set:{[field]:subject,...(auditId===undefined?{}:{[proof.provider==='google'?'authGoogleLinkAuditId':'authPhoneLinkAuditId']:auditId})}}, {runValidators:true,collation:{locale:'simple'},writeConcern:{w:1,j:true},maxTimeMS:5000})
    if (!result.matchedCount) throw fail('EXTERNAL_IDENTITY_RETRY',409)
    return {id:String(account._id),provider:proof.provider,linked:true}
  } catch(error) {
    if(error.code===11000) throw fail('EXTERNAL_IDENTITY_CONFLICT',409)
    throw error
  }
}
module.exports={INDEXES,indexMatches,requireIndexes,findLinkedAccount,bindToExistingAccount}
