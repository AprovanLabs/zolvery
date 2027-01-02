// Creates the Cognito user pool used only by Zolvery players. Safe to rerun.
//   node apps/server/src/auth/provision.ts --origin https://zolvery.com [--yes]
//   ... --domain auth.zolvery.com   adds a sign-in domain of your own beside Cognito's
//   ... --ses zolvery.com   prepares Amazon SES email (--no-ses goes back to Cognito's sender)
//   ... --branded-email     gives a pool on SES the branded code email (--plain-email undoes it)
//   ... --apple AuthKey_X.p8 --apple-client <services id> --apple-team <id> [--google client.json]
//                           adds Apple and Google sign-in (--no-apple, --no-google turn them off)
//   ... --alarm-to <email or SNS topic ARN>   says who hears when the linking trigger fails
//   ... --detach-trigger    detaches that trigger once both providers are off
// Without --yes it only reads from AWS and prints what it would do.
// Needs Node 24.2 or later and AWS CLI v2.
// This file runs directly on Node, so it imports nothing from the repository.
import { execFile } from 'node:child_process';
import { createPrivateKey } from 'node:crypto';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual, parseArgs, promisify } from 'node:util';

export const POOL = 'zolvery-players';
export const CLIENT = 'zolvery-web';
/** A second client that also offers outside providers. */
export const SOCIAL_CLIENT = 'zolvery-social';
export const CALLBACK = '/api/auth/callback';
export const SCOPES = ['openid', 'email', 'aws.cognito.signin.user.admin'];
const TAG = { app: 'zolvery', purpose: 'players' };

export const APPLE = 'SignInWithApple';
export const GOOGLE = 'Google';
export const STACK = `${POOL}-linking`;
const LOG_DAYS = 7;
const EMAIL = /^[^\s@<>,]+@[^\s@<>,]+\.[^\s@<>,]+$/;
/** What the trigger's log holds when it fails. Refusing a sign-up on purpose matches none. */
export const FAILURES = [
  'Linking failed',
  'Task timed out',
  'Status: timeout',
  'Runtime.ImportModuleError',
  'Runtime.HandlerNotFound',
  'Runtime.ExitError',
  'Runtime.OutOfMemory',
  'Runtime.UserCodeSyntaxError',
]
  .map((f) => `?"${f}"`)
  .join(' ');
/** AWS documents that a change to a pool's triggers takes up to this long to apply. */
export const SETTLE_MS = 70_000;
const POLL_MS = 5_000;
const STACK_MS = 15 * 60_000;
/** CloudFront serves custom domains, and takes certificates only from this region. */
const CERT_REGION = 'us-east-1';
const CERT_MS = 10 * 60_000;
/** Route 53's fixed zone for aliases to CloudFront. */
const CLOUDFRONT_ZONE = 'Z2FDTNDATAQYW2';

type Service =
  'cognito-idp' | 'sesv2' | 'route53' | 'cloudwatch' | 'cloudformation' | 'ssm' | 'acm';

/**
 * Runs one AWS CLI command, for `cognito-idp` unless another service is named.
 * `acm` always runs in us-east-1.
 */
export type Aws = (command: string, input?: object, service?: Service) => Promise<any>;

const SUBJECT = 'Your Zolvery code';
/** The email every pool starts with, and the one Cognito's built-in sender carries. */
const PLAIN_EMAIL = {
  DefaultEmailOption: 'CONFIRM_WITH_CODE',
  EmailSubject: SUBJECT,
  EmailMessage: 'Your Zolvery verification code is {####}',
};
/** `APP_ICONS.small`, kept current by `pnpm icons`. */
export const EMAIL_LOGO = '/pwa/icon-192-b89a2291.png';
const EMAIL_HELP = '/support';
/** Marks an email this script wrote, so a later version may replace it. */
const EMAIL_MARK = 'class="zolvery-email"';
/** Cognito's limit on an email's length. */
export const EMAIL_LIMIT = 20_000;

/** Colors of the email in light and dark mode, after the app's tokens in DESIGN.md. */
const EMAIL_COLORS = {
  light: { ground: '#ffffff', ink: '#18181b', muted: '#5f5f68', soft: '#f3f3f5', line: '#e7e7ea' },
  dark: { ground: '#18181b', ink: '#f4f4f5', muted: '#b4b4bc', soft: '#2a2a2f', line: '#3f3f46' },
};
const SANS = "Inter,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

/**
 * The branded email that carries a code. Cognito sends the same one for sign-up, password
 * reset, and a changed address, so its words fit all three and name no expiry.
 * Tables and inline styles carry the layout. Cognito takes only plain characters here.
 */
export function brandedEmail(site: string) {
  const { light, dark } = EMAIL_COLORS;
  const host = new URL(site).host;
  const table = 'role="presentation" cellpadding="0" cellspacing="0" border="0"';
  const text = (size: number, line: number, color: string, more = '') =>
    `font-family:${SANS};font-size:${size}px;line-height:${line}px;mso-line-height-rule:exactly;color:${color};${more}`;
  const words = (pad: string, body: string) =>
    `<tr><td class="zv-ink" style="padding:${pad};${text(16, 24, light.ink)}">${body}</td></tr>`;
  const link = (path: string, label: string) =>
    `<a class="zv-muted" href="${site}${path}" style="color:${light.muted};text-decoration:underline;">${label}</a>`;
  const darkRules = (bg: string, fg: string) =>
    [
      `${bg}.zv-ground{background-color:${dark.ground} !important;}`,
      `${bg}.zv-soft{background-color:${dark.soft} !important;}`,
      `${bg}.zv-line{border-color:${dark.line} !important;}`,
      `${fg}.zv-ink{color:${dark.ink} !important;}`,
      `${fg}.zv-muted{color:${dark.muted} !important;}`,
    ].join('\n');
  return [
    '<!DOCTYPE html>',
    '<html lang="en" dir="ltr">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    '<meta name="x-apple-disable-message-reformatting">',
    '<meta name="format-detection" content="telephone=no,date=no,address=no,email=no">',
    '<meta name="color-scheme" content="light dark">',
    '<meta name="supported-color-schemes" content="light dark">',
    `<title>${SUBJECT}</title>`,
    // Apple Mail follows the media query. Outlook.com marks what it darkens.
    `<style>\n:root{color-scheme:light dark;}\n@media (prefers-color-scheme:dark){\n${darkRules('', '')}\n}\n</style>`,
    `<style>\n${darkRules('[data-ogsb] ', '[data-ogsc] ')}\n</style>`,
    '<!--[if mso]><style>td,a,h1{font-family:Arial,sans-serif !important;}</style><![endif]-->',
    '</head>',
    `<body class="zv-ground" bgcolor="${light.ground}" style="margin:0;padding:0;background-color:${light.ground};-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;">`,
    `<table ${EMAIL_MARK} ${table} width="100%">`,
    `<tr><td class="zv-ground" align="center" bgcolor="${light.ground}" style="padding:40px 20px;background-color:${light.ground};">`,
    `<!--[if mso]><table ${table} width="440" align="center"><tr><td><![endif]-->`,
    `<table ${table} width="100%" align="center" style="max-width:440px;">`,
    '<tr><td style="padding:0 0 32px 0;">',
    `<table ${table}><tr>`,
    `<td valign="middle" width="32" style="padding:0 10px 0 0;"><img src="${site}${EMAIL_LOGO}" width="32" height="32" alt="" style="display:block;width:32px;height:32px;border:0;outline:none;"></td>`,
    `<td class="zv-ink" valign="middle" style="${text(24, 32, light.ink, 'font-weight:700;letter-spacing:-0.5px;')}">Zolvery</td>`,
    '</tr></table>',
    '</td></tr>',
    `<tr><td style="padding:0 0 8px 0;"><h1 class="zv-ink" style="margin:0;${text(22, 28, light.ink, 'font-weight:600;')}">Here's your code</h1></td></tr>`,
    words('0 0 24px 0', 'Enter this code on Zolvery to continue with your account.'),
    '<tr><td style="padding:0 0 24px 0;">',
    `<table ${table} width="100%"><tr>`,
    // The extra left padding balances the space after the last digit.
    `<td class="zv-soft zv-ink" align="center" bgcolor="${light.soft}" style="padding:20px 8px 20px 14px;background-color:${light.soft};border-radius:12px;${text(36, 44, light.ink, 'font-weight:700;letter-spacing:6px;white-space:nowrap;font-variant-numeric:tabular-nums;')}">{####}</td>`,
    '</tr></table>',
    '</td></tr>',
    words('0 0 12px 0', "Don't share this code with anyone."),
    words('0 0 32px 0', "If you didn't ask for a code, you can ignore this email."),
    `<tr><td class="zv-line zv-muted" style="padding:20px 0 0 0;border-top:1px solid ${light.line};${text(14, 20, light.muted)}">Need help? Visit ${link(EMAIL_HELP, `${host}${EMAIL_HELP}`)}</td></tr>`,
    '</table>',
    '<!--[if mso]></td></tr></table><![endif]-->',
    '</td></tr>',
    '</table>',
    '</body>',
    '</html>',
  ].join('\n');
}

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
  VerificationMessageTemplate: { ...PLAIN_EMAIL },
  UserPoolTags: TAG,
});

export const clientSpec = (
  poolId: string,
  callbacks: string[],
  logouts: string[],
  name = CLIENT,
  providers = ['COGNITO'],
) => ({
  UserPoolId: poolId,
  ClientName: name,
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

export interface AppleClient {
  /** The Services ID. */
  id: string;
  team: string;
  keyId: string;
  /** The `.p8` key as PEM. */
  key: string;
}

export const providerRedirect = (host: string) => `https://${host}/oauth2/idpresponse`;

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

const pemBody = (text: string) =>
  text
    .replace(/\\n/g, '\n')
    .replace(/-----(BEGIN|END) PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');

/** Reads Apple's `.p8` key, as PEM or its base64 alone. The key id may come from the file name. */
export function appleClient(
  text: string,
  o: { id?: string; team?: string; keyId?: string; from?: string },
): AppleClient {
  const keyId = o.keyId ?? /AuthKey_([A-Z0-9]{10})\.p8$/.exec(o.from ?? '')?.[1] ?? '';
  if (!o.id || !/^[A-Za-z0-9.-]{3,155}$/.test(o.id))
    throw new Error('--apple-client takes the Services ID, such as com.example.signin');
  if (!/^[A-Z0-9]{10}$/.test(o.team ?? ''))
    throw new Error('--apple-team takes the ten-character team id');
  if (!/^[A-Z0-9]{10}$/.test(keyId))
    throw new Error('--apple-key-id takes the ten-character key id');
  const body = pemBody(text);
  let ok = false;
  try {
    const k = createPrivateKey({ key: Buffer.from(body, 'base64'), format: 'der', type: 'pkcs8' });
    ok = k.asymmetricKeyType === 'ec' && k.asymmetricKeyDetails?.namedCurve === 'prime256v1';
  } catch {}
  if (!ok) throw new Error('--apple is not the .p8 key Apple issued');
  const lines = body.match(/.{1,64}/g)!.join('\n');
  return {
    id: o.id,
    team: o.team!,
    keyId,
    key: `-----BEGIN PRIVATE KEY-----\n${lines}\n-----END PRIVATE KEY-----`,
  };
}

const MAPPING = { email: 'email', email_verified: 'email_verified', username: 'sub' };

interface ProviderSpec {
  UserPoolId: string;
  ProviderName: string;
  ProviderDetails: Record<string, string>;
  AttributeMapping: Record<string, string>;
}

const providerSpec = (
  UserPoolId: string,
  ProviderName: string,
  ProviderDetails: Record<string, string>,
): ProviderSpec => ({ UserPoolId, ProviderName, ProviderDetails, AttributeMapping: MAPPING });

const googleSpec = (poolId: string, g: GoogleClient) =>
  providerSpec(poolId, GOOGLE, {
    client_id: g.id,
    client_secret: g.secret,
    authorize_scopes: 'openid email',
  });

const appleSpec = (poolId: string, a: AppleClient) =>
  providerSpec(poolId, APPLE, {
    client_id: a.id,
    team_id: a.team,
    key_id: a.keyId,
    private_key: a.key,
    authorize_scopes: 'email',
  });

/** What differs between the provider in AWS and the one wanted. Never includes values. */
function providerDrift(have: any, want: ProviderSpec) {
  const d = have.ProviderDetails ?? {};
  const words = (s: unknown) =>
    String(s ?? '')
      .split(/\s+/)
      .filter(Boolean);
  return [
    ...Object.entries(want.ProviderDetails).filter(([k, v]) => {
      if (k === 'authorize_scopes') return !equal(words(d[k]), words(v));
      // AWS never returns Apple's key, and `key_id` names it.
      if (k === 'private_key') return false;
      // A secret AWS withholds counts as changed, so a new one is never skipped.
      return d[k] !== v;
    }),
    ...(isDeepStrictEqual(have.AttributeMapping, want.AttributeMapping) ? [] : [['mapping']]),
  ].map(([k]) => k);
}

/** The trigger's source without comments and indentation, to fit inline in a template. */
export function linkingCode() {
  const code = readFileSync(new URL('./linking.cjs', import.meta.url), 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('//'))
    .join('\n');
  if (code.length > 4096) throw new Error('linking.cjs is too long for an inline function');
  return code;
}

/** Checks who hears of trigger failures: an email address or an SNS topic in `region`. */
export function checkAlarm(to: string, region: string) {
  if (EMAIL.test(to) || new RegExp(`^arn:aws:sns:${region}:\\d{12}:[\\w-]{1,256}$`).test(to))
    return to;
  throw new Error(`--alarm-to takes an email address or the ARN of an SNS topic in ${region}`);
}

/** Who a deployed template tells of trigger failures. */
const alarmOf = (template: any): string | undefined =>
  template?.Resources?.Alerts?.Properties?.Subscription?.[0]?.Endpoint ??
  template?.Resources?.Alarm?.Properties?.AlarmActions?.[0];

/**
 * The CloudFormation template of the trigger that links sign-ins to existing users, with an
 * alarm for its failures. `alarm` is an email address or an SNS topic to tell.
 */
export function linkingStack(poolArn: string, alarm?: string) {
  const allow = (Action: string[], Resource: unknown) => ({ Effect: 'Allow', Action, Resource });
  const policy = (...Statement: object[]) => ({ Version: '2012-10-17', Statement });
  const arn = (name: string) => ({ 'Fn::GetAtt': [name, 'Arn'] });
  const mail = alarm && !alarm.startsWith('arn:') ? alarm : undefined;
  const metric = { MetricNamespace: 'Zolvery', MetricName: 'LinkingFailures' };
  const sum = (Id: string, Metric: object) => ({
    Id,
    MetricStat: { Metric, Period: 300, Stat: 'Sum' },
    ReturnData: false,
  });
  return {
    AWSTemplateFormatVersion: '2010-09-09',
    Description: 'Links Apple and Google sign-ins to existing Zolvery players',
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
          Code: { ZipFile: linkingCode() },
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
      // Lambda's own error count includes sign-ups the trigger refuses on purpose.
      Failures: {
        Type: 'AWS::Logs::MetricFilter',
        Properties: {
          LogGroupName: { Ref: 'Logs' },
          FilterPattern: FAILURES,
          MetricTransformations: [{ ...metric, MetricValue: '1' }],
        },
      },
      ...(mail
        ? {
            Alerts: {
              Type: 'AWS::SNS::Topic',
              Properties: { Subscription: [{ Protocol: 'email', Endpoint: mail }] },
            },
          }
        : {}),
      Alarm: {
        Type: 'AWS::CloudWatch::Alarm',
        Properties: {
          AlarmName: STACK,
          AlarmDescription: `The Zolvery pre sign-up trigger failed, so players may be unable to sign up. See the logs of stack ${STACK}.`,
          Metrics: [
            sum('failed', { Namespace: metric.MetricNamespace, MetricName: metric.MetricName }),
            sum('throttled', {
              Namespace: 'AWS/Lambda',
              MetricName: 'Throttles',
              Dimensions: [{ Name: 'FunctionName', Value: { Ref: 'Trigger' } }],
            }),
            { Id: 'all', Expression: 'FILL(failed, 0) + FILL(throttled, 0)', ReturnData: true },
          ],
          ComparisonOperator: 'GreaterThanOrEqualToThreshold',
          Threshold: 1,
          EvaluationPeriods: 1,
          TreatMissingData: 'notBreaching',
          ...(alarm ? { AlarmActions: [mail ? { Ref: 'Alerts' } : alarm] } : {}),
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

/** Older fields in which Cognito repeats the verification template. */
const MIRRORS = {
  EmailVerificationMessage: 'EmailMessage',
  EmailVerificationSubject: 'EmailSubject',
};

/**
 * An update that changes only `settings`. Cognito resets whatever an update leaves out,
 * so every other setting is sent back, including ones this script doesn't know.
 */
export function withSettings(pool: any, settings: object) {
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
  Object.assign(update, settings);
  // Cognito doesn't say which wins when the two disagree, so they never do.
  const template = (settings as any).VerificationMessageTemplate;
  if (template)
    for (const [old, now] of Object.entries(MIRRORS))
      if (old in update && template[now]) update[old] = template[now];
  return update;
}

/** Settings other than `changed` that differ between two descriptions of a pool. */
function otherChanges(before: any, after: any, changed: string[]) {
  const skip = [
    ...changed,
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

export function checkDomain(raw: string, flag = '--ses', like = 'zolvery.com') {
  const domain = raw.toLowerCase();
  if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain))
    throw new Error(`${flag} must be a domain like ${like}, got "${raw}"`);
  return domain;
}

/** Checks a sign-in domain of one's own, which sits below a domain with an A record. */
export function checkSignInDomain(raw: string) {
  const domain = checkDomain(raw, '--domain', 'auth.zolvery.com');
  if (domain.split('.').length < 3 || domain.length > 63)
    throw new Error(`--domain must be a subdomain like auth.zolvery.com, got "${raw}"`);
  if (domain.endsWith('.amazoncognito.com'))
    throw new Error('--domain takes a domain you own. The script makes the Cognito one itself.');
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
  type: 'A' | 'CNAME' | 'MX' | 'TXT';
  /** For an A record, the CloudFront host it is an alias of. */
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

/** The public Route 53 zone named exactly `domain`. */
async function zoneOf(aws: Aws, domain: string) {
  const zones = (
    await aws('list-hosted-zones-by-name', { DNSName: domain, MaxItems: '10' }, 'route53')
  ).HostedZones as any[] | undefined;
  return only(
    (zones ?? []).filter((z) => bare(z.Name) === domain && !z.Config?.PrivateZone),
    `public Route 53 zones for ${domain}`,
  );
}

/** The record of this name and type in a zone. */
async function recordAt(aws: Aws, zone: any, name: string, type: string) {
  const page = await aws(
    'list-resource-record-sets',
    { HostedZoneId: zone.Id, StartRecordName: name, StartRecordType: type, MaxItems: '1' },
    'route53',
  );
  const have = page.ResourceRecordSets?.[0];
  return have && bare(have.Name) === name && have.Type === type ? have : undefined;
}

const valuesOf = (have: any): string[] =>
  have.AliasTarget
    ? [have.AliasTarget.DNSName]
    : (have.ResourceRecords ?? []).map((v: any) => v.Value);

/** Adds the records a zone lacks. Refuses to replace one, unless `keeps` leaves it as it is. */
async function addRecords(
  { aws, log, change }: Step,
  zone: any,
  records: DnsRecord[],
  o: { what: string; comment: string; keeps?: (r: DnsRecord) => boolean },
) {
  const missing: DnsRecord[] = [];
  for (const r of records) {
    const have = await recordAt(aws, zone, r.name, r.type);
    if (!have) missing.push(r);
    else {
      const values = valuesOf(have);
      const same = values.length === 1 && bare(values[0]) === bare(r.value);
      if (!same && !o.keeps?.(r))
        throw new Error(
          `${r.name} already has ${r.type} ${values.join(', ') || 'records'}. Leaving it alone.`,
        );
    }
  }
  if (!missing.length) return log(`Exists: ${o.what}`);
  await change(
    `add DNS records ${missing.map((r) => `${r.name} ${r.type}`).join(', ')}`,
    'change-resource-record-sets',
    {
      HostedZoneId: zone.Id,
      ChangeBatch: {
        Comment: o.comment,
        Changes: missing.map((r) => ({
          Action: 'CREATE',
          ResourceRecordSet: {
            Name: r.name,
            Type: r.type,
            ...(r.type === 'A'
              ? {
                  AliasTarget: {
                    HostedZoneId: CLOUDFRONT_ZONE,
                    DNSName: r.value,
                    EvaluateTargetHealth: false,
                  },
                }
              : { TTL: 1800, ResourceRecords: [{ Value: r.value }] }),
          },
        })),
      },
    },
    'route53',
  );
}

/** Changes how an existing pool sends email and checks that nothing else moved. */
async function setEmail(
  { aws, change }: Step,
  pool: any,
  what: string,
  email: object,
  also: Record<string, object> = {},
) {
  await setMail({ aws, change }, pool, what, { EmailConfiguration: email, ...also });
}

async function setMail(
  step: Pick<Step, 'aws' | 'change'>,
  pool: any,
  what: string,
  settings: Record<string, object>,
) {
  const now = (await step.aws('describe-user-pool', { UserPoolId: pool.Id })).UserPool;
  for (const k of ['EmailConfiguration', 'VerificationMessageTemplate'])
    if (!isDeepStrictEqual(now[k], pool[k]))
      throw new Error(`The email settings of pool ${pool.Id} changed meanwhile. Rerun.`);
  await setPool(step, now, what, settings);
}

/** Changes some settings of a pool just read and checks that nothing else moved. */
async function setPool(
  { aws, change }: Pick<Step, 'aws' | 'change'>,
  now: any,
  what: string,
  settings: Record<string, object>,
) {
  if (!(await change(what, 'update-user-pool', withSettings(now, settings)))) return;
  const after = (await aws('describe-user-pool', { UserPoolId: now.Id })).UserPool;
  const keys = Object.keys(settings);
  const lost = keys.filter((k) => !isDeepStrictEqual(after[k] ?? {}, settings[k]));
  if (lost.length || (settings.EmailConfiguration && after.EmailConfigurationFailure))
    throw new Error(
      `Pool ${now.Id} did not take the new ${keys.join(', ')}. ${after.EmailConfigurationFailure ?? ''}`.trim(),
    );
  const moved = otherChanges(
    now,
    after,
    keys.includes('VerificationMessageTemplate') ? [...keys, ...Object.keys(MIRRORS)] : keys,
  );
  if (moved.length)
    throw new Error(
      `Pool ${now.Id} changed ${moved.join(', ')} along with ${keys.join(', ')}. Check it in Cognito.`,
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
    // The branded email belongs with SES, so it goes in the same update.
    const branded = isBranded(pool.VerificationMessageTemplate);
    await setEmail(
      step,
      pool,
      `send the pool's email through Cognito's built-in sender again${branded ? ' with the plain email' : ''}, keeping its other settings`,
      BUILT_IN,
      branded ? { VerificationMessageTemplate: withEmail(pool, PLAIN_EMAIL.EmailMessage) } : {},
    );
    return;
  }

  const { domain, test, confirmed } = ses;
  const want = sesEmail(pool.Arn, domain);
  const switched = isDeepStrictEqual(current, want);
  if (!switched && !isBuiltIn(current))
    throw new Error(`Pool ${pool.Id} has email settings this script didn't make. Leaving them.`);

  const mail: Aws = (command, input) => aws(command, input, 'sesv2');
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
    log('  Add --branded-email in a run of its own for the email with the logo.');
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
  const zone = await zoneOf(aws, domain);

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
  } else
    await addRecords(step, zone, records, {
      what: 'email DNS records',
      comment: 'Zolvery email through Amazon SES',
      // A DMARC policy someone chose stays.
      keeps: (r) => r.name.startsWith('_dmarc.'),
    });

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

const isBranded = (t: any) => String(t?.EmailMessage ?? '').includes(EMAIL_MARK);

/** The pool's verification template with another body, keeping any SMS text. */
const withEmail = (pool: any, EmailMessage: string) => ({
  ...pool.VerificationMessageTemplate,
  ...PLAIN_EMAIL,
  EmailMessage,
});

/** Whether `url` serves a PNG to anyone. */
export async function servesPng(url: string) {
  try {
    const res = await fetch(url, {
      method: 'HEAD',
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });
    return res.ok && (res.headers.get('content-type') ?? '').startsWith('image/png');
  } catch {
    return false;
  }
}

/** Swaps the email that carries codes and touches nothing else. */
async function provisionEmail(
  step: Step,
  pool: any,
  site: string | false,
  served: (url: string) => Promise<boolean>,
) {
  const have = pool.VerificationMessageTemplate ?? {};
  const body = have.EmailMessage ?? pool.EmailVerificationMessage;
  const subject = have.EmailSubject ?? pool.EmailVerificationSubject;
  const ours =
    (have.DefaultEmailOption ?? 'CONFIRM_WITH_CODE') === 'CONFIRM_WITH_CODE' &&
    !have.EmailMessageByLink &&
    subject === SUBJECT &&
    (body === PLAIN_EMAIL.EmailMessage || isBranded(have));
  if (!ours)
    throw new Error(
      `Pool ${pool.Id} has a verification email this script didn't make. Leaving it alone.`,
    );
  if (site && pool.EmailConfiguration?.EmailSendingAccount !== 'DEVELOPER')
    throw new Error('The branded email needs Amazon SES. Switch with --ses first.');
  if (site && pool.LambdaConfig?.CustomMessage)
    throw new Error(
      `Pool ${pool.Id} has a custom message trigger that may replace the email. Leaving it alone.`,
    );

  const name = site ? 'branded' : 'plain';
  const message = site ? brandedEmail(site) : PLAIN_EMAIL.EmailMessage;
  if (body === message) return step.log(`Exists: the pool sends the ${name} email`);
  if (site) {
    const logo = site + EMAIL_LOGO;
    if (!(await served(logo)))
      throw new Error(`${logo} doesn't serve the logo. Deploy this version of the site first.`);
  }
  await setMail(
    step,
    pool,
    `send codes in the ${name} email${site ? ` with the logo from ${site}${EMAIL_LOGO}` : ''}, keeping the other settings of the pool`,
    { VerificationMessageTemplate: withEmail(pool, message) },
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

/**
 * Adds a sign-in domain of one's own to a pool: a certificate, the Cognito domain, and the
 * DNS record that leads to it. Returns false while the certificate is still awaited.
 */
async function provisionDomain(
  step: Step,
  pool: any,
  domain: string,
  apply: boolean,
  sleep: (ms: number) => Promise<void>,
): Promise<boolean> {
  const { aws, log, change } = step;
  if (pool.CustomDomain && pool.CustomDomain !== domain)
    throw new Error(`Pool ${pool.Id} already uses ${pool.CustomDomain}. Leaving it alone.`);
  const describe = async () =>
    (await aws('describe-user-pool-domain', { Domain: domain })).DomainDescription ?? {};
  const have = await describe();
  if (have.UserPoolId && have.UserPoolId !== pool.Id)
    throw new Error(`The domain ${domain} belongs to another pool`);
  if (['FAILED', 'DELETING'].includes(have.Status))
    throw new Error(`The domain ${domain} is ${have.Status}. Fix or remove it in Cognito first.`);

  // Read the zone before writing anything.
  const labels = domain.split('.');
  const parent = labels.slice(1).join('.');
  let zone: any;
  for (let i = 1; !zone && i < labels.length - 1; i++)
    zone = await zoneOf(aws, labels.slice(i).join('.'));
  const outside = (r: DnsRecord) =>
    log(
      `No public Route 53 zone for ${parent}. Add this record at its DNS host:\n  ${r.name} CNAME ${r.value}`,
    );
  const point = (target: string) =>
    zone
      ? addRecords(step, zone, [{ name: domain, type: 'A', value: bare(target) }], {
          what: `DNS record for ${domain}`,
          comment: 'Zolvery sign-in domain',
        })
      : outside({ name: domain, type: 'CNAME', value: bare(target) });

  let target: string | undefined = have.CloudFrontDistribution;
  if (have.UserPoolId) {
    log(`Exists: sign-in domain ${domain} (${have.Status ?? 'unknown'})`);
    if (have.ManagedLoginVersion === 1)
      log(`  ${domain} uses the classic hosted UI. Switch it to managed login in Cognito.`);
  } else {
    if (zone) {
      if (
        !(await recordAt(aws, zone, parent, 'A')) &&
        !(await recordAt(aws, zone, parent, 'CNAME'))
      )
        throw new Error(`Cognito needs an A record for ${parent} before it serves ${domain}.`);
      for (const type of ['A', 'AAAA', 'CNAME']) {
        const taken = await recordAt(aws, zone, domain, type);
        if (taken)
          throw new Error(
            `${domain} already has ${type} ${valuesOf(taken).join(', ')}. Leaving it alone.`,
          );
      }
    }
    const cert = await certificate(step, domain, zone, outside, apply, sleep);
    if (!cert) {
      log(
        `  Waiting: ACM hasn't issued the certificate for ${domain}. Rerun this in a few minutes.`,
      );
      return false;
    }
    const made = await change(
      `create managed login domain ${domain}${pool.Domain ? `, keeping ${pool.Domain}` : ''}`,
      'create-user-pool-domain',
      {
        UserPoolId: pool.Id,
        Domain: domain,
        ManagedLoginVersion: 2,
        CustomDomainConfig: { CertificateArn: cert },
      },
    );
    if (!made) {
      log(`Would: point ${domain} at the new domain in DNS`);
      return true;
    }
    target = made.CloudFrontDomain ?? (await describe()).CloudFrontDistribution;
    log(`  AWS can take up to an hour to bring ${domain} online.`);
  }
  if (!target) throw new Error(`AWS gave no CloudFront address for ${domain}. Rerun shortly.`);
  await point(target);
  return true;
}

/** An issued ACM certificate for `domain`, or null while ACM still checks it. */
async function certificate(
  step: Step,
  domain: string,
  zone: any,
  outside: (r: DnsRecord) => void,
  apply: boolean,
  sleep: (ms: number) => Promise<void>,
): Promise<string | null> {
  const { aws, log, change } = step;
  const wildcard = `*.${domain.split('.').slice(1).join('.')}`;
  const found: any[] = [];
  let NextToken: string | undefined;
  do {
    const page = await aws(
      'list-certificates',
      {
        CertificateStatuses: ['ISSUED', 'PENDING_VALIDATION'],
        MaxItems: 1000,
        ...(NextToken && { NextToken }),
      },
      'acm',
    );
    found.push(...(page.CertificateSummaryList ?? []));
    NextToken = page.NextToken;
  } while (NextToken);
  const names = (c: any): string[] => [c.DomainName, ...(c.SubjectAlternativeNameSummaries ?? [])];
  const issued = found.find(
    (c) => c.Status === 'ISSUED' && names(c).some((n) => n === domain || n === wildcard),
  );
  if (issued) {
    log(`Exists: certificate for ${domain}`);
    return issued.CertificateArn;
  }
  let arn: string | undefined = found.find((c) => c.DomainName === domain)?.CertificateArn;
  if (arn) log(`Exists: certificate request for ${domain}`);
  else {
    const made = await change(
      `request an ACM certificate for ${domain} in ${CERT_REGION}`,
      'request-certificate',
      {
        DomainName: domain,
        ValidationMethod: 'DNS',
        Tags: Object.entries(TAG).map(([Key, Value]) => ({ Key, Value })),
      },
      'acm',
    );
    if (!made) {
      log(`Would: add the DNS record that proves ${domain} is yours`);
      return '<certificate>';
    }
    arn = made.CertificateArn as string;
  }

  let proved = false;
  for (let waited = 0; ; waited += POLL_MS) {
    const c = (await aws('describe-certificate', { CertificateArn: arn }, 'acm')).Certificate;
    if (c.Status === 'ISSUED') return arn;
    if (c.Status !== 'PENDING_VALIDATION')
      throw new Error(
        `The certificate for ${domain} is ${c.Status}. ${c.FailureReason ?? ''}`.trim(),
      );
    const r = c.DomainValidationOptions?.[0]?.ResourceRecord;
    if (r && !proved) {
      proved = true;
      const record: DnsRecord = { name: bare(r.Name), type: 'CNAME', value: bare(r.Value) };
      if (!zone) {
        outside(record);
        return null;
      }
      await addRecords(step, zone, [record], {
        what: `DNS record proving ${domain}`,
        comment: 'Proves the Zolvery sign-in domain to ACM',
      });
      if (apply) log(`Waiting up to ${CERT_MS / 60_000} minutes for ACM to issue the certificate`);
    }
    if (!apply || waited >= CERT_MS) return null;
    await sleep(POLL_MS);
  }
}

/** Reads the linking stack and the trigger attached to a pool, refusing anyone else's. */
async function linking({ aws }: Step, pool: any) {
  const stacks = (command: string, input: object) => aws(command, input, 'cloudformation');
  const describe = async (name = STACK) =>
    (await find(stacks('describe-stacks', { StackName: name }), /does not exist/))?.Stacks?.[0];
  const triggerOf = (s: any): string | undefined =>
    s?.Outputs?.find((x: any) => x.OutputKey === 'Trigger')?.OutputValue;
  const stack = await describe();
  if (String(stack?.StackStatus).endsWith('_IN_PROGRESS'))
    throw new Error(`Stack ${STACK} is busy (${stack.StackStatus}). Rerun when it finishes.`);
  const attached: string | undefined = pool.LambdaConfig?.PreSignUp;
  if (attached && attached !== triggerOf(stack))
    throw new Error(`Pool ${pool.Id} has another pre sign-up trigger. Leaving it alone.`);
  return { stacks, describe, triggerOf, stack, attached };
}

/** Takes the linking trigger off the pool and leaves its stack. */
async function detach(step: Step, pool: any) {
  const { attached } = await linking(step, pool);
  if (!attached) return step.log('The linking trigger is already detached.');
  const now = (await step.aws('describe-user-pool', { UserPoolId: pool.Id })).UserPool;
  const { PreSignUp, ...rest } = now.LambdaConfig ?? {};
  if (PreSignUp !== attached)
    throw new Error(`The pre sign-up trigger of pool ${pool.Id} changed meanwhile. Rerun.`);
  await setPool(step, now, 'detach the linking trigger, keeping the other settings of the pool', {
    LambdaConfig: rest,
  });
}

/** Installs linking, then the providers. A client offers them only after both. */
async function installProviders(
  step: Step,
  pool: any,
  wanted: ProviderSpec[],
  had: string[],
  apply: boolean,
  sleep: (ms: number) => Promise<void>,
  alarm?: string,
) {
  const { aws, log, change } = step;
  const poolId: string = pool.Id;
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
  const have: any[] = [];
  for (const { ProviderName } of wanted) {
    const p = (
      await find(
        aws('describe-identity-provider', { UserPoolId: poolId, ProviderName }),
        /ResourceNotFoundException/,
      )
    )?.IdentityProvider;
    if (p && p.ProviderType !== ProviderName)
      throw new Error(`The provider named ${ProviderName} has type ${p.ProviderType}`);
    have.push(p);
  }
  const found = await linking(step, pool);
  const { stacks, describe, triggerOf, attached } = found;
  let stack = found.stack;
  let template = linkingStack(pool.Arn, alarm);
  const deploy = async (what: string, command: string, done: string) => {
    const body = {
      StackName: STACK,
      TemplateBody: JSON.stringify(template),
      Capabilities: ['CAPABILITY_IAM'],
    };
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
      `create stack ${STACK} with the account linking trigger and its alarm`,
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
    alarm ??= alarmOf(current);
    template = linkingStack(pool.Arn, alarm);
    if (isDeepStrictEqual(current, template)) log(`Exists: stack ${STACK}`);
    else
      await deploy(`update stack ${STACK}`, 'update-stack', 'UPDATE_COMPLETE').catch((e) => {
        if (!/No updates are to be performed/.test(e.message)) throw e;
      });
  }

  log(
    alarm
      ? `Alarm ${STACK} tells ${alarm} when the trigger fails.${alarm.startsWith('arn:') ? '' : ' AWS emails a link to confirm that once.'}`
      : `Alarm ${STACK} tells nobody when the trigger fails. Add --alarm-to <email>.`,
  );

  // The AWS CLI prints dates as text. The API itself uses seconds.
  const at = pool.LastModifiedDate;
  let since = typeof at === 'number' ? at * 1000 : Date.parse(at);
  if (attached) log('Exists: pre sign-up trigger on the pool');
  else {
    const trigger = triggerOf(stack) ?? '<trigger>';
    if (apply && !triggerOf(stack)) throw new Error(`Stack ${STACK} reported no trigger`);
    // The stack took a while, so read the pool again before sending its settings back.
    const now = (await aws('describe-user-pool', { UserPoolId: poolId })).UserPool;
    if (now.LambdaConfig?.PreSignUp)
      throw new Error(`Pool ${poolId} gained a pre sign-up trigger meanwhile. Rerun.`);
    await setPool(
      { aws, change },
      now,
      'attach the linking trigger to the pool, keeping its other settings',
      {
        LambdaConfig: { ...now.LambdaConfig, PreSignUp: trigger },
      },
    );
    since = Number.POSITIVE_INFINITY;
  }

  for (const [n, want] of wanted.entries()) {
    const name = want.ProviderName;
    if (!have[n])
      await change(`create the ${name} identity provider`, 'create-identity-provider', {
        ...want,
        ProviderType: name,
      });
    else {
      const drift = providerDrift(have[n], want);
      if (drift.length)
        await change(
          `update the ${name} identity provider (${drift.join(', ')})`,
          'update-identity-provider',
          want,
        );
      else log(`Exists: ${name} identity provider`);
    }
  }

  // A sign-in before the trigger applies would create a duplicate for good.
  const wait = Math.min(SETTLE_MS, since + SETTLE_MS - Date.now());
  if (wanted.some((w) => !had.includes(w.ProviderName)) && wait > 0) {
    const s = Math.ceil(wait / 1000);
    log(`${apply ? 'Waiting' : 'Would wait'} ${s}s for the trigger to take effect`);
    if (apply) await sleep(wait);
  }
}

export interface Options {
  origins: string[];
  region: string;
  apply: boolean;
  aws: Aws;
  log: (line: string) => void;
  /** Prepares or switches to SES email, or with `false` goes back. Unset keeps it as it is. */
  ses?: SesOptions | false;
  /** Sends codes in the branded email, or with `false` in the plain one. Runs alone. */
  branded?: boolean;
  /** Whether an address serves a PNG. */
  served?: (url: string) => Promise<boolean>;
  /** A sign-in domain of one's own to add, such as `auth.zolvery.com`. Unset keeps it as it is. */
  domain?: string;
  /** Turn a provider on with these credentials, or off with `false`. Unset keeps it as it is. */
  apple?: AppleClient | false;
  google?: GoogleClient | false;
  /** An email address or SNS topic told when the linking trigger fails. Unset keeps it. */
  alarm?: string;
  /** Takes the linking trigger off the pool. Both providers must be off. */
  detach?: boolean;
  sleep?: (ms: number) => Promise<void>;
}

export async function provision(o: Options) {
  const secrets = [
    ...(o.google ? [o.google.secret] : []),
    ...(o.apple
      ? [o.apple.key, pemBody(o.apple.key), ...o.apple.key.split('\n').slice(1, -1)]
      : []),
  ].filter(Boolean);
  if (!secrets.length) return run(o);
  const hide = (s: string) => secrets.reduce((t, x) => t.replaceAll(x, '<hidden>'), s);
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
  ses,
  branded,
  served = servesPng,
  domain: custom,
  apple,
  google,
  alarm,
  detach: detaching,
  sleep = (ms) => new Promise((ok) => setTimeout(ok, ms)),
}: Options) {
  const outside = apple !== undefined || google !== undefined || alarm !== undefined || !!detaching;
  if (alarm !== undefined) checkAlarm(alarm, region);
  if (outside && ses !== undefined)
    throw new Error('Change email settings and sign-in providers in separate runs');
  if (custom !== undefined) {
    custom = checkSignInDomain(custom);
    if (outside || ses !== undefined)
      throw new Error('Add a sign-in domain in a run of its own, without other changes');
  }
  if (!origins.length) throw new Error('Give at least one --origin');
  const sites = origins.map(checkOrigin);
  if (branded !== undefined) {
    if (outside || ses !== undefined || custom !== undefined)
      throw new Error('Change the email template in a run of its own, without other changes');
    if (branded && (sites.length > 1 || !sites[0].startsWith('https:')))
      throw new Error('--branded-email takes exactly one https --origin, which serves the logo');
  }
  const finish = () => {
    log('');
    if (!changes) log('Nothing to change.');
    else if (!apply) log('Dry run. Nothing was changed. Add --yes to apply.');
  };
  const callbacks = sites.map((o) => o + CALLBACK);
  const logouts = sites.map((o) => `${o}/`);
  if (ses) {
    ses = { ...ses, domain: checkDomain(ses.domain) };
    if (ses.test !== undefined && !EMAIL.test(ses.test))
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
    if (branded !== undefined) {
      // Stop here, so this run can't touch the domain or the clients.
      await provisionEmail({ region, aws, log, change }, pool, branded && sites[0], served);
      finish();
      return { changes, env: {} as Record<string, string> };
    }
    if (ses !== undefined) await provisionSes({ region, aws, log, change }, pool, ses);
  } else if (outside) {
    // The address providers need contains the new pool's id.
    throw new Error(
      `No pool named ${POOL} in ${region}. Run without --apple and --google first to create it and see the redirect URI providers need.`,
    );
  } else if (ses !== undefined || custom !== undefined || branded !== undefined) {
    // These changes only ever apply to the pool that holds the accounts.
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
  const newDomain = `${POOL}-${poolId ? poolId.split('_')[1].toLowerCase() : '<id>'}`;
  const hostOf = (d: string) => (d.includes('.') ? d : `${d}.auth.${region}.amazoncognito.com`);
  const redirect = providerRedirect(custom ?? hostOf(domain ?? newDomain));
  if (google && !google.redirects.includes(redirect))
    throw new Error(
      `The --google file lacks the redirect URI ${redirect}. Add it to the OAuth client in Google Cloud, then add it to "redirect_uris" in the saved JSON.`,
    );
  const moved =
    custom !== undefined &&
    (await provisionDomain({ region, aws, log, change }, pool, custom, apply, sleep));
  if (moved && custom) domain = custom;
  else if (domain) log(`Exists: sign-in domain ${domain}`);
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

  // Clients
  const list: { ClientId: string; ClientName: string }[] = poolId
    ? await listAll(aws, 'list-user-pool-clients', 'UserPoolClients', { UserPoolId: poolId })
    : [];
  const describe = async (name: string) => {
    const found = only(
      list.filter((c) => c.ClientName === name),
      `clients named ${name}`,
    )?.ClientId;
    if (!found) return undefined;
    const c = (await aws('describe-user-pool-client', { UserPoolId: id, ClientId: found }))
      .UserPoolClient;
    if (c.ClientSecret) throw new Error(`Client ${name} has a secret, which Zolvery can't use`);
    return { ...c, ClientId: found };
  };
  const web = await describe(CLIENT);
  const social = await describe(SOCIAL_CLIENT);

  // Keep providers enabled by earlier runs.
  const had: string[] = (social?.SupportedIdentityProviders ?? []).filter(
    (p: string) => p !== 'COGNITO',
  );
  let providers = union(had, []);
  const wanted: ProviderSpec[] = [];
  for (const [name, spec] of [
    [APPLE, apple && appleSpec(id, apple)],
    [GOOGLE, google && googleSpec(id, google)],
  ] as const) {
    if (spec) {
      wanted.push(spec);
      providers = union(providers, [name]);
    } else if (spec === false) {
      providers = providers.filter((p) => p !== name);
      log(
        had.includes(name)
          ? `Turning ${name} off. The provider and its users stay${detaching ? '' : ', and so does the linking trigger'}.`
          : `${name} is already off.`,
      );
    }
  }
  // App Store guideline 4.8 asks for an equivalent private login beside Google.
  if (providers.includes(GOOGLE) && !providers.includes(APPLE))
    throw new Error(
      'Google sign-in needs Apple sign-in beside it. Turn Apple on first, or turn both off together.',
    );
  if (detaching && providers.length)
    throw new Error('Turn both providers off with --no-google --no-apple to detach the trigger.');
  if (alarm !== undefined && !wanted.length && (!providers.length || !pool.LambdaConfig?.PreSignUp))
    throw new Error('--alarm-to needs a provider on, or --apple in the same run.');
  if (wanted.length || alarm !== undefined)
    await installProviders({ region, aws, log, change }, pool, wanted, had, apply, sleep, alarm);

  // Keep addresses added by earlier runs.
  const allow = union(union(web?.CallbackURLs, callbacks), social?.CallbackURLs ?? []);
  const leave = union(union(web?.LogoutURLs, logouts), social?.LogoutURLs ?? []);

  async function ensure(name: string, c: any, offers: string[]): Promise<string | undefined> {
    const want = clientSpec(id, allow, leave, name, offers);
    if (!c) {
      const made = await change(
        `create client ${name} for ${allow.join(', ')} with ${offers.join(', ')}`,
        'create-user-pool-client',
        { ...want, GenerateSecret: false },
      );
      return made?.UserPoolClient.ClientId;
    }
    const drift =
      !c.AllowedOAuthFlowsUserPoolClient ||
      !equal(c.SupportedIdentityProviders, offers) ||
      !equal(c.CallbackURLs, want.CallbackURLs) ||
      !equal(c.LogoutURLs, want.LogoutURLs) ||
      !equal(c.AllowedOAuthScopes, want.AllowedOAuthScopes) ||
      !equal(c.AllowedOAuthFlows, want.AllowedOAuthFlows);
    if (drift)
      await change(
        `update client ${name} to allow ${allow.join(', ')} with ${offers.join(', ')}`,
        'update-user-pool-client',
        { ...want, ClientId: c.ClientId },
      );
    else log(`Exists: client ${name} (${c.ClientId})`);
    return c.ClientId;
  }

  // Managed login needs a style for each client.
  const styleOf = async (client?: string) =>
    poolId && client
      ? await find(
          aws('describe-managed-login-branding-by-client', {
            UserPoolId: poolId,
            ClientId: client,
          }),
          /ResourceNotFoundException/,
        )
      : undefined;

  // The first client stays email-only for phone apps that can't open a browser sheet.
  const clientId = await ensure(CLIENT, web, ['COGNITO']);
  const style = await styleOf(clientId);
  if (style) log('Exists: managed login style');
  else
    await change('add the default managed login style', 'create-managed-login-branding', {
      UserPoolId: id,
      ClientId: clientId ?? '<client>',
      UseCognitoProvidedValues: true,
    });

  let socialId: string | undefined;
  if (social || providers.length) {
    socialId = await ensure(SOCIAL_CLIENT, social, ['COGNITO', ...providers]);
    if (await styleOf(socialId)) log(`Exists: managed login style of ${SOCIAL_CLIENT}`);
    else {
      const from = style?.ManagedLoginBranding;
      const custom = from && !from.UseCognitoProvidedValues && from.Settings;
      await change(
        `add ${custom ? `the managed login style of ${CLIENT}` : 'the default managed login style'} to ${SOCIAL_CLIENT}`,
        'create-managed-login-branding',
        {
          UserPoolId: id,
          ClientId: socialId ?? '<client>',
          ...(custom
            ? {
                Settings: from.Settings,
                ...(from.Assets?.length ? { Assets: from.Assets } : {}),
              }
            : { UseCognitoProvidedValues: true }),
        },
      );
    }
  }

  // Only after no client offers a provider.
  if (detaching) await detach({ region, aws, log, change }, pool);

  const env: Record<string, string> = {
    COGNITO_POOL_ID: poolId ?? '<pool>',
    COGNITO_CLIENT_ID: clientId ?? '<client>',
    COGNITO_DOMAIN: `https://${host}`,
  };
  if (providers.length) {
    env.COGNITO_SOCIAL_CLIENT_ID = socialId ?? '<client>';
    env.SIGN_IN_PROVIDERS = [
      ...(providers.includes(APPLE) ? ['apple'] : []),
      ...(providers.includes(GOOGLE) ? ['google'] : []),
    ].join(',');
  }
  finish();
  log('Server settings:');
  for (const [k, v] of Object.entries(env)) log(`  ${k}=${v}`);
  if (poolId) log(`Redirect URI for Apple and Google sign-in: ${redirect}`);
  if (custom && providers.length)
    log(
      'Register that address with each provider before deploying COGNITO_DOMAIN, and keep the old one until sign-in works.',
    );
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
      service === 'acm' ? CERT_REGION : region,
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

/** Reads a credential from a file, or from the SSM parameter of that name. */
export async function credential(aws: Aws, flag: string, from: string): Promise<string> {
  if (!existsSync(from) && /^(\/[\w.-]+){2,}$/.test(from)) {
    const got = await find(
      aws('get-parameter', { Name: from, WithDecryption: true }, 'ssm'),
      /ParameterNotFound/,
    );
    const value = got?.Parameter?.Value;
    if (typeof value !== 'string')
      throw new Error(`The ${flag} file or SSM parameter was not found`);
    return value;
  }
  try {
    return readFileSync(from, 'utf8');
  } catch (e: any) {
    // Not quoting the argument, in case someone passed the secret itself.
    throw new Error(`Could not read the ${flag} file (${e.code ?? 'error'})`);
  }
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
        origin: { type: 'string', multiple: true, default: [] },
        region: { type: 'string', default: 'us-east-2' },
        profile: { type: 'string' },
        domain: { type: 'string' },
        ses: { type: 'string' },
        'test-email': { type: 'string' },
        'delivery-confirmed': { type: 'boolean', default: false },
        'no-ses': { type: 'boolean', default: false },
        'branded-email': { type: 'boolean', default: false },
        'plain-email': { type: 'boolean', default: false },
        apple: { type: 'string' },
        'apple-client': { type: 'string' },
        'apple-team': { type: 'string' },
        'apple-key-id': { type: 'string' },
        'no-apple': { type: 'boolean' },
        google: { type: 'string' },
        'no-google': { type: 'boolean' },
        'alarm-to': { type: 'string' },
        'detach-trigger': { type: 'boolean', default: false },
        yes: { type: 'boolean', default: false },
      },
    });
    for (const p of ['apple', 'google'] as const)
      if (values[p] !== undefined && values[`no-${p}`])
        throw new Error(`Use either --${p} or --no-${p}`);
    const ids = {
      id: values['apple-client'],
      team: values['apple-team'],
      keyId: values['apple-key-id'],
    };
    if (values.apple === undefined && Object.values(ids).some((v) => v !== undefined))
      throw new Error('--apple-client, --apple-team, and --apple-key-id need --apple');
    const test = values['test-email'];
    const confirmed = values['delivery-confirmed'];
    if (values.ses === undefined && (test !== undefined || confirmed))
      throw new Error('--test-email and --delivery-confirmed need --ses <domain>');
    if (values.ses !== undefined && values['no-ses'])
      throw new Error('Use either --ses or --no-ses');
    if (values['branded-email'] && values['plain-email'])
      throw new Error('Use either --branded-email or --plain-email');
    await checkAwsCli();
    const aws = awsCli(values.region, values.profile);
    const apple = values['no-apple']
      ? false
      : values.apple === undefined
        ? undefined
        : appleClient(await credential(aws, '--apple', values.apple), {
            ...ids,
            from: values.apple,
          });
    const google = values['no-google']
      ? false
      : values.google === undefined
        ? undefined
        : googleClient(await credential(aws, '--google', values.google));
    await provision({
      domain: values.domain,
      branded: values['branded-email'] ? true : values['plain-email'] ? false : undefined,
      apple,
      google,
      alarm: values['alarm-to'],
      detach: values['detach-trigger'],
      origins: values.origin,
      region: values.region,
      apply: values.yes,
      aws,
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
    console.error('Domain: --domain auth.example.com');
    console.error(
      'Email: --ses example.com [--test-email you@example.com | --delivery-confirmed], or --no-ses, --branded-email, --plain-email',
    );
    console.error(
      'Sign-in: --apple <key.p8> --apple-client <services id> --apple-team <id> [--apple-key-id <id>], --google <client.json>, --alarm-to <email>, --no-apple, --no-google, --detach-trigger',
    );
    process.exitCode = 1;
  }
}
