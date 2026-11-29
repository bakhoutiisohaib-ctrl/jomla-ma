'use strict'
// The pinned pilot launcher sets PILOT_PROCESS_ROLE after validating the
// release. Caddy reaches the API over IPv4 loopback; never bind the pilot
// API to an external interface, even if systemd IP filtering is unavailable.
function listenApi(app, port, ready, env = process.env) {
  if (env.PILOT_PROCESS_ROLE === 'api') return app.listen(port, '127.0.0.1', ready)
  if (env.PILOT_RELEASE_SPEC || env.PILOT_PROCESS_ROLE) throw new Error('PILOT_API_ROLE_INVALID')
  // Preserve the existing non-pilot development/deployment contract.
  return app.listen(port, ready)
}
module.exports = { listenApi }
