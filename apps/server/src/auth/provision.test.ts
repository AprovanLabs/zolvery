import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, it } from 'vitest';
import { CALLBACK_PATH, cognitoConfig, REMOVE_SCOPE, SIGN_IN_SCOPES } from './cognito';
import { type Aws, CALLBACK, checkNode, POOL, provision, SCOPES } from './provision';

function fakeAws() {
  const db = { pools: [] as any[], clients: [] as any[], styled: new Set<string>() };
  const writes: string[] = [];
  const aws: Aws = async (cmd, i: any) => {
    if (!/^(list|describe)-/.test(cmd)) writes.push(cmd);
    const pool = db.pools.find((p) => p.Id === i?.UserPoolId);
    switch (cmd) {
      case 'list-user-pools':
        return i.NextToken
          ? { UserPools: db.pools }
          : { UserPools: [{ Id: 'us-east-2_Shared', Name: 'internal' }], NextToken: '2' };
      case 'create-user-pool': {
        const p = { ...i, Id: 'us-east-2_AbC1', Name: i.PoolName };
        db.pools.push(p);
        return { UserPool: { ...p } };
      }
      case 'describe-user-pool':
        return { UserPool: { ...pool } };
      case 'describe-user-pool-domain':
        return { DomainDescription: {} };
      case 'create-user-pool-domain':
        pool.Domain = i.Domain;
        return {};
      case 'list-user-pool-clients':
        return { UserPoolClients: db.clients };
      case 'create-user-pool-client': {
        const c = { ...i, ClientId: 'client1234567890' };
        db.clients.push(c);
        return { UserPoolClient: c };
      }
      case 'describe-user-pool-client':
        return { UserPoolClient: db.clients[0] };
      case 'update-user-pool-client':
        db.clients[0] = i;
        return {};
      case 'describe-managed-login-branding-by-client':
        if (!db.styled.has(i.ClientId)) throw new Error('ResourceNotFoundException');
        return {};
      case 'create-managed-login-branding':
        db.styled.add(i.ClientId);
        return {};
    }
    throw new Error(`Unexpected ${cmd}`);
  };
  const run = (apply: boolean, origin = 'https://zolvery.com') =>
    provision({ origins: [origin], region: 'us-east-2', apply, aws, log() {} });
  return { db, writes, run };
}

it('matches what the server expects', () => {
  expect(CALLBACK).toBe(CALLBACK_PATH);
  expect(SCOPES).toEqual([...SIGN_IN_SCOPES, REMOVE_SCOPE]);
});

it('changes nothing on a dry run', async () => {
  const f = fakeAws();
  expect((await f.run(false)).changes).toBe(4);
  expect(f.writes).toEqual([]);
  const offline: Aws = () => Promise.reject(new Error('no credentials'));
  const o = { origins: ['https://zolvery.com'], region: 'us-east-2', aws: offline, log() {} };
  await expect(provision({ ...o, apply: false })).rejects.toThrow(/credentials/);
  await expect(provision({ ...o, apply: true })).rejects.toThrow(/credentials/);
});

it('creates once and adds origins later', async () => {
  const f = fakeAws();
  const { env } = await f.run(true);
  expect(cognitoConfig(env)?.domain).toBe(
    'https://zolvery-players-abc1.auth.us-east-2.amazoncognito.com',
  );
  expect(f.db.pools[0].DeletionProtection).toBe('ACTIVE');
  expect(f.db.clients[0].CallbackURLs).toEqual(['https://zolvery.com/api/auth/callback']);
  expect(f.db.clients[0].LogoutURLs).toEqual(['https://zolvery.com/']);
  expect(f.writes).toHaveLength(4);
  expect((await f.run(true)).changes).toBe(0);
  expect(f.writes).toHaveLength(4);

  await f.run(true, 'http://localhost:3700');
  expect(f.writes.at(-1)).toBe('update-user-pool-client');
  expect(f.db.clients[0].CallbackURLs).toHaveLength(2);
  expect((await f.run(true)).changes).toBe(0);
});

it('resumes after a partial run and leaves foreign pools alone', async () => {
  const f = fakeAws();
  await f.run(true);
  f.db.styled.clear();
  expect((await f.run(true)).changes).toBe(1);
  f.db.pools[0].UserPoolTags = {};
  await expect(f.run(true)).rejects.toThrow(POOL);
  await expect(f.run(false, 'http://example.com')).rejects.toThrow(/--origin/);
});

it('requires Node 24.2 or later', () => {
  for (const v of ['24.2.0', '24.10.1', '25.0.0']) expect(() => checkNode(v)).not.toThrow();
  for (const v of ['24.1.0', '23.11.0', '22.18.0', '']) expect(() => checkNode(v)).toThrow(/24.2/);
});

const script = fileURLToPath(new URL('./provision.ts', import.meta.url));
let bin = '';
afterEach(() => {
  if (bin) rmSync(bin, { recursive: true, force: true });
  bin = '';
});

/** Runs the script as a command, with a stand-in for the AWS CLI or none. */
function command(aws?: string, preload: string[] = []) {
  bin ||= mkdtempSync(join(tmpdir(), 'provision-'));
  rmSync(join(bin, 'aws'), { force: true });
  if (aws) writeFileSync(join(bin, 'aws'), `#!/bin/sh\n${aws}\n`, { mode: 0o755 });
  const r = spawnSync(process.execPath, [...preload, script, '--origin', 'https://zolvery.com'], {
    env: { PATH: bin },
    encoding: 'utf8',
  });
  return { code: r.status, out: r.stdout, err: r.stderr };
}
const v2 = (then: string) =>
  `if [ "$1" = --version ]; then echo 'aws-cli/2.31.0 Python/3.13.7'; exit 0; fi\n${then}`;

it.skipIf(process.platform === 'win32')(
  'exits nonzero when it cannot run',
  () => {
    const ok = command(v2(`echo '{"UserPools":[]}'`));
    expect(ok.code).toBe(0);
    expect(ok.out).toContain('Dry run');

    const denied = command(v2('echo AccessDeniedException >&2; exit 254'));
    expect(denied.code).toBe(1);
    expect(denied.err).toContain('Could not read from AWS: AccessDeniedException');
    expect(denied.out).toBe('');

    const missing = command();
    expect(missing.code).toBe(1);
    expect(missing.err).toContain('not installed');

    const v1 = command("echo 'aws-cli/1.32.0 Python/3.12.3' >&2");
    expect(v1.code).toBe(1);
    expect(v1.err).toContain('needs AWS CLI v2. Found aws-cli/1.32.0');

    const old = `Object.defineProperty(process.versions, 'node', { value: '24.1.0' })`;
    const stale = command(v2('exit 0'), ['--import', `data:text/javascript,${old}`]);
    expect(stale.code).toBe(1);
    expect(stale.err).toContain('needs Node 24.2 or later. This is Node 24.1.0');
  },
  30_000,
);
