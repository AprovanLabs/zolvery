import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, it } from 'vitest';
import { CALLBACK_PATH, cognitoConfig, REMOVE_SCOPE, SIGN_IN_SCOPES } from './cognito';
import {
  type Aws,
  CALLBACK,
  checkNode,
  type GoogleClient,
  googleClient,
  linkingStack,
  POOL,
  provision,
  SCOPES,
  SETTLE_MS,
  STACK,
} from './provision';

const ARN = 'arn:aws:cognito-idp:us-east-2:123456789012:userpool/us-east-2_AbC1';
const TRIGGER = 'arn:aws:lambda:us-east-2:123456789012:function:linking';
const REDIRECT = 'https://zolvery-players-abc1.auth.us-east-2.amazoncognito.com/oauth2/idpresponse';
const SECRET = 'test-secret-one';
const file = (over: object = {}) =>
  JSON.stringify({
    web: { client_id: 'id.example', client_secret: SECRET, redirect_uris: [REDIRECT], ...over },
  });
const g = googleClient(file());

function fakeAws() {
  const db = {
    pools: [] as any[],
    clients: [] as any[],
    styled: new Set<string>(),
    idp: undefined as any,
    stack: undefined as any,
    template: '',
    /** How the next stack operation ends. */
    outcome: '',
    /** A command that fails, quoting its input. */
    fail: '',
    sent: {} as Record<string, any>,
  };
  const writes: string[] = [];
  const logs: string[] = [];
  const slept: number[] = [];
  const aws: Aws = async (cmd, i: any, service = 'cognito-idp') => {
    expect(service).toBe(/stack|template/.test(cmd) ? 'cloudformation' : 'cognito-idp');
    if (!/^(list|describe|get)-/.test(cmd)) {
      writes.push(cmd);
      db.sent[cmd] = i;
    }
    if (cmd === db.fail) throw new Error(`Refused ${JSON.stringify(i)}`);
    const pool = db.pools.find((p) => p.Id === i?.UserPoolId);
    switch (cmd) {
      case 'update-user-pool': {
        const { UserPoolId, ...rest } = i;
        Object.assign(pool, rest, { LastModifiedDate: new Date().toISOString() });
        return {};
      }
      case 'describe-identity-provider':
        if (!db.idp) throw new Error('ResourceNotFoundException');
        return { IdentityProvider: db.idp };
      case 'create-identity-provider':
      case 'update-identity-provider':
        db.idp = {
          ProviderType: 'Google',
          ...i,
          ProviderDetails: { ...i.ProviderDetails, oidc_issuer: 'https://accounts.google.com' },
        };
        return { IdentityProvider: db.idp };
      case 'describe-stacks':
        if (!db.stack) throw new Error(`ValidationError: Stack with id ${STACK} does not exist`);
        if (db.stack.next) {
          const { next, ...busy } = db.stack;
          db.stack = next;
          return { Stacks: [busy] };
        }
        return { Stacks: [db.stack] };
      case 'describe-stack-events':
        return {
          StackEvents: [
            {
              LogicalResourceId: 'Role',
              ResourceStatus: 'CREATE_FAILED',
              ResourceStatusReason: 'denied',
            },
          ],
        };
      case 'get-template':
        return { TemplateBody: db.template };
      case 'create-stack':
      case 'update-stack': {
        const verb = cmd.split('-')[0].toUpperCase();
        const StackStatus = db.outcome || `${verb}_COMPLETE`;
        db.outcome = '';
        if (StackStatus === `${verb}_COMPLETE`) db.template = i.TemplateBody;
        const Outputs = [{ OutputKey: 'Trigger', OutputValue: TRIGGER }];
        db.stack = {
          StackId: 'stack-1',
          StackStatus: `${verb}_IN_PROGRESS`,
          next: { StackId: 'stack-1', StackStatus, Outputs },
        };
        return { StackId: 'stack-1' };
      }
      case 'delete-stack':
        db.stack = undefined;
        return {};
      case 'list-user-pools':
        return i.NextToken
          ? { UserPools: db.pools }
          : { UserPools: [{ Id: 'us-east-2_Shared', Name: 'internal' }], NextToken: '2' };
      case 'create-user-pool': {
        const { PoolName, ...rest } = i;
        const p = { ...rest, Id: 'us-east-2_AbC1', Name: PoolName, Arn: ARN, LambdaConfig: {} };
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
  const run = (apply: boolean, origin = 'https://zolvery.com', google?: GoogleClient | false) =>
    provision({
      origins: [origin],
      region: 'us-east-2',
      apply,
      aws,
      google,
      log: (line) => logs.push(line),
      sleep: async (ms) => {
        slept.push(ms);
        if (ms === SETTLE_MS) writes.push('wait');
      },
    });
  const withGoogle = (apply = true, google: GoogleClient | false = g) =>
    run(apply, undefined, google);
  return { db, writes, logs, slept, run, withGoogle };
}

async function existing() {
  const f = fakeAws();
  await f.run(true);
  f.writes.length = 0;
  return f;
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

it('reads a Google client file without quoting it', () => {
  expect(g).toEqual({ id: 'id.example', secret: SECRET, redirects: [REDIRECT] });
  expect(() => googleClient(`{"web":{"client_secret":${SECRET}`)).toThrow(
    /^The --google file is not valid JSON$/,
  );
  expect(() => googleClient('{"installed":{}}')).toThrow(/Web application/);
  expect(() => googleClient(file({ client_id: '' }))).toThrow(/client_id/);
  expect(() => googleClient(file({ client_secret: undefined }))).toThrow(/client_secret/);
});

it('refuses Google without a pool or the right redirect URI', async () => {
  const none = fakeAws();
  await expect(none.withGoogle()).rejects.toThrow(/without --google/);
  expect(none.writes).toEqual([]);

  const f = await existing();
  expect(f.logs.join('\n')).toContain(REDIRECT);
  const wrong = googleClient(file({ redirect_uris: undefined }));
  for (const apply of [false, true])
    await expect(f.withGoogle(apply, wrong)).rejects.toThrow(REDIRECT);
  expect(f.writes).toEqual([]);
});

it('installs linking before Google, once', async () => {
  const f = await existing();
  expect((await f.withGoogle(false)).changes).toBe(4);
  expect(f.writes).toEqual([]);

  await f.withGoogle();
  expect(f.writes).toEqual([
    'create-stack',
    'update-user-pool',
    'create-identity-provider',
    'wait',
    'update-user-pool-client',
  ]);
  expect(f.db.pools[0].LambdaConfig).toEqual({ PreSignUp: TRIGGER });
  expect(f.db.sent['create-identity-provider']).toEqual({
    UserPoolId: 'us-east-2_AbC1',
    ProviderName: 'Google',
    ProviderType: 'Google',
    ProviderDetails: {
      client_id: 'id.example',
      client_secret: SECRET,
      authorize_scopes: 'openid email',
    },
    AttributeMapping: { email: 'email', email_verified: 'email_verified', username: 'sub' },
  });
  expect(f.db.clients[0].SupportedIdentityProviders).toEqual(['COGNITO', 'Google']);
  expect(f.db.template).not.toContain(SECRET);

  f.db.idp.ProviderDetails.authorize_scopes = 'email openid';
  expect((await f.withGoogle()).changes).toBe(0);
  expect((await f.run(true)).changes).toBe(0);
  expect(f.writes).toHaveLength(5);

  // A later run without the flag keeps Google on.
  await f.run(true, 'http://localhost:3700');
  expect(f.db.clients[0].SupportedIdentityProviders).toEqual(['COGNITO', 'Google']);

  await f.withGoogle(true, { ...g, secret: 'test-secret-two' });
  expect(f.writes.at(-1)).toBe('update-identity-provider');
  expect(f.db.sent['update-identity-provider'].ProviderType).toBeUndefined();
  expect(f.db.idp.ProviderDetails.client_secret).toBe('test-secret-two');
  expect(f.logs.join('\n')).not.toMatch(/test-secret/);

  f.db.template = '{}';
  await f.withGoogle(true, { ...g, secret: 'test-secret-two' });
  expect(f.writes.at(-1)).toBe('update-stack');

  await f.withGoogle(true, false);
  expect(f.db.clients[0].SupportedIdentityProviders).toEqual(['COGNITO']);
  expect(f.db.pools[0].LambdaConfig.PreSignUp).toBe(TRIGGER);
  await f.run(true, 'https://other.example.com');
  expect(f.db.clients[0].SupportedIdentityProviders).toEqual(['COGNITO']);
});

it('scopes the trigger to this pool', async () => {
  const f = await existing();
  await f.withGoogle();
  expect(f.db.sent['create-stack'].Capabilities).toEqual(['CAPABILITY_IAM']);
  const { Resources: r } = JSON.parse(f.db.template);
  const [cognito] = r.Role.Properties.Policies[0].PolicyDocument.Statement;
  expect(cognito).toEqual({
    Effect: 'Allow',
    Action: ['cognito-idp:ListUsers', 'cognito-idp:AdminLinkProviderForUser'],
    Resource: ARN,
  });
  expect(r.Invoke.Properties).toMatchObject({
    Principal: 'cognito-idp.amazonaws.com',
    SourceArn: ARN,
    SourceAccount: '123456789012',
  });
  expect(r.Logs.Properties.RetentionInDays).toBeLessThanOrEqual(14);
  expect(r.Trigger.Properties.Code.ZipFile).toContain('exports.handler');
});

it('keeps every pool setting when attaching the trigger', async () => {
  const f = await existing();
  const kept = {
    LambdaConfig: { CustomMessage: 'arn:other' },
    EmailConfiguration: { EmailSendingAccount: 'DEVELOPER', SourceArn: 'arn:ses' },
    IssuerConfiguration: { Type: 'UPDATED' },
    SomethingNew: { On: true },
  };
  Object.assign(f.db.pools[0], kept, {
    SchemaAttributes: [],
    EstimatedNumberOfUsers: 2,
    CreationDate: '2026-01-01T00:00:00Z',
    LastModifiedDate: '2026-01-01T00:00:00Z',
    AcrConfiguration: {
      Level1: { AcrValue: 'urn:cognito:loa:1' },
      Level2: { AcrValue: 'urn:custom' },
    },
  });
  const before = structuredClone(f.db.pools[0]);
  await f.withGoogle();
  const sent = f.db.sent['update-user-pool'];
  const fixed = ['Id', 'Name', 'Arn', 'Domain', 'SchemaAttributes', 'EstimatedNumberOfUsers'];
  fixed.push('CreationDate', 'LastModifiedDate', 'UsernameAttributes', 'UsernameConfiguration');
  for (const k of fixed) delete before[k];
  expect(sent).toEqual({
    ...before,
    UserPoolId: 'us-east-2_AbC1',
    AcrConfiguration: { Level2: { AcrValue: 'urn:custom' } },
    LambdaConfig: { CustomMessage: 'arn:other', PreSignUp: TRIGGER },
  });
});

it('recovers from failed Google setup and hides the secret', async () => {
  const f = await existing();
  f.db.outcome = 'ROLLBACK_COMPLETE';
  await expect(f.withGoogle()).rejects.toThrow(/ROLLBACK_COMPLETE. Role: denied/);
  expect(f.writes).toEqual(['create-stack']);

  f.db.fail = 'create-identity-provider';
  const e = await f.withGoogle().catch((e) => e as Error);
  expect(f.writes).toContain('delete-stack');
  expect((e as Error).message).toContain('<hidden>');
  expect((e as Error).message).not.toContain(SECRET);
  expect(f.db.clients[0].SupportedIdentityProviders).toEqual(['COGNITO']);

  // The trigger was attached moments ago, so the rerun still waits.
  f.db.fail = '';
  f.slept.length = 0;
  await f.withGoogle();
  expect(f.slept[0]).toBeGreaterThan(SETTLE_MS - 10_000);
  expect(f.db.clients[0].SupportedIdentityProviders).toContain('Google');

  f.db.pools[0].LambdaConfig = { PreSignUp: 'arn:someone-else' };
  await expect(f.withGoogle()).rejects.toThrow(/another pre sign-up trigger/);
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
function command(aws?: string, preload: string[] = [], more: string[] = []) {
  bin ||= mkdtempSync(join(tmpdir(), 'provision-'));
  rmSync(join(bin, 'aws'), { force: true });
  if (aws) writeFileSync(join(bin, 'aws'), `#!/bin/sh\n${aws}\n`, { mode: 0o755 });
  const r = spawnSync(
    process.execPath,
    [...preload, script, '--origin', 'https://zolvery.com', ...more],
    {
      env: { PATH: bin, TMPDIR: bin },
      encoding: 'utf8',
    },
  );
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

it.skipIf(process.platform === 'win32')(
  'passes input to the AWS CLI in a private file',
  async () => {
    bin = mkdtempSync(join(tmpdir(), 'provision-'));
    const seen = join(bin, 'seen.json');
    writeFileSync(
      join(bin, 'aws'),
      `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
if (args[0] === '--version') { console.log('aws-cli/2.31.0'); process.exit(0); }
const path = args[args.indexOf('--cli-input-json') + 1].replace('file://', '');
const input = JSON.parse(fs.readFileSync(path, 'utf8'));
fs.appendFileSync(${JSON.stringify(seen)}, JSON.stringify({ args, path, mode: fs.statSync(path).mode & 0o777, input }) + '\\n');
const pool = { Id: 'us-east-2_AbC1', Arn: ${JSON.stringify(ARN)}, Domain: 'zolvery-players-abc1',
  UserPoolTags: { app: 'zolvery', purpose: 'players' }, DeletionProtection: 'ACTIVE',
  UsernameAttributes: ['email'], LambdaConfig: { PreSignUp: ${JSON.stringify(TRIGGER)} } };
const out = {
  'list-user-pools': { UserPools: [{ Id: pool.Id, Name: ${JSON.stringify(POOL)} }] },
  'describe-user-pool': { UserPool: pool },
  'list-user-pool-clients': { UserPoolClients: [] },
  'describe-stacks': { Stacks: [{ StackStatus: 'CREATE_COMPLETE', Outputs: [{ OutputKey: 'Trigger', OutputValue: ${JSON.stringify(TRIGGER)} }] }] },
  'get-template': { TemplateBody: ${JSON.stringify(JSON.stringify(linkingStack(ARN)))} },
  'create-user-pool-client': { UserPoolClient: { ClientId: 'client1234567890' } },
};
if (args[1] === 'describe-identity-provider') { console.error('ResourceNotFoundException'); process.exit(254); }
if (args[1] === 'create-identity-provider') { console.error('boom ' + JSON.stringify(input)); process.exit(254); }
console.log(JSON.stringify(out[args[1]] ?? {}));
`,
      { mode: 0o755 },
    );
    const client = join(bin, 'client.json');
    writeFileSync(client, file());
    const r = spawnSync(
      process.execPath,
      [script, '--origin', 'https://zolvery.com', '--google', client, '--yes'],
      { env: { PATH: bin, TMPDIR: bin }, encoding: 'utf8' },
    );
    expect(r.stderr).toContain('boom');
    expect(r.stdout + r.stderr).not.toContain(SECRET);
    const calls = readFileSync(seen, 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
    expect(
      calls.find((c) => c.args[1] === 'create-identity-provider').input.ProviderDetails,
    ).toMatchObject({ client_secret: SECRET });
    expect(calls.find((c) => c.args[1] === 'describe-stacks').args[0]).toBe('cloudformation');
    for (const c of calls) {
      expect(c.args.join(' ')).not.toContain(SECRET);
      expect(c.mode).toBe(0o600);
      expect(existsSync(c.path)).toBe(false);
    }

    const missing = command(v2('exit 0'), [], ['--google', SECRET]);
    expect(missing.code).toBe(1);
    expect(missing.err).toContain('Could not read the --google file');
    expect(missing.err).not.toContain(SECRET);
    const both = command(v2('exit 0'), [], ['--google', client, '--no-google']);
    expect(both.err).toContain('not both');
  },
  30_000,
);
