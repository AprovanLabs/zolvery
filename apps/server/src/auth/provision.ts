// Creates the Cognito user pool used only by Zolvery players. Safe to rerun.
//   node apps/server/src/auth/provision.ts --origin https://zolvery.com [--yes]
//   ... --ses zolvery.com   prepares Amazon SES email (--no-ses goes back to Cognito's sender)
// Without --yes it only reads from AWS and prints what it would do.
// Needs Node 24.2 or later and AWS CLI v2.
// This file runs directly on Node, so it imports nothing from the repository.
import { execFile } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual, parseArgs, promisify } from 'node:util';

export const POOL = 'zolvery-players';
export const CLIENT = 'zolvery-web';
export const CALLBACK = '/api/auth/callback';
export const SCOPES = ['openid', 'email', 'aws.cognito.signin.user.admin'];
const TAG = { app: 'zolvery', purpose: 'players' };

type Service = 'cognito-idp' | 'sesv2' | 'route53' | 'cloudwatch';

/** Runs one AWS CLI command, for `cognito-idp` unless another service is named. */
export type Aws = (command: string, input?: object, service?: Service) => Promise<any>;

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

/** The answer, or undefined when AWS says the thing asked for doesn't exist. */
async function find(answer: Promise<any>, missing: RegExp) {
  try {
    return await answer;
  } catch (e) {
    if (missing.test((e as Error).message)) return undefined;
    throw e;
  }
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
 * An update that changes only how the pool sends email. Cognito resets whatever an update
 * leaves out, so every other setting is sent back, including ones this script doesn't know.
 */
export function withEmail(pool: any, email: object) {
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
  update.EmailConfiguration = email;
  return update;
}

/** Settings other than email that differ between two descriptions of a pool. */
export function otherChanges(before: any, after: any) {
  const skip = [
    'EmailConfiguration',
    'EmailConfigurationFailure',
    'SmsConfigurationFailure',
    'LastModifiedDate',
    'EstimatedNumberOfUsers',
  ];
  const value = (v: any) => (v && typeof v === 'object' && !Object.keys(v).length ? undefined : v);
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
    (k) => !skip.includes(k) && !isDeepStrictEqual(value(before[k]), value(after[k])),
  );
}

const BUILT_IN = { EmailSendingAccount: 'COGNITO_DEFAULT' };
const isBuiltIn = (e: any) =>
  !e?.SourceArn && (e?.EmailSendingAccount ?? 'COGNITO_DEFAULT') === 'COGNITO_DEFAULT';

export const sender = (domain: string) => `Zolvery <no-reply@${domain}>`;
export const mailFrom = (domain: string) => `mail.${domain}`;

export function checkDomain(raw: string) {
  const domain = raw.toLowerCase();
  if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain))
    throw new Error(`--ses must be a domain like zolvery.com, got "${raw}"`);
  return domain;
}

export function sesEmail(poolArn: string, domain: string) {
  const [, partition, , region, account] = poolArn.split(':');
  return {
    EmailSendingAccount: 'DEVELOPER',
    SourceArn: `arn:${partition}:ses:${region}:${account}:identity/${domain}`,
    From: sender(domain),
  };
}

interface DnsRecord {
  name: string;
  type: 'CNAME' | 'MX' | 'TXT';
  value: string;
}

/** DKIM proves the domain is ours, MAIL FROM aligns SPF, and DMARC says what to do otherwise. */
export function sesRecords(domain: string, region: string, dkim: any): DnsRecord[] {
  const zone = dkim.SigningHostedZone || 'dkim.amazonses.com';
  return [
    ...(dkim.Tokens ?? []).map((t: string) => ({
      name: `${t}._domainkey.${domain}`,
      type: 'CNAME',
      value: `${t}.${zone}`,
    })),
    { name: mailFrom(domain), type: 'MX', value: `10 feedback-smtp.${region}.amazonses.com` },
    { name: mailFrom(domain), type: 'TXT', value: '"v=spf1 include:amazonses.com ~all"' },
    { name: `_dmarc.${domain}`, type: 'TXT', value: '"v=DMARC1; p=none;"' },
  ];
}

const bare = (s: string) => s.toLowerCase().replace(/\.$/, '');
const DAY_MS = 24 * 60 * 60_000;

/** Why the pool can't send through SES yet. Empty when it can. */
export function sesBlockers(domain: string, account: any, identity: any): string[] {
  const out: string[] = [];
  if (!identity?.VerifiedForSendingStatus || identity.DkimAttributes?.Status !== 'SUCCESS')
    out.push(
      `SES hasn't verified ${domain} yet (${identity?.DkimAttributes?.Status ?? 'no identity'})`,
    );
  else if (identity.MailFromAttributes?.MailFromDomainStatus !== 'SUCCESS')
    out.push(
      `SES hasn't verified ${mailFrom(domain)} yet (${identity.MailFromAttributes?.MailFromDomainStatus ?? 'not set up'})`,
    );
  if (account.ProductionAccessEnabled !== true) {
    const review = account.Details?.ReviewDetails;
    out.push(
      `SES has no production access in this region${review?.Status ? ` (review ${review.Status}${review.CaseId ? `, case ${review.CaseId}` : ''})` : ''}`,
    );
  }
  if (account.SendingEnabled === false) out.push('sending is turned off for this SES account');
  if (account.EnforcementStatus && account.EnforcementStatus !== 'HEALTHY')
    out.push(`the SES account is in ${account.EnforcementStatus}`);
  const suppressed: string[] = account.SuppressionAttributes?.SuppressedReasons ?? [];
  if (!['BOUNCE', 'COMPLAINT'].every((r) => suppressed.includes(r)))
    out.push('SES account suppression for bounces and complaints is off');
  return out;
}

export interface SesOptions {
  domain: string;
  /** Sends one test email from the sender address to this inbox. */
  test?: string;
  /** The operator saw the test email arrive, so the pool may switch. */
  confirmed?: boolean;
}

interface Step {
  region: string;
  aws: Aws;
  log: (line: string) => void;
  change: (what: string, command: string, input: object, service?: Service) => Promise<any>;
}

/** Changes how an existing pool sends email and checks that nothing else moved. */
async function setEmail({ aws, change }: Step, pool: any, what: string, email: object) {
  const now = (await aws('describe-user-pool', { UserPoolId: pool.Id })).UserPool;
  if (!isDeepStrictEqual(now.EmailConfiguration, pool.EmailConfiguration))
    throw new Error(`The email settings of pool ${pool.Id} changed meanwhile. Rerun.`);
  if (!(await change(what, 'update-user-pool', withEmail(now, email)))) return;
  const after = (await aws('describe-user-pool', { UserPoolId: pool.Id })).UserPool;
  if (!isDeepStrictEqual(after.EmailConfiguration, email) || after.EmailConfigurationFailure)
    throw new Error(
      `Pool ${pool.Id} did not take the new email settings. ${after.EmailConfigurationFailure ?? ''}`.trim(),
    );
  const moved = otherChanges(now, after);
  if (moved.length)
    throw new Error(
      `Pool ${pool.Id} changed ${moved.join(', ')} along with its email settings. Check it in Cognito.`,
    );
}

async function provisionSes(step: Step, pool: any, ses: SesOptions | false) {
  const { region, aws, log, change } = step;
  const current = pool.EmailConfiguration;
  if (!pool.Arn) throw new Error(`AWS gave no ARN for pool ${pool.Id}`);
  if (ses === false) {
    if (isBuiltIn(current)) return log("Exists: Cognito's built-in email sender");
    const domain = String(current.SourceArn).split(':identity/')[1] ?? '';
    if (!isDeepStrictEqual(current, sesEmail(pool.Arn, domain)))
      throw new Error(`Pool ${pool.Id} has email settings this script didn't make. Leaving them.`);
    await setEmail(
      step,
      pool,
      "send the pool's email through Cognito's built-in sender again, keeping its other settings",
      BUILT_IN,
    );
    return;
  }

  const { domain, test, confirmed } = ses;
  const want = sesEmail(pool.Arn, domain);
  const switched = isDeepStrictEqual(current, want);
  if (!switched && !isBuiltIn(current))
    throw new Error(`Pool ${pool.Id} has email settings this script didn't make. Leaving them.`);

  const mail: Aws = (command, input) => aws(command, input, 'sesv2');
  const dns: Aws = (command, input) => aws(command, input, 'route53');
  const account = await mail('get-account');
  let identity = await find(
    mail('get-email-identity', { EmailIdentity: domain }),
    /NotFoundException/,
  );
  const other = identity?.MailFromAttributes?.MailFromDomain;
  if (other && other !== mailFrom(domain))
    throw new Error(`SES identity ${domain} uses ${other} as MAIL FROM. Leaving it alone.`);
  const origin = identity?.DkimAttributes?.SigningAttributesOrigin;
  if (origin && origin !== 'AWS_SES')
    throw new Error(`SES identity ${domain} signs with its own DKIM key. Leaving it alone.`);

  if (confirmed && switched)
    return log(`Exists: the pool sends email through SES from ${want.From}`);

  // Switching only reads what setup made, so a refusal changes nothing.
  if (confirmed) {
    const blockers = sesBlockers(domain, account, identity);
    if (!blockers.length && !(await deliveredLately(aws)))
      blockers.push(
        'SES reports no delivered email in the last 24 hours. Send one with --test-email and allow a few minutes',
      );
    if (blockers.length)
      throw new Error(
        `The pool keeps Cognito's built-in sender:\n${blockers.map((b) => `  - ${b}`).join('\n')}`,
      );
    await setEmail(
      step,
      pool,
      `send the pool's email through SES from ${want.From}, keeping its other settings`,
      want,
    );
    return;
  }

  if (test) {
    if (!identity?.VerifiedForSendingStatus)
      throw new Error(`SES hasn't verified ${domain} yet. Rerun with only --ses to see why.`);
    const sent = await change(
      `send a test email from ${want.From} to ${test}`,
      'send-email',
      {
        FromEmailAddress: want.From,
        Destination: { ToAddresses: [test] },
        Content: {
          Simple: {
            Subject: { Data: 'Zolvery test email' },
            Body: { Text: { Data: 'Zolvery sign-in codes will come from this address.' } },
          },
        },
      },
      'sesv2',
    );
    if (sent) log(`Sent test email ${sent.MessageId}. Check that it reached the inbox.`);
    return;
  }

  // Read the zone before writing anything.
  const zones = (await dns('list-hosted-zones-by-name', { DNSName: domain, MaxItems: '10' }))
    .HostedZones as any[] | undefined;
  const zone = only(
    (zones ?? []).filter((z) => bare(z.Name) === domain && !z.Config?.PrivateZone),
    `public Route 53 zones for ${domain}`,
  );

  if (identity) log(`Exists: SES identity ${domain}`);
  else
    identity = await change(
      `create SES identity ${domain} in ${region}`,
      'create-email-identity',
      {
        EmailIdentity: domain,
        Tags: Object.entries(TAG).map(([Key, Value]) => ({ Key, Value })),
      },
      'sesv2',
    );

  const records = sesRecords(domain, region, identity?.DkimAttributes ?? {});
  if (!identity) log('Would: add three DKIM records for the new identity');
  if (!zone) {
    log(`No public Route 53 zone for ${domain}. Add these records at its DNS host:`);
    for (const r of records) log(`  ${r.name} ${r.type} ${r.value}`);
  } else {
    const missing: DnsRecord[] = [];
    for (const r of records) {
      const page = await dns('list-resource-record-sets', {
        HostedZoneId: zone.Id,
        StartRecordName: r.name,
        StartRecordType: r.type,
        MaxItems: '1',
      });
      const have = page.ResourceRecordSets?.[0];
      if (!have || bare(have.Name) !== r.name || have.Type !== r.type) missing.push(r);
      else {
        const values: string[] = (have.ResourceRecords ?? []).map((v: any) => v.Value);
        const same = values.length === 1 && bare(values[0]) === bare(r.value);
        // A DMARC policy someone chose stays.
        if (!same && !r.name.startsWith('_dmarc.'))
          throw new Error(
            `${r.name} already has ${r.type} ${values.join(', ') || 'records'}. Leaving it alone.`,
          );
      }
    }
    if (!missing.length) log('Exists: email DNS records');
    else
      await change(
        `add DNS records ${missing.map((r) => `${r.name} ${r.type}`).join(', ')}`,
        'change-resource-record-sets',
        {
          HostedZoneId: zone.Id,
          ChangeBatch: {
            Comment: 'Zolvery email through Amazon SES',
            Changes: missing.map((r) => ({
              Action: 'CREATE',
              ResourceRecordSet: {
                Name: r.name,
                Type: r.type,
                TTL: 1800,
                ResourceRecords: [{ Value: r.value }],
              },
            })),
          },
        },
        'route53',
      );
  }

  if (other) log(`Exists: MAIL FROM ${other}`);
  else
    await change(
      `use ${mailFrom(domain)} as MAIL FROM`,
      'put-email-identity-mail-from-attributes',
      {
        EmailIdentity: domain,
        MailFromDomain: mailFrom(domain),
        BehaviorOnMxFailure: 'USE_DEFAULT_VALUE',
      },
      'sesv2',
    );

  if (switched) return log(`Exists: the pool sends email through SES from ${want.From}`);
  const blockers = sesBlockers(domain, account, identity);
  log("The pool keeps Cognito's built-in sender for now.");
  for (const b of blockers) log(`  Waiting: ${b}`);
  if (account.ProductionAccessEnabled !== true && !account.Details?.ReviewDetails)
    log(
      `  Ask for access: aws sesv2 put-account-details --region ${region} --production-access-enabled --mail-type TRANSACTIONAL --website-url https://${domain} --contact-language EN`,
    );
  if (!blockers.length)
    log(
      '  SES is ready. Send a test with --test-email <your address>, then add --delivery-confirmed to switch.',
    );
}

/** Whether SES delivered any email from this account and region in the last day. */
async function deliveredLately(aws: Aws) {
  const end = Date.now();
  const { Datapoints = [] } = await aws(
    'get-metric-statistics',
    {
      Namespace: 'AWS/SES',
      MetricName: 'Delivery',
      StartTime: new Date(end - DAY_MS).toISOString(),
      EndTime: new Date(end).toISOString(),
      Period: 3600,
      Statistics: ['Sum'],
    },
    'cloudwatch',
  );
  return Datapoints.some((d: any) => d.Sum > 0);
}

export interface Options {
  origins: string[];
  region: string;
  apply: boolean;
  aws: Aws;
  log: (line: string) => void;
  /** Prepares or switches to SES email, or with `false` goes back. Unset keeps it as it is. */
  ses?: SesOptions | false;
}

export async function provision({ origins, region, apply, aws, log, ses }: Options) {
  if (!origins.length) throw new Error('Give at least one --origin');
  const sites = origins.map(checkOrigin);
  const callbacks = sites.map((o) => o + CALLBACK);
  const logouts = sites.map((o) => `${o}/`);
  if (ses) {
    ses = { ...ses, domain: checkDomain(ses.domain) };
    if (ses.test !== undefined && !/^[^\s@<>,]+@[^\s@<>,]+\.[^\s@<>,]+$/.test(ses.test))
      throw new Error(`--test-email must be an email address, got "${ses.test}"`);
    if (ses.test && ses.confirmed)
      throw new Error('Use --test-email first and --delivery-confirmed in a later run');
  }
  let changes = 0;

  /** Performs a write, or describes it during a dry run. */
  async function change(what: string, command: string, input: object, service?: Service) {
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
    if (ses !== undefined) await provisionSes({ region, aws, log, change }, pool, ses);
  } else if (ses !== undefined) {
    // Email changes only ever apply to the pool that holds the accounts.
    throw new Error(`No pool named ${POOL} in ${region}. Check --region and --profile.`);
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
        ses: { type: 'string' },
        'test-email': { type: 'string' },
        'delivery-confirmed': { type: 'boolean', default: false },
        'no-ses': { type: 'boolean', default: false },
        yes: { type: 'boolean', default: false },
      },
    });
    const test = values['test-email'];
    const confirmed = values['delivery-confirmed'];
    if (values.ses === undefined && (test !== undefined || confirmed))
      throw new Error('--test-email and --delivery-confirmed need --ses <domain>');
    if (values.ses !== undefined && values['no-ses'])
      throw new Error('Use either --ses or --no-ses');
    await checkAwsCli();
    await provision({
      origins: values.origin,
      region: values.region,
      apply: values.yes,
      aws: awsCli(values.region, values.profile),
      log: console.log,
      ses: values['no-ses']
        ? false
        : values.ses === undefined
          ? undefined
          : { domain: values.ses, test, confirmed },
    });
  } catch (e) {
    console.error((e as Error).message);
    console.error(
      'Usage: node apps/server/src/auth/provision.ts --origin https://example.com [--region us-east-2] [--profile name] [--yes]',
    );
    console.error(
      'Email: --ses example.com [--test-email you@example.com | --delivery-confirmed], or --no-ses',
    );
    process.exitCode = 1;
  }
}
