'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { isIPv4 } = require('node:net');
const { isDeepStrictEqual } = require('node:util');

const READ_ONLY = new Set([
  'find', 'listCollections', 'listIndexes', 'listDatabases', 'listSearchIndexes', 'listSessions',
  'collStats', 'dbHash', 'dbStats', 'serverStatus', 'connPoolStats', 'getParameter',
  'getCmdLineOpts', 'inprog', 'viewUser', 'viewRole', 'top',
]);
const MAX_USERS = 100;
const MAX_OPERATIONS = 500;
const DEADLINE = 5000;
const OBSERVER = 'jomla-writer-inventory';
const SOCKET_FLAG = '--local-socket-owners';

function fail(code) {
  throw Object.assign(new Error(code), { auditCode: code });
}

function principal(value) {
  if (!value || typeof value.user !== 'string' || !value.user || value.user.length > 128 ||
      typeof value.db !== 'string' || !value.db || value.db.length > 128) fail('UNVERIFIED_IDENTITY');
  return JSON.stringify([value.db, value.user]);
}

function parseRoster(text) {
  const input = JSON.parse(text);
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).length !== 2 || !/^[a-z][a-z0-9_-]{0,62}$/.test(input.database || '') ||
      ['admin', 'config', 'local'].includes(input.database) ||
      !Array.isArray(input.expectedWriteCapable) || !input.expectedWriteCapable.length ||
      input.expectedWriteCapable.length > MAX_USERS) fail('INVALID_ROSTER');
  const expected = input.expectedWriteCapable.map(principal);
  if (new Set(expected).size !== expected.length) fail('DUPLICATE_IDENTITY');
  return { database: input.database, expected: new Set(expected) };
}

function parseUri(value, database) {
  let uri;
  try { uri = new URL(value); } catch { fail('EXPLICIT_LOCAL_URI_REQUIRED'); }
  if (uri.protocol !== 'mongodb:' || uri.hostname !== '127.0.0.1' || !uri.port || Number(uri.port) < 1024 ||
      !uri.username || !uri.password || uri.pathname !== '/' + database || uri.hash ||
      [...uri.searchParams.keys()].join() !== 'authSource' || !uri.searchParams.get('authSource')) {
    fail('EXPLICIT_LOCAL_URI_REQUIRED');
  }
  return uri.href;
}

function actions(privilege) {
  if (!privilege || !privilege.resource || typeof privilege.resource !== 'object' ||
      !Array.isArray(privilege.actions) || privilege.actions.some(action => typeof action !== 'string')) {
    fail('UNVERIFIED_PRIVILEGES');
  }
  return privilege.actions;
}

function mayWrite(privileges, database) {
  if (!Array.isArray(privileges)) fail('UNVERIFIED_PRIVILEGES');
  return privileges.some(privilege => {
    const privilegesForResource = actions(privilege);
    const { resource } = privilege;
    const scoped = typeof resource.db === 'string' && typeof resource.collection === 'string';
    if (scoped && !['', database, 'admin'].includes(resource.db)) return false;
    return privilegesForResource.some(action => !READ_ONLY.has(action));
  });
}

async function command(admin, document, refused) {
  try { return await admin.command(document); }
  catch { fail(refused); }
}

function redactOperations(rows, observer) {
  if (rows.length > MAX_OPERATIONS) fail('OPERATION_LIMIT');
  const result = { identities: new Set(), unidentifiedConnectionRows: 0, unidentifiedActiveRows: 0 };
  for (const row of rows) {
    if (!row.client && row.type !== 'idleSession' && !row.ns) continue;
    if (!Array.isArray(row.effectiveUsers) || row.effectiveUsers.length === 0) {
      if (row.client) result.unidentifiedConnectionRows++;
      if (row.active || row.type === 'idleSession') result.unidentifiedActiveRows++;
      continue;
    }
    for (const user of row.effectiveUsers) {
      const key = principal(user);
      if (key !== observer) result.identities.add(key);
    }
  }
  return result;
}

function localSockets(port) {
  if (process.platform !== 'linux') return null;
  const result = spawnSync('/usr/bin/ss', [
    '-H4ntpe', 'state', 'established', '( dst 127.0.0.1 and dport = :' + port + ' )',
  ], { encoding: 'utf8', timeout: DEADLINE, maxBuffer: 256 * 1024, env: { LC_ALL: 'C' } });
  if (result.status !== 0 || result.error) return null;
  const sockets = new Map();
  for (const line of result.stdout.trim().split('\n').filter(Boolean)) {
    const [, , endpoint, peer] = line.trim().split(/\s+/, 4);
    const [ip, localPort] = (endpoint || '').split(':');
    const identity = line.match(/\bino:([1-9][0-9]*)\s+sk:([0-9a-f]+)\b/);
    if (peer !== '127.0.0.1:' + port || !isIPv4(ip) || !/^[0-9]{1,5}$/.test(localPort) ||
        !identity || sockets.has(endpoint)) return null;
    const pids = new Set([...line.matchAll(/\bpid=([1-9][0-9]*),fd=[0-9]+\)/g)].map(match => Number(match[1])));
    sockets.set(endpoint, { identity: identity[0], pid: pids.size === 1 ? [...pids][0] : null });
    if (sockets.size > MAX_OPERATIONS) return null;
  }
  return sockets;
}

function socketObservation(rows, before, after) {
  if (!before || !after) return { status: 'UNAVAILABLE' };
  if (!isDeepStrictEqual(before, after)) return { status: 'CHANGED_DURING_SAMPLE' };
  const seen = new Set();
  const summary = {
    observerUnidentifiedConnectionRows: 0,
    otherProcessUnidentifiedConnectionRows: 0,
    unattributedConnectionRows: 0,
  };
  let incomplete = false;
  for (const row of rows) {
    if (!row.client) continue;
    const owner = before.get(row.endpoint)?.pid;
    if (!owner || seen.has(row.endpoint)) incomplete = true;
    seen.add(row.endpoint);
    if (Array.isArray(row.effectiveUsers) && row.effectiveUsers.length > 0) continue;
    if (owner === process.pid) summary.observerUnidentifiedConnectionRows++;
    else if (owner) summary.otherProcessUnidentifiedConnectionRows++;
    else summary.unattributedConnectionRows++;
  }
  return { status: incomplete || seen.size !== before.size ? 'PARTIAL' : 'MATCHED', ...summary };
}

async function users(admin, observer, database) {
  const options = { showCredentials: false, showCustomData: false };
  const { users: identities } = await command(admin,
    { usersInfo: { forAllDBs: true }, ...options }, 'USER_LIST_REFUSED');
  if (!Array.isArray(identities) || !identities.length || identities.length > MAX_USERS) fail('USER_LIMIT_OR_UNVERIFIED');
  const result = new Map();
  const end = Date.now() + 20000;
  for (const identity of identities) {
    const key = principal(identity);
    if (result.has(key)) fail('DUPLICATE_IDENTITY');
    if (Date.now() >= end) fail('USER_SCAN_TIMEOUT');
    const { users: entries } = await command(admin, {
      usersInfo: { db: identity.db, user: identity.user }, showPrivileges: true, ...options,
    }, 'INHERITED_PRIVILEGES_REFUSED');
    if (!Array.isArray(entries) || entries.length !== 1 || principal(entries[0]) !== key ||
        !Array.isArray(entries[0].inheritedPrivileges)) fail('IDENTITY_CHANGED_DURING_SAMPLE');
    const privileges = entries[0].inheritedPrivileges;
    result.set(key, {
      write: mayWrite(privileges, database),
      fingerprint: JSON.stringify(privileges.map(p => JSON.stringify([p.resource, [...actions(p)].sort()])).sort()),
    });
  }
  if (!result.has(observer) || result.get(observer).write) fail('READ_ONLY_OBSERVER_REQUIRED');
  return result;
}

async function sample(client, roster, socketPort = null) {
  const admin = client.db('admin');
  const hello = await command(admin, { hello: 1 }, 'TOPOLOGY_QUERY_REFUSED');
  if (hello.msg === 'isdbgrid' || hello.setName || hello.configsvr || hello.isWritablePrimary !== true) {
    fail('STANDALONE_REQUIRED');
  }

  const { authInfo } = await command(admin, { connectionStatus: 1, showPrivileges: true }, 'OBSERVER_IDENTITY_REFUSED');
  if (!authInfo || !Array.isArray(authInfo.authenticatedUsers) || authInfo.authenticatedUsers.length !== 1 ||
      !Array.isArray(authInfo.authenticatedUserPrivileges) ||
      authInfo.authenticatedUserPrivileges.some(p => actions(p).some(action => !READ_ONLY.has(action)))) {
    fail('READ_ONLY_OBSERVER_REQUIRED');
  }
  const observer = principal(authInfo.authenticatedUsers[0]);
  const { parsed } = await command(admin, { getCmdLineOpts: 1 }, 'DATABASE_CONFIGURATION_REFUSED');
  if (parsed?.security?.authorization !== 'enabled' || parsed?.net?.bindIp !== '127.0.0.1' ||
      parsed?.net?.bindIpAll || parsed?.sharding?.clusterRole) fail('UNVERIFIED_DATABASE_BOUNDARY');

  const before = await users(admin, observer, roster.database);
  const socketStart = socketPort === null ? null : localSockets(socketPort);
  let rows;
  try {
    rows = await admin.aggregate([
      { $currentOp: { allUsers: true, idleConnections: true, idleCursors: false, idleSessions: true } },
      { $project: { _id: 0, type: 1, active: 1, effectiveUsers: 1,
        client: { $ne: [{ $ifNull: ['$client', null] }, null] }, ns: { $ne: [{ $ifNull: ['$ns', ''] }, ''] },
        ...(socketStart ? { endpoint: '$client' } : {}) } },
      { $limit: MAX_OPERATIONS + 1 },
    ], { maxTimeMS: DEADLINE }).toArray();
  } catch { fail('OPERATION_SAMPLE_REFUSED'); }
  const socketEnd = socketStart ? localSockets(socketPort) : null;
  const operations = redactOperations(rows, observer);
  const after = await users(admin, observer, roster.database);
  if (before.size !== after.size ||
      [...before].some(([id, value]) => after.get(id)?.fingerprint !== value.fingerprint)) {
    fail('IDENTITY_CHANGED_DURING_SAMPLE');
  }

  const possible = new Set([...after].filter(([, item]) => item.write).map(([id]) => id));
  const count = (set, condition) => [...set].filter(condition).length;
  const summary = {
    accounts: after.size,
    potentiallyWriteCapableAccounts: possible.size,
    unexpectedWriteCapableAccounts: count(possible, id => !roster.expected.has(id)),
    expectedWritersMissingOrWithoutWriteCapability: count(roster.expected, id => !possible.has(id)),
    observedWriteCapableAccounts: count(operations.identities, id => possible.has(id)),
    observedUnknownAccounts: count(operations.identities, id => !after.has(id)),
    unidentifiedConnectionRows: operations.unidentifiedConnectionRows,
    unidentifiedActiveRows: operations.unidentifiedActiveRows,
  };
  const blocked = summary.unexpectedWriteCapableAccounts || summary.expectedWritersMissingOrWithoutWriteCapability ||
    summary.observedWriteCapableAccounts || summary.observedUnknownAccounts;
  const incomplete = summary.unidentifiedConnectionRows || summary.unidentifiedActiveRows;
  return {
    status: blocked ? 'BLOCKED' : incomplete ? 'INCOMPLETE' : 'CLEAR_SAMPLE',
    ...summary,
    ...(socketPort === null ? {} : { localSocketObservation: socketObservation(rows, socketStart, socketEnd) }),
    recoveryAuthorized: false,
  };
}

async function main() {
  const [, , file, option, ...extra] = process.argv;
  if (!file || !path.isAbsolute(file)) fail('ABSOLUTE_ROSTER_PATH_REQUIRED');
  if ((option !== undefined && option !== SOCKET_FLAG) || extra.length) fail('INVALID_AUDIT_OPTION');
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.size > 32768 || (process.platform !== 'win32' && (stat.mode & 0o077))) fail('PRIVATE_ROSTER_REQUIRED');
  const roster = parseRoster(fs.readFileSync(file, 'utf8'));
  const uri = parseUri(process.env.JOMLA_WRITER_AUDIT_URI, roster.database);
  const { MongoClient } = require('../../backend/node_modules/mongoose').mongo;
  const client = new MongoClient(uri, { appName: OBSERVER, directConnection: true,
    maxPoolSize: 1, retryReads: false, retryWrites: false, serverSelectionTimeoutMS: DEADLINE,
    connectTimeoutMS: DEADLINE, socketTimeoutMS: DEADLINE, waitQueueTimeoutMS: DEADLINE });
  try {
    const result = await sample(client, roster, option ? Number(new URL(uri).port) : null);
    console.log(JSON.stringify(result));
    process.exitCode = result.status === 'CLEAR_SAMPLE' ? 0 : result.status === 'BLOCKED' ? 3 : 2;
  } finally { await client.close(); }
}

if (require.main === module) {
  main().catch(error => {
    console.log(JSON.stringify({ status: 'INCOMPLETE', reason: error.auditCode || 'QUERY_OR_INPUT_REFUSED', recoveryAuthorized: false }));
    process.exitCode = 2;
  });
}

module.exports = { parseRoster, parseUri, sample };
