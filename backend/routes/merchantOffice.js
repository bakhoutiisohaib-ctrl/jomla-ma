'use strict'

const router = require('express').Router()
const { authenticate, requireRole } = require('../middleware/auth')
const { register } = require('../services/merchantRegister')

router.use((req, res, next) => {
  res.set('Cache-Control', 'private, no-store')
  if (req.app.locals.merchantOffice !== true) return res.sendStatus(404)
  next()
}, authenticate, requireRole('supplier'))

function handle(action) {
  return async (req, res, next) => {
    try {
      const ledger = register(req.supplier)
      res.json(await action(ledger, req))
    } catch (error) {
      if (error.code === 'REGISTER_INTEGRITY') {
        return res.status(503).json({ code: error.code, message: 'تعذّر التحقق من سلامة السجل. توقّف التسجيل لحماية بياناتك.' })
      }
      if (![400, 403, 404, 409].includes(error.status)) return next(error)
      res.status(error.status).json({ code: error.code || 'INVALID_SOURCE', message: 'تعذّر تسجيل العملية' })
    }
  }
}

router.get('/', handle(ledger => ledger.read()))
router.post('/', handle((ledger, req) => ledger.save(req.body)))
module.exports = router
