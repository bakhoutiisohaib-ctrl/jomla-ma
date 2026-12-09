'use strict'
const { randomUUID } = require('node:crypto')
const MAX_ADMISSIONS = 64
const WC = { w: 1, j: true, wtimeout: 10000 }
function fail(code, status = 409) { throw Object.assign(Error(code), { code, status }) }

async function admitMembershipInventory(Membership, member, actorId, right, runtimeGeneration) {
  const admission = { id: randomUUID(), actorId, right, runtimeGeneration, admittedAt: new Date().toISOString() }
  const ack = await Membership.collection.updateOne({
    _id: member._id, __v: member.__v, status: 'active',
    $or: [{ inventoryGate: 'open' }, { inventoryGate: { $exists: false } }],
    $expr: { $lt: [{ $size: { $ifNull: ['$inventoryAdmissions', []] } }, MAX_ADMISSIONS] }
  }, { $push: { inventoryAdmissions: admission } }, { writeConcern: WC })
  if (ack.matchedCount !== 1) {
    const current = await Membership.collection.findOne({ _id: member._id })
    if ((current?.inventoryAdmissions?.length || 0) >= MAX_ADMISSIONS) fail('INVENTORY_ACCESS_BUSY')
    if (current?.inventoryGate === 'closed') fail('MEMBERSHIP_CHANGE_PENDING')
    fail('FORBIDDEN', 403)
  }
  let released = false
  return async () => {
    if (released) return
    released = true
    const result = await Membership.collection.updateOne(
      { _id: member._id, 'inventoryAdmissions.id': admission.id },
      { $pull: { inventoryAdmissions: { id: admission.id } } }, { writeConcern: WC }
    )
    if (result.matchedCount !== 1) {
      const current = await Membership.collection.findOne({ _id: member._id })
      if (current?.inventoryAdmissions?.some(x => x.id === admission.id)) fail('ACCESS_ADMISSION_RELEASE_FAILED', 503)
    }
  }
}

async function updateMembershipWhenIdle(Membership, member, changes) {
  const status = changes.status ?? member.status
  const $set = {
    inventoryGate: status === 'active' ? 'open' : 'closed',
    updatedAt: new Date()
  }
  if (changes.status !== undefined) $set.status = changes.status
  if (changes.permissions !== undefined) $set.permissions = [...new Set(changes.permissions)]
  const result = await Membership.collection.updateOne({
    _id: member._id, __v: member.__v, status: member.status,
    $or: [{ inventoryGate: 'open' }, { inventoryGate: { $exists: false } }, { inventoryGate: 'closed', status: 'revoked' }],
    $expr: { $eq: [{ $size: { $ifNull: ['$inventoryAdmissions', []] } }, 0] }
  }, { $set, $inc: { __v: 1 } }, { writeConcern: WC })
  if (result.matchedCount !== 1) {
    const current = await Membership.collection.findOne({ _id: member._id })
    fail((current?.inventoryAdmissions?.length || 0) ? 'STAFF_INVENTORY_BUSY' : 'MEMBERSHIP_REVISION_CONFLICT')
  }
  return Membership.findById(member._id)
}

function idleInventoryAdmissionsFilter() {
  return { $or: [{ inventoryAdmissions: { $exists: false } }, { inventoryAdmissions: { $size: 0 } }] }
}

module.exports = { admitMembershipInventory, updateMembershipWhenIdle, idleInventoryAdmissionsFilter }
