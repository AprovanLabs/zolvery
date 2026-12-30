// Creates the Cognito user pool used only by Zolvery players. Safe to rerun.
//   node apps/server/src/auth/provision.ts --origin https://zolvery.com [--yes]
// Without --yes it only reads from AWS and prints what it would do.
// Needs Node 24.2 or later and AWS CLI v2.
// This file runs directly on Node, so it imports nothing from the repository.
import { execFile } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';

export const POOL = 'zolvery-players';
export const CLIENT = 'zolvery-web';
export const CALLBACK = '/api/auth/callback';
export const SCOPES = ['openid', 'email', 'aws.cognito.signin.user.admin'];
const TAG = { app: 'zolvery', purpose: 'players' };

/** Runs one `aws cognito-idp` command. */
export type Aws = (command: string, input?: object) => Promise<any>;

export const poolSpec = () => ({
  PoolName: POOL,
  UserPoolTier: 'ESSENTIALS',
  DeletionProtection: 'ACTIVE',
  UsernameAttributes: ['email'],
  UsernameConfiguration: { CaseSensitive: false },
  AutoVerifiedAttributes: ['email'],
  UserAttributeUpdateSettings: { AttributesRequireVerificationBeforeUpdate: ['email'] },
  AdminCreateUserConfig: { AllowAdminCreateUserOnly: false },
  AccountRecoverySetting: { RecoveryMechanisms: [{ Priority: 1, Name: 'verified_email' }] },
  MfaConfiguration: 'OFF',
  Policies: {
    PasswordPolicy: {
      MinimumLength: 10,
      RequireUppercase: false,
      RequireLowercase: false,
      RequireNumbers: false,
      RequireSymbols: false,
      TemporaryPasswordValidityDays: 7,
    },
  },
  VerificationMessageTemplate: {
    DefaultEmailOption: 'CONFIRM_WITH_CODE',
    EmailSubject: 'Your Zolvery code',
    EmailMessage: 'Your Zolvery verification code is {####}',
  },
  UserPoolTags: TAG,
});

export const clientSpec = (poolId: string, callbacks: string[], logouts: string[]) => ({
  UserPoolId: poolId,
  ClientName: CLIENT,
  SupportedIdentityProviders: ['COGNITO'],
  AllowedOAuthFlowsUserPoolClient: true,
  AllowedOAuthFlows: ['code'],
  AllowedOAuthScopes: SCOPES,
  CallbackURLs: callbacks,
  LogoutURLs: logouts,
  ExplicitAuthFlows: ['ALLOW_USER_SRP_AUTH', 'ALLOW_REFRESH_TOKEN_AUTH'],
  PreventUserExistenceErrors: 'ENABLED',
  EnableTokenRevocation: true,
  ReadAttributes: ['email', 'email_verified'],
  WriteAttributes: ['email'],
  // The server keeps its own sessions and discards these tokens.
  AccessTokenValidity: 15,
  IdTokenValidity: 15,
  RefreshTokenValidity: 60,
  TokenValidityUnits: { AccessToken: 'minutes', IdToken: 'minutes', RefreshToken: 'minutes' },
});

export function checkOrigin(raw: string): string {
  const url = URL.parse(raw);
  const local = url?.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
  if (!url || !(url.protocol === 'https:' || local) || url.pathname !== '/' || url.search)
    throw new Error(`--origin must look like https://zolvery.com, got "${raw}"`);
  return url.origin;
}

const union = (a: string[] = [], b: string[]) => [...new Set([...a, ...b])].sort();
const equal = (a: string[] = [], b: string[]) =>
  JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

function only<T>(list: T[], what: string): T | undefined {
  if (list.length > 1) throw new Error(`Found ${list.length} ${what}. Remove the extras first.`);
  return list[0];
}

async function listAll(aws: Aws, command: string, key: string, input: object = {}) {
  const all: any[] = [];
  let NextToken: string | undefined;
  do {
    const page = await aws(command, { ...input, MaxResults: 60, ...(NextToken && { NextToken }) });
    all.push(...(page[key] ?? []));
    NextToken = page.NextToken;
  } while (NextToken);
  return all;
}

export interface Options {
  origins: string[];
  region: string;
  apply: boolean;
  aws: Aws;
  log: (line: string) => void;
}

export async function provision({ origins, region, apply, aws, log }: Options) {
  if (!origins.length) throw new Error('Give at least one --origin');
  const sites = origins.map(checkOrigin);
  const callbacks = sites.map((o) => o + CALLBACK);
  const logouts = sites.map((o) => `${o}/`);
  let changes = 0;

  /** Performs a write, or describes it during a dry run. */
  async function change(what: string, command: string, input: object) {
    changes++;
    log(`${apply ? 'Doing' : 'Would'}: ${what}`);
    return apply ? aws(command, input) : null;
  }

  // Pool
  let pools: { Id: string; Name: string }[];
  try {
    pools = await listAll(aws, 'list-user-pools', 'UserPools');
  } catch (e) {
    throw new Error(`Could not read from AWS: ${(e as Error).message.trim()}`);
  }
  const match = only(
    pools.filter((p) => p.Name === POOL),
    `pools named ${POOL}`,
  );
  let pool: any;
  if (match) {
    pool = (await aws('describe-user-pool', { UserPoolId: match.Id })).UserPool;
    const refuse = (why: string) => {
      throw new Error(`Pool ${match.Id} is named ${POOL} but ${why}. Leaving it alone.`);
    };
    if (Object.entries(TAG).some(([k, v]) => pool.UserPoolTags?.[k] !== v))
      refuse('was not created by this script');
    if (pool.DeletionProtection !== 'ACTIVE') refuse('has deletion protection off');
    if (!equal(pool.UsernameAttributes, ['email'])) refuse('does not sign in with email');
    log(`Exists: user pool ${POOL} (${pool.Id})`);
  } else {
    const made = await change(
      `create user pool ${POOL} in ${region} with email sign-in and deletion protection`,
      'create-user-pool',
      poolSpec(),
    );
    pool = made?.UserPool;
  }
  const poolId: string | undefined = pool?.Id;
  const id = poolId ?? '<pool>';

  // Domain
  let domain: string | undefined = pool?.CustomDomain || pool?.Domain;
  if (domain) log(`Exists: sign-in domain ${domain}`);
  else {
    domain = `${POOL}-${poolId ? poolId.split('_')[1].toLowerCase() : '<id>'}`;
    if (poolId) {
      const owner = (await aws('describe-user-pool-domain', { Domain: domain })).DomainDescription;
      if (owner?.UserPoolId && owner.UserPoolId !== poolId)
        throw new Error(`The domain ${domain} belongs to another pool`);
    }
    await change(`create managed login domain ${domain}`, 'create-user-pool-domain', {
      UserPoolId: id,
      Domain: domain,
      ManagedLoginVersion: 2,
    });
  }
  const host = domain.includes('.') ? domain : `${domain}.auth.${region}.amazoncognito.com`;

  // Client
  let clientId: string | undefined;
  if (poolId) {
    const list = await listAll(aws, 'list-user-pool-clients', 'UserPoolClients', {
      UserPoolId: poolId,
    });
    clientId = only<{ ClientId: string; ClientName: string }>(
      list.filter((c: any) => c.ClientName === CLIENT),
      `clients named ${CLIENT}`,
    )?.ClientId;
  }
  if (clientId) {
    const c = (await aws('describe-user-pool-client', { UserPoolId: id, ClientId: clientId }))
      .UserPoolClient;
    if (c.ClientSecret) throw new Error(`Client ${CLIENT} has a secret, which Zolvery can't use`);
    // Keep addresses added by earlier runs.
    const want = clientSpec(id, union(c.CallbackURLs, callbacks), union(c.LogoutURLs, logouts));
    const drift =
      !c.AllowedOAuthFlowsUserPoolClient ||
      !equal(c.CallbackURLs, want.CallbackURLs) ||
      !equal(c.LogoutURLs, want.LogoutURLs) ||
      !equal(c.AllowedOAuthScopes, want.AllowedOAuthScopes) ||
      !equal(c.AllowedOAuthFlows, want.AllowedOAuthFlows);
    if (drift)
      await change(
        `update client ${CLIENT} to allow ${want.CallbackURLs.join(', ')}`,
        'update-user-pool-client',
        { ...want, ClientId: clientId },
      );
    else log(`Exists: client ${CLIENT} (${clientId})`);
  } else {
    const made = await change(
      `create client ${CLIENT} for ${callbacks.join(', ')}`,
      'create-user-pool-client',
      { ...clientSpec(id, callbacks, logouts), GenerateSecret: false },
    );
    clientId = made?.UserPoolClient.ClientId;
  }

  // Managed login needs a style for each client.
  let styled = false;
  if (poolId && clientId) {
    try {
      await aws('describe-managed-login-branding-by-client', {
        UserPoolId: poolId,
        ClientId: clientId,
      });
      styled = true;
    } catch (e) {
      if (!/ResourceNotFoundException/.test((e as Error).message)) throw e;
    }
  }
  if (styled) log('Exists: managed login style');
  else
    await change('add the default managed login style', 'create-managed-login-branding', {
      UserPoolId: id,
      ClientId: clientId ?? '<client>',
      UseCognitoProvidedValues: true,
    });

  const env = {
    COGNITO_POOL_ID: poolId ?? '<pool>',
    COGNITO_CLIENT_ID: clientId ?? '<client>',
    COGNITO_DOMAIN: `https://${host}`,
  };
  log('');
  if (!changes) log('Nothing to change.');
  else if (!apply) log('Dry run. Nothing was changed. Add --yes to apply.');
  log('Server settings:');
  for (const [k, v] of Object.entries(env)) log(`  ${k}=${v}`);
  return { changes, env };
}

const exec = promisify(execFile);

async function runAws(args: string[]) {
  try {
    return await exec('aws', args, { maxBuffer: 16 * 1024 * 1024 });
  } catch (e: any) {
    if (e.code === 'ENOENT') throw new Error('the aws CLI is not installed');
    throw new Error(String(e.stderr || e.message).trim());
  }
}

export function checkNode(version: string) {
  const [major, minor] = version.split('.').map(Number);
  if (!(major > 24 || (major === 24 && minor >= 2)))
    throw new Error(`This script needs Node 24.2 or later. This is Node ${version}.`);
}

async function checkAwsCli() {
  // AWS CLI v1 prints its version to stderr.
  const { stdout, stderr } = await runAws(['--version']);
  const found = /aws-cli\/(\d+)[.\w-]*/.exec(stdout + stderr);
  if (!found || Number(found[1]) < 2)
    throw new Error(`This script needs AWS CLI v2. Found ${found?.[0] ?? 'an unknown version'}.`);
}

export const awsCli =
  (region: string, profile?: string): Aws =>
  async (command, input) => {
    const args = [
      'cognito-idp',
      command,
      '--region',
      region,
      '--output',
      'json',
      '--no-cli-pager',
      '--no-paginate',
    ];
    if (profile) args.push('--profile', profile);
    if (input) args.push('--cli-input-json', JSON.stringify(input));
    const { stdout } = await runAws(args);
    return stdout.trim() ? JSON.parse(stdout) : {};
  };

/** `import.meta.main` is missing before Node 24.2, where the version check must still run. */
function isEntry() {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntry()) {
  try {
    checkNode(process.versions.node);
    const { values } = parseArgs({
      options: {
        origin: { type: 'string', multiple: true, default: [] },
        region: { type: 'string', default: 'us-east-2' },
        profile: { type: 'string' },
        yes: { type: 'boolean', default: false },
      },
    });
    await checkAwsCli();
    await provision({
      origins: values.origin,
      region: values.region,
      apply: values.yes,
      aws: awsCli(values.region, values.profile),
      log: console.log,
    });
  } catch (e) {
    console.error((e as Error).message);
    console.error(
      'Usage: node apps/server/src/auth/provision.ts --origin https://example.com [--region us-east-2] [--profile name] [--yes]',
    );
    process.exitCode = 1;
  }
}
