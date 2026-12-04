const express = require('express')
const { listenApi } = require('../utils/apiListener')
const http = require('node:http')

test('pinned pilot binds an actual IPv4 loopback HTTP listener only', async () => {
  const app = express()
  app.get('/health/live', (_q, r) => r.json({ status: 'ok' }))
  let server
  try {
    server = await new Promise((resolve, reject) => {
      const s = listenApi(app, 0, () => resolve(s), { PILOT_PROCESS_ROLE: 'api', PILOT_RELEASE_SPEC: '/synthetic/pin.json' })
      s.once('error', reject)
    })
    expect(server.address()).toMatchObject({ address: '127.0.0.1', family: 'IPv4' })
    const result = await new Promise((resolve, reject) => {
      http.get({ host: '127.0.0.1', port: server.address().port, path: '/health/live' }, res => {
        let body = ''; res.on('data', b => { body += b }); res.on('end', () => resolve({ status: res.statusCode, body }))
      }).on('error', reject)
    })
    expect(result).toEqual({ status: 200, body: '{"status":"ok"}' })
  } finally { if (server) await new Promise(resolve => server.close(resolve)) }
})

test.each([{ PILOT_PROCESS_ROLE: 'worker' }, { PILOT_PROCESS_ROLE: 'legacy' }, { PILOT_RELEASE_SPEC: '/synthetic/pin.json' }])('inconsistent pilot role is rejected before binding: %j', env => {
  const app = { listen: jest.fn() }
  expect(() => listenApi(app, 5000, jest.fn(), env)).toThrow('PILOT_API_ROLE_INVALID')
  expect(app.listen).not.toHaveBeenCalled()
})

test('non-pilot startup is unchanged without actually exposing a network port', () => {
  const listener = {}, app = { listen: jest.fn(() => listener) }, ready = jest.fn()
  expect(listenApi(app, 5000, ready, {})).toBe(listener)
  expect(app.listen).toHaveBeenCalledWith(5000, ready)
})
