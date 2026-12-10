const { spawnSync } = require('node:child_process');
const { parseRoster, sample } = require('../../ops/pilot/inventory-writer-audit.cjs');

jest.mock('node:child_process', () => ({ spawnSync: jest.fn() }));

const database = 'audit_fixture';
const writer = { db: database, user: 'fixtureWriter' };
const observer = { db: 'admin', user: 'fixtureObserver' };
const roster = parseRoster(JSON.stringify({ database, expectedWriteCapable: [writer] }));
const endpoint = '127.0.0.1:52000';
const peer = '127.0.0.1:52001';
const readPrivilege = { resource: { cluster: true }, actions: ['inprog'] };
const writePrivilege = { resource: { db: database, collection: '' }, actions: ['insert'] };

function fixture(rows) {
  return { db: () => ({
    async command(input) {
      if (input.hello) return { isWritablePrimary: true };
      if (input.connectionStatus) {
        return { authInfo: { authenticatedUsers: [observer], authenticatedUserPrivileges: [readPrivilege] } };
      }
      if (input.getCmdLineOpts) {
        return { parsed: { security: { authorization: 'enabled' }, net: { bindIp: '127.0.0.1' } } };
      }
      if (input.usersInfo.forAllDBs) return { users: [writer, observer] };
      const record = input.usersInfo;
      return { users: [{ ...record, inheritedPrivileges: [record.user === writer.user ? writePrivilege : readPrivilege] }] };
    },
    aggregate: () => ({ toArray: async () => rows }),
  }) };
}

const sockets = ({ inode = 77, pid = process.pid } = {}) => ({ status: 0, stdout:
  '0 0 ' + endpoint + ' ' + peer + (pid ? ' users:(("fixture",pid=' + pid + ',fd=9))' : '') +
  ' ino:' + inode + ' sk:52\n' });
const row = (extra = {}) => ({ client: true, endpoint, ...extra });

beforeEach(() => spawnSync.mockReset());
const linux = process.platform === 'linux' ? test : test.skip;

test('the original audit path retains its result and skips the host probe', async () => {
  const result = await sample(fixture([row()]), roster);
  expect(result.status).toBe('INCOMPLETE');
  expect(result.recoveryAuthorized).toBe(false);
  expect(result).not.toHaveProperty('localSocketObservation');
  expect(spawnSync).not.toHaveBeenCalled();
});

linux('the optional match attributes an observer connection without clearing the audit', async () => {
  spawnSync.mockReturnValue(sockets());
  const result = await sample(fixture([row()]), roster, 52001);
  expect(result.status).toBe('INCOMPLETE');
  expect(result.localSocketObservation).toEqual({ status: 'MATCHED',
    observerUnidentifiedConnectionRows: 1, otherProcessUnidentifiedConnectionRows: 0, unattributedConnectionRows: 0 });
  expect(JSON.stringify(result)).not.toMatch(/127\.0\.0\.1|52000|fixtureObserver/);
});

linux('another process with the same application name still blocks when authenticated as a writer', async () => {
  spawnSync.mockReturnValue(sockets({ pid: process.pid + 1 }));
  const result = await sample(fixture([row({ effectiveUsers: [writer], appName: 'jomla-writer-inventory' })]), roster, 52001);
  expect(result.status).toBe('BLOCKED');
  expect(result.observedWriteCapableAccounts).toBe(1);
  expect(result.recoveryAuthorized).toBe(false);
});

linux('a socket without a visible owner remains partial', async () => {
  spawnSync.mockReturnValue(sockets({ pid: null }));
  const result = await sample(fixture([row()]), roster, 52001);
  expect(result.localSocketObservation).toEqual({ status: 'PARTIAL',
    observerUnidentifiedConnectionRows: 0, otherProcessUnidentifiedConnectionRows: 0, unattributedConnectionRows: 1 });
});

linux('an endpoint reused by a different socket with the same process does not match', async () => {
  spawnSync.mockReturnValueOnce(sockets()).mockReturnValueOnce(sockets({ inode: 78 }));
  const result = await sample(fixture([row()]), roster, 52001);
  expect(result.status).toBe('INCOMPLETE');
  expect(result.localSocketObservation).toEqual({ status: 'CHANGED_DURING_SAMPLE' });
});

linux('failed or invalid socket samples leave the database audit intact', async () => {
  for (const output of [{ status: 1 }, { status: 0, stdout: 'unexpected' }]) {
    spawnSync.mockReturnValue(output);
    const result = await sample(fixture([row()]), roster, 52001);
    expect(result.status).toBe('INCOMPLETE');
    expect(result.localSocketObservation).toEqual({ status: 'UNAVAILABLE' });
  }
});
