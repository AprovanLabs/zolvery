import { generateKeyPairSync } from 'node:crypto';
import { expect, it } from 'vitest';
import { cognitoConfig, PROVIDER_IDS, signInProviders } from './cognito';
import {
  APPLE,
  type Aws,
  appleClient,
  CLIENT,
  clientSpec,
  credential,
  GOOGLE,
  googleClient,
  linkingStack,
  type Options,
  poolSpec,
  providerRedirect,
  provision,
  SETTLE_MS,
  SOCIAL_CLIENT,
} from './provision';

const ID = 'us-east-2_AbC1';
const ARN = `arn:aws:cognito-idp:us-east-2:123456789012:userpool/${ID}`;
const TRIGGER = 'arn:aws:lambda:us-east-2:123456789012:function:t';
const SITE = 'https://zolvery.com';
const redirect = providerRedirect('zolvery-players-abc1.auth.us-east-2.amazoncognito.com');
const file = JSON.stringify({
  web: { client_id: 'g-id', client_secret: 'GOCSPX-secret', redirect_uris: [redirect] },
});
const google = googleClient(file);
const der = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  .privateKey.export({ format: 'der', type: 'pkcs8' })
  .toString('base64');
const ids = { id: 'com.example.signin', team: 'TEAM123456', keyId: 'KEY1234567' };
const apple = appleClient(der, ids);
const SES = { EmailSendingAccount: 'DEVELOPER', From: 'Zolvery <no-reply@zolvery.com>' };
const style = {
  Settings: { categories: { form: {} } },
  Assets: [{ Category: 'FORM_LOGO', ColorMode: 'LIGHT', Extension: 'SVG', Bytes: 'AAAA' }],
  UseCognitoProvidedValues: false,
};

function fake() {
  const { PoolName, ...spec } = poolSpec();
  const db = {
    pool: {
      ...spec,
      Id: ID,
      Name: PoolName,
      Arn: ARN,
      Domain: 'zolvery-players-abc1',
      LambdaConfig: {},
      EmailConfiguration: SES,
      LastModifiedDate: '2026-01-01T00:00:00Z',
    } as any,
    clients: [
      {
        ...clientSpec(ID, [`${SITE}/api/auth/callback`], [`${SITE}/`]),
        ClientId: 'client1234567890',
      },
    ] as any[],
    styles: { client1234567890: { ...style, ManagedLoginBrandingId: 'b1' } } as Record<string, any>,
    providers: {} as Record<string, any>,
    stack: undefined as any,
    template: '',
    fail: '',
  };
  const writes: string[] = [];
  const out: string[] = [];
  const slept: number[] = [];
  const aws: Aws = async (cmd, i: any) => {
    if (!/^(list|describe|get)-/.test(cmd)) writes.push(cmd);
    if (cmd === db.fail) throw new Error(`Bad input ${JSON.stringify(i)}`);
    const missing = () => {
      throw new Error('ResourceNotFoundException');
    };
    const client = db.clients.findIndex((c) => c.ClientId === i?.ClientId);
    switch (cmd) {
      case 'list-user-pools':
        return { UserPools: db.pool ? [db.pool] : [] };
      case 'describe-user-pool':
        return { UserPool: structuredClone(db.pool) };
      case 'update-user-pool': {
        const { UserPoolId, ...rest } = i;
        db.pool = {
          Id: UserPoolId,
          Name: PoolName,
          Arn: ARN,
          Domain: db.pool.Domain,
          UsernameAttributes: ['email'],
          UsernameConfiguration: spec.UsernameConfiguration,
          ...rest,
        };
        return {};
      }
      case 'list-user-pool-clients':
        return { UserPoolClients: db.clients };
      case 'describe-user-pool-client':
        return { UserPoolClient: structuredClone(db.clients[client]) };
      case 'create-user-pool-client': {
        const c = { ...i, ClientId: 'social1234567890' };
        db.clients.push(c);
        return { UserPoolClient: c };
      }
      case 'update-user-pool-client':
        db.clients[client] = i;
        return {};
      case 'describe-managed-login-branding-by-client':
        return { ManagedLoginBranding: db.styles[i.ClientId] ?? missing() };
      case 'create-managed-login-branding':
        db.styles[i.ClientId] = i;
        return {};
      case 'describe-identity-provider':
        return { IdentityProvider: db.providers[i.ProviderName] ?? missing() };
      case 'create-identity-provider':
      case 'update-identity-provider': {
        const { private_key, ...details } = i.ProviderDetails;
        db.providers[i.ProviderName] = {
          ...i,
          ProviderType: i.ProviderName,
          ProviderDetails: { ...details, oidc_issuer: 'x' },
        };
        return {};
      }
      case 'describe-stacks':
        if (!db.stack) throw new Error('Stack does not exist');
        return { Stacks: [db.stack] };
      case 'create-stack':
      case 'update-stack':
        db.template = i.TemplateBody;
        db.stack = {
          StackStatus: cmd === 'create-stack' ? 'CREATE_COMPLETE' : 'UPDATE_COMPLETE',
          Outputs: [{ OutputKey: 'Trigger', OutputValue: TRIGGER }],
        };
        return { StackId: 's1' };
      case 'get-template':
        return { TemplateBody: JSON.parse(db.template) };
    }
    throw new Error(`Unexpected ${cmd}`);
  };
  const run = (o: Partial<Options> = {}) =>
    provision({
      origins: [SITE],
      region: 'us-east-2',
      apply: true,
      aws,
      log: (l) => out.push(l),
      sleep: async (ms) => void slept.push(ms),
      ...o,
    });
  return { db, writes, out, slept, run };
}

it('reads credentials without quoting them', async () => {
  expect({ apple: APPLE, google: GOOGLE }).toEqual(PROVIDER_IDS);
  expect(() => googleClient('{"web": GOCSPX-secret')).toThrow('not valid JSON');
  expect(() => googleClient('{"installed":{}}')).toThrow(/Web application/);
  expect(apple.key).toMatch(/^-----BEGIN PRIVATE KEY-----\n/);
  expect(
    appleClient(apple.key, { ...ids, keyId: undefined, from: '/k/AuthKey_KEY1234567.p8' }),
  ).toEqual(apple);
  expect(() => appleClient(der, { ...ids, keyId: undefined })).toThrow(/--apple-key-id/);
  expect(() => appleClient('nope', ids)).toThrow(/\.p8/);

  const aws: Aws = async (cmd, i: any, service) => {
    expect([service, cmd, i.WithDecryption]).toEqual(['ssm', 'get-parameter', true]);
    if (i.Name !== '/secrets/google') throw new Error('ParameterNotFound');
    return { Parameter: { Value: file } };
  };
  expect(await credential(aws, '--google', '/secrets/google')).toBe(file);
  await expect(credential(aws, '--google', '/secrets/none')).rejects.toThrow(/not found/);
  await expect(credential(aws, '--google', 'GOCSPX-secret')).rejects.toThrow(
    'Could not read the --google file (ENOENT)',
  );
});

it('installs linking, then providers on a second client', async () => {
  const f = fake();
  expect((await f.run({ apple, google, apply: false })).changes).toBe(6);
  expect(f.writes).toEqual([]);

  const { env } = await f.run({ apple, google });
  expect(f.writes).toEqual([
    'create-stack',
    'update-user-pool',
    'create-identity-provider',
    'create-identity-provider',
    'create-user-pool-client',
    'create-managed-login-branding',
  ]);
  expect(f.slept).toEqual([SETTLE_MS]);
  expect(f.db.pool).toMatchObject({
    LambdaConfig: { PreSignUp: TRIGGER },
    EmailConfiguration: SES,
  });
  expect(f.db.providers[APPLE].ProviderDetails).toMatchObject({
    client_id: ids.id,
    team_id: ids.team,
    key_id: ids.keyId,
    authorize_scopes: 'email',
  });
  expect(f.db.clients.map((c) => [c.ClientName, c.SupportedIdentityProviders])).toEqual([
    [CLIENT, ['COGNITO']],
    [SOCIAL_CLIENT, ['COGNITO', GOOGLE, APPLE]],
  ]);
  expect(f.db.styles.social1234567890).toEqual({
    UserPoolId: ID,
    ClientId: 'social1234567890',
    Settings: style.Settings,
    Assets: style.Assets,
  });
  expect(cognitoConfig(env)?.socialId).toBe('social1234567890');
  expect(signInProviders(env.SIGN_IN_PROVIDERS)).toEqual(['apple', 'google']);
  expect(f.out.join()).not.toContain('GOCSPX');

  expect((await f.run({ apple, google })).changes).toBe(0);
  expect((await f.run()).changes).toBe(0);
  await f.run({ google: { ...google, secret: 'new-secret' } });
  expect(f.writes.at(-1)).toBe('update-identity-provider');
  await f.run({ origins: ['https://other.example'] });
  expect(f.db.clients[1].CallbackURLs).toHaveLength(2);
  expect(f.db.clients[1].SupportedIdentityProviders).toContain(GOOGLE);
});

it('asks for the redirect URI of a custom domain', async () => {
  const f = fake();
  await f.run({ apple, google });
  f.db.pool.CustomDomain = 'auth.zolvery.com';
  const moved = providerRedirect('auth.zolvery.com');
  await expect(f.run({ google })).rejects.toThrow(moved);
  const { env } = await f.run({ google: { ...google, redirects: [redirect, moved] } });
  expect(env.COGNITO_DOMAIN).toBe('https://auth.zolvery.com');
});

it('keeps Apple beside Google', async () => {
  const f = fake();
  await expect(f.run({ google })).rejects.toThrow(/needs Apple/);
  await expect(f.run({ apple, google: { ...google, redirects: [] } })).rejects.toThrow(redirect);
  expect(f.writes).toEqual([]);
  await f.run({ apple });
  await f.run({ google });
  await expect(f.run({ apple: false })).rejects.toThrow(/needs Apple/);
  const { env } = await f.run({ apple: false, google: false });
  expect(env.SIGN_IN_PROVIDERS).toBeUndefined();
  expect(f.db.clients[1].SupportedIdentityProviders).toEqual(['COGNITO']);
  expect(f.db.pool.LambdaConfig.PreSignUp).toBe(TRIGGER);
});

it('refuses unsafe starts and hides secrets in failures', async () => {
  const f = fake();
  f.db.fail = 'create-identity-provider';
  const appleError = await f.run({ apple }).catch((e) => e.message);
  expect(appleError).toContain('<hidden>');
  expect(appleError).not.toContain(der.slice(0, 40));
  f.db.fail = '';
  await f.run({ apple });
  f.db.fail = 'create-identity-provider';
  const googleError = await f.run({ google }).catch((e) => e.message);
  expect(googleError).toContain('<hidden>');
  expect(googleError).not.toContain('GOCSPX');
  f.db.pool.LambdaConfig = { PreSignUp: 'other' };
  await expect(f.run({ apple })).rejects.toThrow(/another pre sign-up trigger/);
  f.db.pool = undefined;
  await expect(f.run({ apple })).rejects.toThrow(/No pool/);
});

it('scopes the trigger to this pool', () => {
  const r = linkingStack(ARN).Resources;
  expect(r.Role.Properties.Policies[0].PolicyDocument.Statement[0]).toMatchObject({
    Resource: ARN,
  });
  expect(r.Invoke.Properties).toMatchObject({ SourceArn: ARN, SourceAccount: '123456789012' });
});

it('alarms on trigger failures and remembers who to tell', async () => {
  const f = fake();
  const made = () => JSON.parse(f.db.template).Resources;
  await expect(f.run({ alarm: 'ops@example.com' })).rejects.toThrow(/needs a provider/);
  for (const alarm of ['nobody', 'arn:aws:sns:us-west-2:123456789012:ops'])
    await expect(f.run({ apple, alarm })).rejects.toThrow(/--alarm-to/);
  expect(f.writes).toEqual([]);

  await f.run({ apple });
  expect(made().Failures.Properties.FilterPattern).toContain('"Linking failed"');
  expect(made().Alarm.Properties.AlarmActions).toBeUndefined();
  expect(f.out.join()).toContain('tells nobody');

  await f.run({ alarm: 'ops@example.com' });
  expect(made().Alerts.Properties.Subscription).toEqual([
    { Protocol: 'email', Endpoint: 'ops@example.com' },
  ]);
  expect(made().Alarm.Properties.AlarmActions).toEqual([{ Ref: 'Alerts' }]);
  expect((await f.run({ apple })).changes).toBe(0);

  const topic = 'arn:aws:sns:us-east-2:123456789012:ops';
  await f.run({ google, alarm: topic });
  expect(made().Alerts).toBeUndefined();
  expect(made().Alarm.Properties.AlarmActions).toEqual([topic]);
  expect((await f.run({ apple })).changes).toBe(0);
});

it('detaches the trigger after both providers are off', async () => {
  const f = fake();
  f.db.pool.LambdaConfig = { PreAuthentication: 'other' };
  await f.run({ apple, google });
  f.writes.length = 0;
  await expect(f.run({ detach: true })).rejects.toThrow(/--no-google --no-apple/);
  await expect(f.run({ google: false, detach: true })).rejects.toThrow(/--no-google/);
  expect(f.writes).toEqual([]);

  const off = { apple: false, google: false, detach: true } as const;
  expect((await f.run({ ...off, apply: false })).changes).toBe(2);
  expect(f.writes).toEqual([]);
  await f.run(off);
  expect(f.writes).toEqual(['update-user-pool-client', 'update-user-pool']);
  expect(f.db.pool).toMatchObject({ EmailConfiguration: SES });
  expect(f.db.pool.LambdaConfig).toEqual({ PreAuthentication: 'other' });
  expect((await f.run(off)).changes).toBe(0);

  await f.run({ apple });
  expect(f.db.pool.LambdaConfig.PreSignUp).toBe(TRIGGER);
  f.db.pool.LambdaConfig = { PreSignUp: 'other' };
  await expect(f.run(off)).rejects.toThrow(/another pre sign-up trigger/);
});
