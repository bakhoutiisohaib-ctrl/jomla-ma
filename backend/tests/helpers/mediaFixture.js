// Synthetic fixture only: callers must already be connected to MongoMemoryServer
// and must set UPLOADS_DIR to a disposable directory (pilotIsolation does this).
const Organization = require('../../models/Organization')
const { saveImage } = require('../../middleware/upload')
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')

async function mediaFixture(owner, { buffer = png, mimetype = 'image/png' } = {}) {
  const organization = await Organization.findOne({ ownerSupplierId: owner._id }).lean()
  return saveImage({ buffer, mimetype }, {
    id: String(owner._id), ownerId: String(owner._id), role: owner.role,
    organizationId: organization ? String(organization._id) : null, permissions: ['all']
  })
}

// Two distinct synthetic views of a test item. Never reuse the cover's bytes.
async function extraPhotos(owner, count = 2) {
  const refs = []
  for (let i = 0; i < count; i++) {
    const buffer = await require('sharp')({ create: { width: 16, height: 12, channels: 3,
      background: { r: 28 + i * 11, g: 148, b: 60 + i } } }).png().toBuffer()
    refs.push(await mediaFixture(owner, { buffer }))
  }
  return refs
}

module.exports = { mediaFixture, extraPhotos, png }
