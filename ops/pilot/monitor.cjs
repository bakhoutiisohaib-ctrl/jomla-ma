'use strict'
const http = require('node:http')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')

const rank = { ok: 0, warning: 1, critical: 2, unknown: 2 }
function check(name, state, code, metrics) {
  return { name, state, code, ...(metrics ? { metrics } : {}) }
}
function validate(port, diskPath, timeoutMs) {
  if (!Number.isInteger(port) || port < 1024 || port > 65535 ||
      typeof diskPath !== 'string' || !path.isAbsolute(diskPath) ||
      !Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 10000) throw Error('MONITOR_CONFIG_INVALID')
}
function probe(port, endpoint, expected, timeoutMs) {
  return new Promise(resolve => {
    let done = false, timer, req
    const finish = result => {
      if (done) return
      done = true; clearTimeout(timer)
      if (req) req.destroy()
      resolve(result)
    }
    const started = performance.now()
    const result = (state, code, status) => finish(check(endpoint, state, code, {
      ...(status ? { httpStatus: status } : {}), elapsedMs: Math.round(performance.now() - started)
    }))
    timer = setTimeout(() => result('critical', 'HTTP_TIMEOUT'), timeoutMs)
    req = http.get({ host: '127.0.0.1', port, path: '/health/' + endpoint, agent: false,
      headers: { Accept: 'application/json' } }, res => {
      if (res.statusCode !== 200) return result('critical', 'HTTP_NOT_READY', res.statusCode)
      let bytes = 0; const chunks = []
      res.on('data', b => {
        bytes += b.length
        if (bytes > 1024) return result('critical', 'BODY_TOO_LARGE', 200)
        chunks.push(b)
      })
      res.on('error', () => result('critical', 'HTTP_UNAVAILABLE'))
      res.on('end', () => {
        try {
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
          if (!/^application\/json(?:;|$)/i.test(res.headers['content-type'] || '') ||
              !body || Object.keys(body).length !== 1 || body.status !== expected) throw Error()
          result('ok', 'HEALTH_OK', 200)
        } catch { result('critical', 'HEALTH_INVALID', 200) }
      })
    })
    req.on('error', () => result('critical', 'HTTP_UNAVAILABLE'))
  })
}
function utilization(total, free) {
  if (!Number.isFinite(total) || !Number.isFinite(free) || total <= 0 || free < 0 || free > total) throw Error()
  return 100 * (total - free) / total
}
async function resources(diskPath, { statfs = fs.statfs, totalmem = os.totalmem, freemem = os.freemem } = {}) {
  const rows = []
  try {
    const s = await statfs(diskPath)
    const used = utilization(s.blocks, s.bavail)
    rows.push(check('disk', used >= 85 ? 'critical' : used >= 70 ? 'warning' : 'ok', used >= 85 ? 'DISK_CRITICAL' : used >= 70 ? 'DISK_WARNING' : 'DISK_OK', { unavailablePercent: Math.round(used * 10) / 10 }))
  } catch { rows.push(check('disk', 'unknown', 'DISK_SAMPLE_FAILED')) }
  try {
    const used = utilization(totalmem(), freemem())
    rows.push(check('memory', used >= 80 ? 'warning' : 'ok', used >= 80 ? 'MEMORY_SAMPLE_HIGH' : 'MEMORY_SAMPLE_OK', { nonFreePercent: Math.round(used * 10) / 10 }))
  } catch { rows.push(check('memory', 'unknown', 'MEMORY_SAMPLE_FAILED')) }
  return rows
}
async function sample({ port, diskPath, timeoutMs = 3000, resourceReaders } = {}) {
  validate(port, diskPath, timeoutMs)
  const checks = await Promise.all([probe(port, 'live', 'ok', timeoutMs), probe(port, 'ready', 'ready', timeoutMs), resources(diskPath, resourceReaders)])
  const rows = [checks[0], checks[1], ...checks[2]]
  const severity = Math.max(...rows.map(row => rank[row.state]))
  return { version: 1, status: ['ok', 'warning', 'critical'][severity], checkedAt: new Date().toISOString(), checks: rows,
    alerts: rows.filter(row => row.state !== 'ok').map(({name,state,code}) => ({name,state,code})),
    scope: 'local-single-sample', deliveryConfigured: false }
}
async function main(args) {
  if (args.length === 1 && args[0] === '--help') {
    console.log('Usage: node monitor.cjs PORT ABSOLUTE_DISK_PATH [TIMEOUT_MS]'); return
  }
  try {
    if (![2,3].includes(args.length) || !/^\d+$/.test(args[0]) || (args[2] && !/^\d+$/.test(args[2]))) throw Error()
    const result = await sample({port:Number(args[0]), diskPath:args[1], timeoutMs:args[2] === undefined ? 3000 : Number(args[2])})
    console.log(JSON.stringify(result))
    process.exitCode = rank[result.status]
  } catch {
    console.log(JSON.stringify({version:1,status:'critical',code:'MONITOR_CONFIG_OR_SAMPLE_FAILED',deliveryConfigured:false}))
    process.exitCode = 2
  }
}
if (require.main === module) main(process.argv.slice(2))
module.exports = { sample, resources }
