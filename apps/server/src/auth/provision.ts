// Creates the Cognito user pool used only by Zolvery players. Safe to rerun.
//   node apps/server/src/auth/provision.ts --origin https://zolvery.com [--yes]
//   ... --google client_secret.json   adds Google sign-in (--no-google turns it off)
// Without --yes it only reads from AWS and prints what it would do.
// Needs Node 24.2 or later and AWS CLI v2.
// This file runs directly on Node, so it imports nothing from the repository.
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual, parseArgs, promisify } from 'node:util';

export const POOL = 'zolvery-players';
export const CLIENT = 'zolvery-web';
export const CALLBACK = '/api/auth/callback';
export const SCOPES = ['openid', 'email', 'aws.cognito.signin.user.admin'];
const TAG = { app: 'zolvery', purpose: 'players' };

export const GOOGLE = 'Google';
export const STACK = `${POOL}-linking`;
const GOOGLE_SCOPES = ['openid', 'email'];
const GOOGLE_MAPPING = { email: 'email', email_verified: 'email_verified', username: 'sub' };
const LOG_DAYS = 7;
/** AWS documents that a change to a pool's triggers takes up to this long to apply. */
export const SETTLE_MS = 70_000;
const POLL_MS = 5_000;
const STACK_MS = 15 * 60_000;

/** Runs one AWS CLI command, for `cognito-idp` unless another service is named. */
export type Aws = (
  command: string,
  input?: object,
  service?: 'cognito-idp' | 'cloudformation',
) => Promise<any>;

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

export const clientSpec = (
  poolId: string,
  callbacks: string[],
  logouts: string[],
  providers: string[] = ['COGNITO'],
) => ({
  UserPoolId: poolId,
  ClientName: CLIENT,
  SupportedIdentityProviders: providers,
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

/** The answer, or undefined when AWS says the thing asked for doesn't exist. */
async function find(answer: Promise<any>, missing: RegExp) {
  try {
    return await answer;
  } catch (e) {
    if (missing.test((e as Error).message)) return undefined;
    throw e;
  }
}

export interface GoogleClient {
  id: string;
  secret: string;
  redirects: string[];
}

export const googleRedirect = (host: string) => `https://${host}/oauth2/idpresponse`;

/** Reads the JSON Google Cloud downloads for a Web application OAuth client. */
export function googleClient(text: string): GoogleClient {
  let file: any;
  try {
    file = JSON.parse(text);
  } catch {
    // The parser's own message can quote the file, secret included.
    throw new Error('The --google file is not valid JSON');
  }
  const web = file?.web;
  if (!web || typeof web !== 'object')
    throw new Error('The --google file must be the JSON of a Web application OAuth client');
  const filled = (v: unknown) => typeof v === 'string' && /^\S+$/.test(v);
  if (!filled(web.client_id)) throw new Error('The --google file has no usable client_id');
  if (!filled(web.client_secret))
    throw new Error(
      'The --google file has no usable client_secret. Google shows a secret only when it is created.',
    );
  const redirects = Array.isArray(web.redirect_uris) ? web.redirect_uris : [];
  return {
    id: web.client_id,
    secret: web.client_secret,
    redirects: redirects.filter((r: unknown) => typeof r === 'string'),
  };
}

const googleSpec = (poolId: string, g: GoogleClient) => ({
  UserPoolId: poolId,
  ProviderName: GOOGLE,
  ProviderDetails: {
    client_id: g.id,
    client_secret: g.secret,
    authorize_scopes: GOOGLE_SCOPES.join(' '),
  },
  AttributeMapping: GOOGLE_MAPPING,
});

/** What differs between the provider in AWS and the one wanted. Never includes values. */
function googleDrift(have: any, want: ReturnType<typeof googleSpec>) {
  const d = have.ProviderDetails ?? {};
  const w = want.ProviderDetails;
  return [
    d.client_id !== w.client_id && 'client id',
    // A secret AWS withholds counts as changed, so a new one is never skipped.
    d.client_secret !== w.client_secret && 'client secret',
    !equal(
      String(d.authorize_scopes ?? '')
        .split(/\s+/)
        .filter(Boolean),
      GOOGLE_SCOPES,
    ) && 'scopes',
    !isDeepStrictEqual(have.AttributeMapping, want.AttributeMapping) && 'attribute mapping',
  ].filter(Boolean) as string[];
}

/** The CloudFormation template of the trigger that links Google sign-ins to existing users. */
export function linkingStack(poolArn: string) {
  const code = readFileSync(new URL('./linking.cjs', import.meta.url), 'utf8');
  const allow = (Action: string[], Resource: unknown) => ({ Effect: 'Allow', Action, Resource });
  const policy = (...Statement: object[]) => ({ Version: '2012-10-17', Statement });
  const arn = (name: string) => ({ 'Fn::GetAtt': [name, 'Arn'] });
  return {
    AWSTemplateFormatVersion: '2010-09-09',
    Description: 'Links Google sign-ins to existing Zolvery players',
    Resources: {
      Logs: { Type: 'AWS::Logs::LogGroup', Properties: { RetentionInDays: LOG_DAYS } },
      Role: {
        Type: 'AWS::IAM::Role',
        Properties: {
          AssumeRolePolicyDocument: policy({
            Effect: 'Allow',
            Principal: { Service: 'lambda.amazonaws.com' },
            Action: 'sts:AssumeRole',
          }),
          Policies: [
            {
              PolicyName: 'linking',
              PolicyDocument: policy(
                allow(['cognito-idp:ListUsers', 'cognito-idp:AdminLinkProviderForUser'], poolArn),
                allow(['logs:CreateLogStream', 'logs:PutLogEvents'], arn('Logs')),
              ),
            },
          ],
        },
      },
      Trigger: {
        Type: 'AWS::Lambda::Function',
        Properties: {
          Description: 'Zolvery pre sign-up trigger',
          Runtime: 'nodejs24.x',
          Handler: 'index.handler',
          Role: arn('Role'),
          // Cognito waits five seconds. More memory shortens cold starts.
          Timeout: 5,
          MemorySize: 512,
          LoggingConfig: { LogGroup: { Ref: 'Logs' } },
          Code: { ZipFile: code },
        },
      },
      Invoke: {
        Type: 'AWS::Lambda::Permission',
        Properties: {
          FunctionName: arn('Trigger'),
          Action: 'lambda:InvokeFunction',
          Principal: 'cognito-idp.amazonaws.com',
          SourceArn: poolArn,
          SourceAccount: poolArn.split(':')[4],
        },
      },
    },
    Outputs: { Trigger: { Value: arn('Trigger') } },
  };
}

/** Fields of a described pool that `update-user-pool` doesn't take. */
const FIXED = [
  'Id',
  'Name',
  'PoolName',
  'Arn',
  'Status',
  'CreationDate',
  'LastModifiedDate',
  'EstimatedNumberOfUsers',
  'Domain',
  'CustomDomain',
  'SchemaAttributes',
  'AliasAttributes',
  'UsernameAttributes',
  'UsernameConfiguration',
  'EmailConfigurationFailure',
  'SmsConfigurationFailure',
];

/**
 * An update that changes only the pre sign-up trigger. Cognito resets whatever an update
 * leaves out, so every other setting is sent back, including ones this script doesn't know.
 */
export function withTrigger(pool: any, trigger: string) {
  const update: any = { UserPoolId: pool.Id };
  for (const [k, v] of Object.entries(pool)) if (!FIXED.includes(k)) update[k] = v;
  // Cognito reports default level names and treats any it is sent as custom ones.
  if (update.AcrConfiguration) {
    const custom = Object.entries<any>(update.AcrConfiguration).filter(
      ([level, v]) => v?.AcrValue !== `urn:cognito:loa:${level.replace('Level', '')}`,
    );
    if (custom.length) update.AcrConfiguration = Object.fromEntries(custom);
    else delete update.AcrConfiguration;
  }
  update.LambdaConfig = { ...pool.LambdaConfig, PreSignUp: trigger };
  return update;
}

export interface Options {
  origins: string[];
  region: string;
  apply: boolean;
  aws: Aws;
  log: (line: string) => void;
  /** Turns Google sign-in on with this client, or off with `false`. Unset keeps it as it is. */
  google?: GoogleClient | false;
  sleep?: (ms: number) => Promise<void>;
}

export async function provision(o: Options) {
  const secret = o.google ? o.google.secret : '';
  if (!secret) return run(o);
  const hide = (s: string) => s.replaceAll(secret, '<hidden>');
  try {
    return await run({ ...o, log: (line) => o.log(hide(line)) });
  } catch (e) {
    throw new Error(hide(String((e as Error)?.message ?? e)));
  }
}

async function run({
  origins,
  region,
  apply,
  aws,
  log,
  google,
  sleep = (ms) => new Promise((ok) => setTimeout(ok, ms)),
}: Options) {
  if (!origins.length) throw new Error('Give at least one --origin');
  const sites = origins.map(checkOrigin);
  const callbacks = sites.map((o) => o + CALLBACK);
  const logouts = sites.map((o) => `${o}/`);
  let changes = 0;

  /** Performs a write, or describes it during a dry run. */
  async function change(
    what: string,
    command: string,
    input: object,
    service?: Parameters<Aws>[2],
  ) {
    changes++;
    log(`${apply ? 'Doing' : 'Would'}: ${what}`);
    return apply ? aws(command, input, service) : null;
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
  } else if (google !== undefined) {
    // The address Google needs contains the new pool's id.
    throw new Error(
      `No pool named ${POOL} in ${region}. Run without --google first to create it and see the redirect URI Google needs.`,
    );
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
  const newDomain = `${POOL}-${poolId ? poolId.split('_')[1].toLowerCase() : '<id>'}`;
  const hostOf = (d: string) => (d.includes('.') ? d : `${d}.auth.${region}.amazoncognito.com`);
  const redirect = googleRedirect(hostOf(domain ?? newDomain));
  if (google && !google.redirects.includes(redirect))
    throw new Error(
      `The --google file lacks the redirect URI ${redirect}. Add it to the OAuth client in Google Cloud and download the JSON again.`,
    );
  if (domain) log(`Exists: sign-in domain ${domain}`);
  else {
    domain = newDomain;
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
  const host = hostOf(domain);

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
  const c = clientId
    ? (await aws('describe-user-pool-client', { UserPoolId: id, ClientId: clientId }))
        .UserPoolClient
    : undefined;
  if (c?.ClientSecret) throw new Error(`Client ${CLIENT} has a secret, which Zolvery can't use`);

  // Keep providers enabled by earlier runs.
  const had: string[] = c?.SupportedIdentityProviders ?? [];
  let providers = union(had, ['COGNITO']);
  if (google === false) {
    providers = providers.filter((p) => p !== GOOGLE);
    log(
      had.includes(GOOGLE)
        ? `Turning Google sign-in off. The ${GOOGLE} provider, its users, and the linking trigger stay.`
        : 'Google sign-in is already off.',
    );
  }
  if (google) {
    await installGoogle(id, google);
    providers = union(providers, [GOOGLE]);
  }

  /** Installs linking, then the provider. The client offers Google only after both. */
  async function installGoogle(poolId: string, g: GoogleClient) {
    const stacks = (command: string, input: object) => aws(command, input, 'cloudformation');
    const describe = async (name = STACK) =>
      (await find(stacks('describe-stacks', { StackName: name }), /does not exist/))?.Stacks?.[0];
    const triggerOf = (s: any): string | undefined =>
      s?.Outputs?.find((x: any) => x.OutputKey === 'Trigger')?.OutputValue;
    const settled = async (name: string) => {
      for (let waited = 0; ; waited += POLL_MS) {
        const s = await describe(name);
        if (!String(s?.StackStatus).endsWith('_IN_PROGRESS')) return s;
        if (waited >= STACK_MS) throw new Error(`Stack ${STACK} is still ${s.StackStatus}`);
        await sleep(POLL_MS);
      }
    };
    const failure = async (name: string, s: any) => {
      const events = await stacks('describe-stack-events', { StackName: name }).catch(() => ({}));
      const why = (events.StackEvents ?? [])
        .filter((e: any) => String(e.ResourceStatus).endsWith('_FAILED') && e.ResourceStatusReason)
        .map((e: any) => `${e.LogicalResourceId}: ${e.ResourceStatusReason}`);
      return new Error(
        `Stack ${STACK} ended as ${s?.StackStatus ?? 'missing'}. ${why.at(-1) ?? s?.StackStatusReason ?? ''}`.trim(),
      );
    };

    // Read everything before the first write.
    if (!pool.Arn) throw new Error(`AWS gave no ARN for pool ${poolId}`);
    const want = googleSpec(poolId, g);
    const have = (
      await find(
        aws('describe-identity-provider', { UserPoolId: poolId, ProviderName: GOOGLE }),
        /ResourceNotFoundException/,
      )
    )?.IdentityProvider;
    if (have && have.ProviderType !== GOOGLE)
      throw new Error(`The provider named ${GOOGLE} has type ${have.ProviderType}`);
    let stack = await describe();
    if (String(stack?.StackStatus).endsWith('_IN_PROGRESS'))
      throw new Error(`Stack ${STACK} is busy (${stack.StackStatus}). Rerun when it finishes.`);
    const attached: string | undefined = pool.LambdaConfig?.PreSignUp;
    if (attached && attached !== triggerOf(stack))
      throw new Error(`Pool ${poolId} has another pre sign-up trigger. Leaving it alone.`);

    const template = linkingStack(pool.Arn);
    const body = {
      StackName: STACK,
      TemplateBody: JSON.stringify(template),
      Capabilities: ['CAPABILITY_IAM'],
    };
    const deploy = async (what: string, command: string, done: string) => {
      const made = await change(what, command, body, 'cloudformation');
      if (!made) return;
      stack = await settled(made.StackId ?? STACK);
      if (stack?.StackStatus !== done) throw await failure(made.StackId ?? STACK, stack);
    };

    if (stack?.StackStatus === 'ROLLBACK_COMPLETE') {
      const old = stack.StackId ?? STACK;
      const gone = await change(
        `remove the failed stack ${STACK}`,
        'delete-stack',
        { StackName: old },
        'cloudformation',
      );
      if (gone) {
        const left = await settled(old);
        if (left && left.StackStatus !== 'DELETE_COMPLETE') throw await failure(old, left);
      }
      stack = undefined;
    }
    if (!stack)
      await deploy(
        `create stack ${STACK} with the account linking trigger`,
        'create-stack',
        'CREATE_COMPLETE',
      );
    else {
      if (
        !['CREATE_COMPLETE', 'UPDATE_COMPLETE', 'UPDATE_ROLLBACK_COMPLETE'].includes(
          stack.StackStatus,
        )
      )
        throw new Error(`Stack ${STACK} is ${stack.StackStatus}. Fix it in CloudFormation first.`);
      const { TemplateBody } = await stacks('get-template', { StackName: STACK });
      let current: unknown;
      try {
        current = typeof TemplateBody === 'string' ? JSON.parse(TemplateBody) : TemplateBody;
      } catch {
        // A template someone rewrote by hand is replaced.
      }
      if (isDeepStrictEqual(current, template)) log(`Exists: stack ${STACK}`);
      else
        await deploy(`update stack ${STACK}`, 'update-stack', 'UPDATE_COMPLETE').catch((e) => {
          if (!/No updates are to be performed/.test(e.message)) throw e;
        });
    }

    // The AWS CLI prints dates as text. The API itself uses seconds.
    const at = pool.LastModifiedDate;
    let since = typeof at === 'number' ? at * 1000 : Date.parse(at);
    if (attached) log('Exists: pre sign-up trigger on the pool');
    else {
      const trigger = triggerOf(stack) ?? '<trigger>';
      if (apply && !triggerOf(stack)) throw new Error(`Stack ${STACK} reported no trigger`);
      // The stack took a while, so read the pool again before sending its settings back.
      const now = apply ? (await aws('describe-user-pool', { UserPoolId: poolId })).UserPool : pool;
      if (now.LambdaConfig?.PreSignUp)
        throw new Error(`Pool ${poolId} gained a pre sign-up trigger meanwhile. Rerun.`);
      await change(
        'attach the linking trigger to the pool, keeping its other settings',
        'update-user-pool',
        withTrigger(now, trigger),
      );
      since = Number.POSITIVE_INFINITY;
    }

    if (!have)
      await change(`create the ${GOOGLE} identity provider`, 'create-identity-provider', {
        ...want,
        ProviderType: GOOGLE,
      });
    else {
      const drift = googleDrift(have, want);
      if (drift.length)
        await change(
          `update the ${GOOGLE} identity provider (${drift.join(', ')})`,
          'update-identity-provider',
          want,
        );
      else log(`Exists: ${GOOGLE} identity provider`);
    }

    // A Google sign-in before the trigger applies would create a duplicate for good.
    const wait = Math.min(SETTLE_MS, since + SETTLE_MS - Date.now());
    if (!had.includes(GOOGLE) && wait > 0) {
      const s = Math.ceil(wait / 1000);
      log(`${apply ? 'Waiting' : 'Would wait'} ${s}s for the trigger to take effect`);
      if (apply) await sleep(wait);
    }
  }

  if (c) {
    // Keep addresses added by earlier runs.
    const want = clientSpec(
      id,
      union(c.CallbackURLs, callbacks),
      union(c.LogoutURLs, logouts),
      providers,
    );
    const drift =
      !c.AllowedOAuthFlowsUserPoolClient ||
      !equal(had.length ? had : ['COGNITO'], providers) ||
      !equal(c.CallbackURLs, want.CallbackURLs) ||
      !equal(c.LogoutURLs, want.LogoutURLs) ||
      !equal(c.AllowedOAuthScopes, want.AllowedOAuthScopes) ||
      !equal(c.AllowedOAuthFlows, want.AllowedOAuthFlows);
    if (drift)
      await change(
        `update client ${CLIENT} to allow ${want.CallbackURLs.join(', ')} with ${providers.join(', ')}`,
        'update-user-pool-client',
        { ...want, ClientId: clientId },
      );
    else log(`Exists: client ${CLIENT} (${clientId})`);
  } else {
    const made = await change(
      `create client ${CLIENT} for ${callbacks.join(', ')}`,
      'create-user-pool-client',
      { ...clientSpec(id, callbacks, logouts, providers), GenerateSecret: false },
    );
    clientId = made?.UserPoolClient.ClientId;
  }

  // Managed login needs a style for each client.
  const styled =
    poolId &&
    clientId &&
    !!(await find(
      aws('describe-managed-login-branding-by-client', { UserPoolId: poolId, ClientId: clientId }),
      /ResourceNotFoundException/,
    ));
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
  if (poolId && google !== false) log(`Redirect URI for Google sign-in (--google): ${redirect}`);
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

/** Hands `input` over in a file only this user can read, so it stays off the command line. */
async function withInputFile<T>(input: object, use: (url: string) => Promise<T>) {
  const dir = mkdtempSync(join(tmpdir(), 'zolvery-aws-'));
  const clean = () => rmSync(dir, { recursive: true, force: true });
  const stop = () => {
    clean();
    process.exit(130);
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    const file = join(dir, 'input.json');
    writeFileSync(file, JSON.stringify(input), { mode: 0o600, flag: 'wx' });
    return await use(`file://${file}`);
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    clean();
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
  async (command, input, service = 'cognito-idp') => {
    const args = [
      service,
      command,
      '--region',
      region,
      '--output',
      'json',
      '--no-cli-pager',
      '--no-paginate',
    ];
    if (profile) args.push('--profile', profile);
    const { stdout } = input
      ? await withInputFile(input, (url) => runAws([...args, '--cli-input-json', url]))
      : await runAws(args);
    try {
      return stdout.trim() ? JSON.parse(stdout) : {};
    } catch {
      throw new Error(`aws ${service} ${command} answered with something other than JSON`);
    }
  };

function readGoogle(path: string) {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch (e: any) {
    // Not quoting the argument, in case someone passed the secret itself.
    throw new Error(`Could not read the --google file (${e.code ?? 'error'})`);
  }
  return googleClient(text);
}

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
        google: { type: 'string' },
        'no-google': { type: 'boolean' },
        origin: { type: 'string', multiple: true, default: [] },
        region: { type: 'string', default: 'us-east-2' },
        profile: { type: 'string' },
        yes: { type: 'boolean', default: false },
      },
    });
    if (values.google !== undefined && values['no-google'])
      throw new Error('Give --google or --no-google, not both');
    const google = values['no-google']
      ? false
      : values.google === undefined
        ? undefined
        : readGoogle(values.google);
    await checkAwsCli();
    await provision({
      google,
      origins: values.origin,
      region: values.region,
      apply: values.yes,
      aws: awsCli(values.region, values.profile),
      log: console.log,
    });
  } catch (e) {
    console.error((e as Error).message);
    console.error(
      'Usage: node apps/server/src/auth/provision.ts --origin https://example.com [--google client.json | --no-google] [--region us-east-2] [--profile name] [--yes]',
    );
    process.exitCode = 1;
  }
}
