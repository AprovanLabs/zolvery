import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { APP_ICONS, APP_PAGES } from 'zolvery/platform';
import {
  type Aws,
  brandedEmail,
  CLIENT,
  clientSpec,
  EMAIL_LIMIT,
  EMAIL_LOGO,
  type Options,
  POOL,
  poolSpec,
  provision,
  type SesOptions,
  withSettings,
} from './provision';

const REGION = 'eu-west-1';
const ID = `${REGION}_AbC1`;
const SITE = 'https://zolvery.com';
const BUILT_IN = { EmailSendingAccount: 'COGNITO_DEFAULT' };
const SES = {
  EmailSendingAccount: 'DEVELOPER',
  SourceArn: `arn:aws:ses:${REGION}:123456789012:identity/zolvery.com`,
  From: 'Zolvery <no-reply@zolvery.com>',
};

/** A pool as AWS describes it, with the fields it fills in by itself. */
function described() {
  const { PoolName, ...spec } = poolSpec();
  return {
    ...spec,
    Id: ID,
    Name: PoolName,
    Arn: `arn:aws:cognito-idp:${REGION}:123456789012:userpool/${ID}`,
    Domain: 'zolvery-players-abc1',
    CreationDate: '2026-12-30T15:36:21Z',
    LastModifiedDate: '2026-12-30T15:36:21Z',
    EstimatedNumberOfUsers: 2,
    SchemaAttributes: [{ Name: 'email' }],
    LambdaConfig: {},
    EmailVerificationSubject: 'Your Zolvery code',
    EmailVerificationMessage: spec.VerificationMessageTemplate.EmailMessage,
    AdminCreateUserConfig: { AllowAdminCreateUserOnly: false, UnusedAccountValidityDays: 7 },
    EmailConfiguration: BUILT_IN,
    AcrConfiguration: { Level1: { AcrValue: 'urn:cognito:loa:1' } },
  };
}

function fake() {
  const db = {
    pool: described() as any,
    account: {
      ProductionAccessEnabled: false,
      SendingEnabled: true,
      EnforcementStatus: 'HEALTHY',
      SuppressionAttributes: { SuppressedReasons: ['BOUNCE', 'COMPLAINT'] },
    } as any,
    identity: undefined as any,
    zones: [{ Id: '/hostedzone/Z1', Name: 'zolvery.com.', Config: { PrivateZone: false } }],
    records: [{ Name: 'zolvery.com.', Type: 'A', ResourceRecords: [{ Value: '192.0.2.1' }] }],
    delivered: 0,
    update: undefined as any,
    /** What AWS does to the pool beyond the update. */
    tamper: (_: any) => {},
  };
  const writes: string[] = [];
  const out: string[] = [];
  const aws: Aws = async (cmd, i: any, service = 'cognito-idp') => {
    if (!/^(list|describe|get)-/.test(cmd)) writes.push(cmd);
    switch (`${service} ${cmd}`) {
      case 'cognito-idp list-user-pools':
        return { UserPools: db.pool ? [db.pool] : [] };
      case 'cognito-idp describe-user-pool':
        return { UserPool: structuredClone(db.pool) };
      case 'cognito-idp list-user-pool-clients':
        return { UserPoolClients: [{ ClientId: 'c1', ClientName: CLIENT }] };
      case 'cognito-idp describe-user-pool-client':
        return {
          UserPoolClient: clientSpec(ID, [`${SITE}/api/auth/callback`], [`${SITE}/`]),
        };
      case 'cognito-idp describe-managed-login-branding-by-client':
        return {};
      case 'cognito-idp update-user-pool': {
        db.update = i;
        const { UserPoolId, ...rest } = i;
        // Cognito drops what an update leaves out.
        const kept = Object.fromEntries(
          Object.entries(db.pool).filter(([k]) => !(k in withSettings(db.pool, {}))),
        );
        db.pool = { ...kept, ...rest, LastModifiedDate: '2027-01-01T00:00:00Z' };
        // Cognito repeats the template in its older fields.
        const t = rest.VerificationMessageTemplate;
        if (t?.EmailMessage) {
          if (rest.EmailVerificationMessage && rest.EmailVerificationMessage !== t.EmailMessage)
            throw new Error('InvalidParameterException: conflicting messages');
          db.pool.EmailVerificationMessage = t.EmailMessage;
          db.pool.EmailVerificationSubject = t.EmailSubject;
        }
        db.tamper(db.pool);
        return {};
      }
      case 'sesv2 get-account':
        return db.account;
      case 'sesv2 get-email-identity':
        if (!db.identity) throw new Error('An error occurred (NotFoundException)');
        return structuredClone(db.identity);
      case 'sesv2 create-email-identity':
        db.identity = {
          VerifiedForSendingStatus: false,
          DkimAttributes: {
            Status: 'PENDING',
            Tokens: ['a1', 'b2', 'c3'],
            SigningAttributesOrigin: 'AWS_SES',
            SigningHostedZone: 'dkim.amazonses.com',
          },
          Tags: i.Tags,
        };
        return structuredClone(db.identity);
      case 'sesv2 put-email-identity-mail-from-attributes':
        db.identity.MailFromAttributes = {
          MailFromDomain: i.MailFromDomain,
          MailFromDomainStatus: 'PENDING',
        };
        return {};
      case 'sesv2 send-email':
        expect(i.FromEmailAddress).toBe(SES.From);
        return { MessageId: 'm1' };
      case 'route53 list-hosted-zones-by-name':
        return { HostedZones: db.zones };
      case 'route53 list-resource-record-sets': {
        const hit = db.records.find(
          (r) => r.Name === `${i.StartRecordName}.` && r.Type === i.StartRecordType,
        );
        return { ResourceRecordSets: [hit ?? db.records[0]] };
      }
      case 'route53 change-resource-record-sets':
        for (const c of i.ChangeBatch.Changes) {
          expect(c.Action).toBe('CREATE');
          db.records.push({ ...c.ResourceRecordSet, Name: `${c.ResourceRecordSet.Name}.` });
        }
        return {};
      case 'cloudwatch get-metric-statistics':
        expect(i).toMatchObject({ Namespace: 'AWS/SES', MetricName: 'Delivery' });
        return { Datapoints: db.delivered ? [{ Sum: db.delivered }] : [] };
    }
    throw new Error(`Unexpected ${service} ${cmd}`);
  };
  const run = (ses: Partial<SesOptions> | false | undefined, apply = true) => {
    out.length = 0;
    return provision({
      origins: [SITE],
      region: REGION,
      apply,
      aws,
      log: (l) => out.push(l),
      ses: ses && { domain: 'zolvery.com', ...ses },
    });
  };
  const verify = () => {
    db.identity.VerifiedForSendingStatus = true;
    db.identity.DkimAttributes.Status = 'SUCCESS';
    db.identity.MailFromAttributes.MailFromDomainStatus = 'SUCCESS';
  };
  const email = (branded: boolean, apply = true, more: Partial<Options> = {}) => {
    out.length = 0;
    return provision({
      origins: [SITE],
      region: REGION,
      apply,
      aws,
      log: (l) => out.push(l),
      branded,
      served: async () => true,
      ...more,
    });
  };
  return { db, writes, out, run, verify, email };
}

async function ready() {
  const f = fake();
  await f.run({});
  f.verify();
  f.db.account.ProductionAccessEnabled = true;
  f.db.delivered = 1;
  f.writes.length = 0;
  return f;
}

it('prepares the identity and its DNS once, leaving the pool alone', async () => {
  const f = fake();
  expect((await f.run({}, false)).changes).toBe(3);
  expect(f.writes).toEqual([]);

  await f.run({});
  expect(f.writes).toEqual([
    'create-email-identity',
    'change-resource-record-sets',
    'put-email-identity-mail-from-attributes',
  ]);
  const records = f.db.records
    .slice(1)
    .map((r) => `${r.Name} ${r.Type} ${r.ResourceRecords[0].Value}`);
  expect(records).toEqual([
    'a1._domainkey.zolvery.com. CNAME a1.dkim.amazonses.com',
    'b2._domainkey.zolvery.com. CNAME b2.dkim.amazonses.com',
    'c3._domainkey.zolvery.com. CNAME c3.dkim.amazonses.com',
    `mail.zolvery.com. MX 10 feedback-smtp.${REGION}.amazonses.com`,
    'mail.zolvery.com. TXT "v=spf1 include:amazonses.com ~all"',
    '_dmarc.zolvery.com. TXT "v=DMARC1; p=none;"',
  ]);
  expect(f.out.join('\n')).toContain('put-account-details');

  f.verify();
  f.db.account.ProductionAccessEnabled = true;
  f.db.delivered = 5;
  expect((await f.run({})).changes).toBe(0);
  expect(f.out.join('\n')).toContain('--delivery-confirmed');
  expect(f.db.pool.EmailConfiguration).toEqual(BUILT_IN);
});

it('never overwrites DNS and prints records when there is no zone', async () => {
  const f = fake();
  const txt = (name: string, Value: string) => ({
    Name: name,
    Type: 'TXT',
    ResourceRecords: [{ Value }],
  });
  f.db.records.push(txt('_dmarc.zolvery.com.', '"v=DMARC1; p=reject;"'));
  await f.run({});
  expect(f.db.records.filter((r) => r.Name.startsWith('_dmarc'))).toHaveLength(1);

  const g = fake();
  g.db.records.push(txt('mail.zolvery.com.', '"v=spf1 -all"'));
  await expect(g.run({})).rejects.toThrow(/mail.zolvery.com already has TXT/);
  expect(g.writes).not.toContain('change-resource-record-sets');

  const h = fake();
  h.db.zones = [{ Id: 'Z2', Name: 'zolvery.com.', Config: { PrivateZone: true } }];
  await h.run({});
  expect(h.writes).not.toContain('change-resource-record-sets');
  expect(h.out.join('\n')).toContain('a1._domainkey.zolvery.com CNAME a1.dkim.amazonses.com');
});

it('sends a test email once the domain is verified', async () => {
  const f = fake();
  await f.run({});
  await expect(f.run({ test: 'me@example.com' })).rejects.toThrow(/verified/);
  f.verify();
  await f.run({ test: 'me@example.com' }, false);
  expect(f.writes).not.toContain('send-email');
  await f.run({ test: 'me@example.com' });
  expect(f.writes.at(-1)).toBe('send-email');
  await expect(f.run({ test: 'nobody' })).rejects.toThrow(/--test-email/);
  await expect(f.run({ test: 'me@example.com', confirmed: true })).rejects.toThrow(/later run/);
});

it('switches only with production access, a verified domain, and a delivery', async () => {
  const cases: [(f: Awaited<ReturnType<typeof ready>>) => void, RegExp][] = [
    [
      (f) => {
        f.db.account.ProductionAccessEnabled = false;
        f.db.account.Details = { ReviewDetails: { Status: 'PENDING', CaseId: '42' } };
      },
      /no production access.*PENDING, case 42/,
    ],
    [(f) => (f.db.identity.VerifiedForSendingStatus = false), /verified zolvery.com/],
    [(f) => (f.db.identity = undefined), /no identity/],
    [(f) => (f.db.identity.MailFromAttributes.MailFromDomainStatus = 'FAILED'), /FAILED/],
    [(f) => (f.db.account.SendingEnabled = false), /turned off/],
    [(f) => (f.db.account.EnforcementStatus = 'PROBATION'), /PROBATION/],
    [(f) => (f.db.account.SuppressionAttributes = {}), /suppression/],
    [(f) => (f.db.delivered = 0), /no delivered email/],
  ];
  for (const [spoil, why] of cases) {
    const f = await ready();
    spoil(f);
    await expect(f.run({ confirmed: true })).rejects.toThrow(why);
    expect(f.writes).toEqual([]);
  }
});

it('switches the same pool in place, keeps its other settings, and switches back', async () => {
  const f = await ready();
  const before = structuredClone(f.db.pool);
  expect((await f.run({ confirmed: true }, false)).changes).toBe(1);
  expect(f.writes).toEqual([]);

  const { env } = await f.run({ confirmed: true });
  expect(f.writes).toEqual(['update-user-pool']);
  expect(env.COGNITO_POOL_ID).toBe(ID);
  expect(f.db.update).toMatchObject({
    UserPoolId: ID,
    DeletionProtection: 'ACTIVE',
    AutoVerifiedAttributes: ['email'],
    UserPoolTags: before.UserPoolTags,
    EmailConfiguration: SES,
  });
  for (const k of ['Id', 'Name', 'Arn', 'Domain', 'UsernameAttributes', 'AcrConfiguration'])
    expect(f.db.update).not.toHaveProperty(k);
  expect(f.db.pool).toEqual({
    ...before,
    EmailConfiguration: SES,
    LastModifiedDate: '2027-01-01T00:00:00Z',
  });

  f.db.delivered = 0;
  expect((await f.run({ confirmed: true })).changes).toBe(0);
  expect((await f.run({})).changes).toBe(0);
  expect((await f.run(undefined)).changes).toBe(0);
  expect(f.db.pool.EmailConfiguration).toEqual(SES);

  await f.run(false);
  expect(f.db.pool.EmailConfiguration).toEqual(BUILT_IN);
  expect((await f.run(false)).changes).toBe(0);
});

it('reports settings that changed along with email', async () => {
  const f = await ready();
  f.db.tamper = (p) => delete p.AccountRecoverySetting;
  await expect(f.run({ confirmed: true })).rejects.toThrow(/AccountRecoverySetting/);
});

it('writes a branded email within Cognito limits', () => {
  const html = brandedEmail(SITE);
  // The code that replaces the placeholder is no longer than it.
  expect(html.length).toBeLessThanOrEqual(EMAIL_LIMIT);
  expect(html).toMatch(
    /^[\p{L}\p{M}\p{S}\p{N}\p{P} \t\n]*\{####\}[\p{L}\p{M}\p{S}\p{N}\p{P} \t\n]*$/u,
  );
  expect(html).toMatch(/^[\x20-\x7e\n]+$/);
  expect(html.split('{####}')).toHaveLength(2);
  // Cognito sends the body unencoded, where mail limits a line to 998 characters.
  for (const line of html.split('\n')) expect(line.length).toBeLessThan(900);
  expect(EMAIL_LOGO).toBe(APP_ICONS.small);
  expect(html).toContain(`src="${SITE}${APP_ICONS.small}"`);
  expect(html).toContain(`href="${SITE}${APP_PAGES.support}"`);
  expect(html).not.toMatch(/<script|url\(|@import/);
});

it('applies the branded email alone, keeps other settings, and undoes it', async () => {
  const f = fake();
  Object.assign(f.db.pool, {
    EmailConfiguration: SES,
    LambdaConfig: { PreSignUp: 'arn:trigger' },
    IssuerConfiguration: { Type: 'ORIGINAL' },
  });
  f.db.pool.VerificationMessageTemplate.SmsMessage = 'Code {####}';
  const before = structuredClone(f.db.pool);

  expect((await f.email(true, false)).changes).toBe(1);
  expect(f.writes).toEqual([]);
  expect(f.out.join('\n')).toContain('Dry run');

  await f.email(true);
  expect(f.writes).toEqual(['update-user-pool']);
  const html = brandedEmail(SITE);
  expect(f.db.pool).toEqual({
    ...before,
    VerificationMessageTemplate: { ...before.VerificationMessageTemplate, EmailMessage: html },
    EmailVerificationMessage: html,
    LastModifiedDate: '2027-01-01T00:00:00Z',
  });
  expect((await f.email(true)).changes).toBe(0);
  expect((await f.run(undefined)).changes).toBe(0);
  expect(f.db.pool.EmailVerificationMessage).toBe(html);

  // An earlier version of the branded email is replaced.
  f.db.pool.VerificationMessageTemplate.EmailMessage = html.replace('Zolvery', 'Old');
  f.db.pool.EmailVerificationMessage = f.db.pool.VerificationMessageTemplate.EmailMessage;
  expect((await f.email(true)).changes).toBe(1);

  await f.email(false);
  expect(f.db.pool).toEqual({ ...before, LastModifiedDate: '2027-01-01T00:00:00Z' });
  expect((await f.email(false)).changes).toBe(0);

  await f.email(true);
  await f.run(false);
  expect(f.db.pool).toEqual({
    ...before,
    EmailConfiguration: BUILT_IN,
    LastModifiedDate: '2027-01-01T00:00:00Z',
  });
});

it('refuses to apply the branded email unsafely', async () => {
  const f = fake();
  await expect(f.email(true)).rejects.toThrow(/needs Amazon SES/);
  f.db.pool.EmailConfiguration = SES;
  await expect(f.email(true, true, { served: async () => false })).rejects.toThrow(/logo/);
  await expect(f.email(true, true, { ses: false })).rejects.toThrow(/run of its own/);
  await expect(f.email(true, true, { origins: [SITE, 'https://b.example'] })).rejects.toThrow(
    /exactly one/,
  );
  await expect(f.email(true, true, { origins: ['http://localhost:5173'] })).rejects.toThrow(
    /https/,
  );
  f.db.pool.LambdaConfig = { CustomMessage: 'arn:other' };
  await expect(f.email(true)).rejects.toThrow(/custom message/);
  f.db.pool.LambdaConfig = {};
  const mine = f.db.pool.VerificationMessageTemplate;
  for (const other of [
    { ...mine, EmailMessage: 'Someone else wrote {####}' },
    { ...mine, EmailSubject: 'Hello' },
    { DefaultEmailOption: 'CONFIRM_WITH_LINK', EmailMessageByLink: '{##Go##}' },
  ]) {
    f.db.pool.VerificationMessageTemplate = other;
    await expect(f.email(true)).rejects.toThrow(/didn't make/);
    await expect(f.email(false)).rejects.toThrow(/didn't make/);
  }
  f.db.pool.VerificationMessageTemplate = mine;
  expect(f.writes).toEqual([]);

  f.db.tamper = (p) => {
    p.EmailConfiguration = BUILT_IN;
  };
  await expect(f.email(true)).rejects.toThrow(/EmailConfiguration/);
  f.db.pool = undefined;
  await expect(f.email(true)).rejects.toThrow(POOL);
});

it('keeps settings it does not know and custom level names', () => {
  const update = withSettings(
    {
      ...described(),
      SomethingNew: 1,
      AcrConfiguration: {
        Level1: { AcrValue: 'urn:cognito:loa:1' },
        Level2: { AcrValue: 'urn:mine' },
      },
    },
    { EmailConfiguration: SES },
  );
  expect(update.SomethingNew).toBe(1);
  expect(update.AcrConfiguration).toEqual({ Level2: { AcrValue: 'urn:mine' } });
});

it('never creates a pool and leaves foreign email settings alone', async () => {
  const f = fake();
  await expect(f.run({ domain: 'https://zolvery.com' })).rejects.toThrow(/--ses/);
  f.db.pool.EmailConfiguration = { ...SES, From: 'other@zolvery.com' };
  await expect(f.run({})).rejects.toThrow(/didn't make/);
  await expect(f.run(false)).rejects.toThrow(/didn't make/);
  f.db.pool = undefined;
  await expect(f.run({})).rejects.toThrow(POOL);
  await expect(f.run(false)).rejects.toThrow(POOL);
  expect(f.writes).toEqual([]);
});

it.skipIf(process.platform === 'win32')(
  'reads the email flags and calls the right AWS service',
  () => {
    const bin = mkdtempSync(join(tmpdir(), 'provision-ses-'));
    const script = fileURLToPath(new URL('./provision.ts', import.meta.url));
    const pool = JSON.stringify(described());
    writeFileSync(
      join(bin, 'aws'),
      `#!/bin/sh
case "$1 $2" in
  --version*) echo 'aws-cli/2.31.0' ;;
  'cognito-idp list-user-pools') echo '{"UserPools":[${pool}]}' ;;
  'cognito-idp describe-user-pool') echo '{"UserPool":${pool}}' ;;
  'sesv2 get-account') echo '{"ProductionAccessEnabled":false}' ;;
  'sesv2 get-email-identity') echo 'An error occurred (NotFoundException)' >&2; exit 254 ;;
  *) echo "unexpected $1 $2" >&2; exit 1 ;;
esac
`,
      { mode: 0o755 },
    );
    const run = (...args: string[]) =>
      spawnSync(process.execPath, [script, '--origin', SITE, ...args], {
        env: { PATH: bin },
        encoding: 'utf8',
      }).stderr;
    try {
      expect(run('--ses', 'zolvery.com', '--delivery-confirmed', '--yes')).toContain(
        'no production access',
      );
      expect(run('--ses', 'zolvery.com', '--test-email', 'me@example.com')).toContain(
        "hasn't verified zolvery.com",
      );
      expect(run('--delivery-confirmed')).toContain('need --ses');
      expect(run('--ses', 'zolvery.com', '--no-ses')).toContain('either --ses or --no-ses');
      expect(run('--branded-email')).toContain('needs Amazon SES');
      expect(run('--plain-email')).toBe('');
      expect(run('--branded-email', '--plain-email')).toContain('either --branded-email');
      expect(run('--no-ses')).toContain('unexpected cognito-idp list-user-pool-clients');
    } finally {
      rmSync(bin, { recursive: true, force: true });
    }
  },
  30_000,
);
