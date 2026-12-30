import { expect, it } from 'vitest';
import { CALLBACK_PATH, cognitoConfig, REMOVE_SCOPE, SIGN_IN_SCOPES } from './cognito';
import { type Aws, CALLBACK, POOL, provision, SCOPES } from './provision';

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
  expect((await provision({ ...o, apply: false })).changes).toBe(4);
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
