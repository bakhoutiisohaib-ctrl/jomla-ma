const router = require('express').Router()
const { authenticate, requirePermission } = require('../middleware/auth')
const { asyncHandler } = require('../middleware/errorHandler')
const { publicJob } = require('../services/jobQueue')
const { allowed, submit, readPreview } = require('../services/googleMediaPilot')
const { noStore } = require('./media')

router.use(noStore, authenticate, requirePermission('manage_products'), (req, res, next) => {
  if (!allowed(req.supplier)) return res.sendStatus(404)
  next()
})

router.get('/', (_req, res) => res.json({ available: true }))

router.post('/', asyncHandler(async (req, res) => {
  const job = await submit(req.supplier, req.body)
  res.status(202).location('/api/jobs/' + job._id).json({ job: publicJob(job) })
}))

router.get('/:id', asyncHandler(async (req, res) => {
  const result = await readPreview(req.supplier, req.params.id)
  if (!result) return res.sendStatus(404)
  const extension = result.mime === 'image/png' ? 'png' : 'mp4'
  res.set({
    'Content-Type': result.mime, 'Content-Length': String(result.bytes.length),
    'Content-Disposition': 'attachment; filename="preview.' + extension + '"',
    'Content-Security-Policy': "default-src 'none'; sandbox"
  }).end(result.bytes)
}))

module.exports = router
