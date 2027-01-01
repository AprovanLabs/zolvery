import { expect, it } from 'vitest';
import { cognitoConfig } from './cognito';
import { type Aws, CLIENT, clientSpec, type Options, poolSpec, provision } from './provision';

const ID = 'us-east-2_AbC1';
const SITE = 'https://zolvery.com';
const HOST = 'auth.zolvery.com';
const CERT = 'arn:aws:acm:us-east-1:123456789012:certificate/c1';
const FRONT = 'd111111abcdef8.cloudfront.net';

function fake() {
  const { PoolName, ...spec } = poolSpec();
  const db = {
    pool: { ...spec, Id: ID, Name: PoolName, Domain: 'zolvery-players-abc1' } as any,
    domain: {} as any,
    made: undefined as any,
    certs: [] as any[],
    /** Whether ACM issues a certificate once its record exists. */
    issues: true,
    zones: [{ Id: '/hostedzone/Z1', Name: 'zolvery.com.', Config: { PrivateZone: false } }],
    records: [
      { Name: 'zolvery.com.', Type: 'A', ResourceRecords: [{ Value: '192.0.2.1' }] },
    ] as any[],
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
      case 'cognito-idp describe-user-pool-domain':
        return { DomainDescription: db.domain.Domain === i.Domain ? db.domain : {} };
      case 'cognito-idp create-user-pool-domain':
        db.made = i;
        db.pool.CustomDomain = i.Domain;
        db.domain = { ...i, Status: 'CREATING', CloudFrontDistribution: FRONT };
        return { CloudFrontDomain: FRONT, ManagedLoginVersion: 2 };
      case 'cognito-idp list-user-pool-clients':
        return { UserPoolClients: [{ ClientId: 'client1234567890', ClientName: CLIENT }] };
      case 'cognito-idp describe-user-pool-client':
        return { UserPoolClient: clientSpec(ID, [`${SITE}/api/auth/callback`], [`${SITE}/`]) };
      case 'cognito-idp describe-managed-login-branding-by-client':
        return {};
      case 'acm list-certificates':
        return { CertificateSummaryList: db.certs };
      case 'acm request-certificate':
        expect(i).toMatchObject({ DomainName: HOST, ValidationMethod: 'DNS' });
        db.certs.push({ CertificateArn: CERT, DomainName: HOST, Status: 'PENDING_VALIDATION' });
        return { CertificateArn: CERT };
      case 'acm describe-certificate': {
        const c = db.certs[0];
        if (db.issues && db.records.some((r) => r.Name === `_x.${HOST}.`)) c.Status = 'ISSUED';
        const ResourceRecord = {
          Name: `_x.${HOST}.`,
          Type: 'CNAME',
          Value: '_y.acm-validations.aws.',
        };
        return { Certificate: { ...c, DomainValidationOptions: [{ ResourceRecord }] } };
      }
      case 'route53 list-hosted-zones-by-name':
        return { HostedZones: db.zones };
      case 'route53 list-resource-record-sets': {
        const hit = db.records.find(
          (r) => r.Name === `${i.StartRecordName}.` && r.Type === i.StartRecordType,
        );
        return { ResourceRecordSets: hit ? [hit] : [] };
      }
      case 'route53 change-resource-record-sets':
        for (const c of i.ChangeBatch.Changes) {
          expect(c.Action).toBe('CREATE');
          db.records.push({ ...c.ResourceRecordSet, Name: `${c.ResourceRecordSet.Name}.` });
        }
        return {};
    }
    throw new Error(`Unexpected ${service} ${cmd}`);
  };
  const run = (o: Partial<Options> = {}) => {
    out.length = 0;
    return provision({
      origins: [SITE],
      region: 'us-east-2',
      apply: true,
      aws,
      log: (l) => out.push(l),
      sleep: async () => {},
      domain: HOST,
      ...o,
    });
  };
  return { db, writes, out, run };
}

it('adds a custom sign-in domain once and keeps it on later runs', async () => {
  const f = fake();
  const dry = await f.run({ apply: false });
  expect(f.writes).toEqual([]);
  expect(dry.changes).toBe(2);
  expect(dry.env.COGNITO_DOMAIN).toBe(`https://${HOST}`);

  const { env } = await f.run();
  expect(cognitoConfig(env)?.domain).toBe(`https://${HOST}`);
  expect(f.writes).toEqual([
    'request-certificate',
    'change-resource-record-sets',
    'create-user-pool-domain',
    'change-resource-record-sets',
  ]);
  expect(f.db.made).toEqual({
    UserPoolId: ID,
    Domain: HOST,
    ManagedLoginVersion: 2,
    CustomDomainConfig: { CertificateArn: CERT },
  });
  expect(f.db.records.at(-1).AliasTarget).toEqual({
    HostedZoneId: 'Z2FDTNDATAQYW2',
    DNSName: FRONT,
    EvaluateTargetHealth: false,
  });
  expect(f.out.join('\n')).toContain(`https://${HOST}/oauth2/idpresponse`);

  expect((await f.run()).changes).toBe(0);
  expect((await f.run({ domain: undefined })).env.COGNITO_DOMAIN).toBe(`https://${HOST}`);
  // A run cut short before the last record finishes it.
  f.db.records.pop();
  expect((await f.run()).changes).toBe(1);
});

it('reuses an issued wildcard certificate', async () => {
  const f = fake();
  f.db.certs.push({ CertificateArn: CERT, DomainName: '*.zolvery.com', Status: 'ISSUED' });
  await f.run();
  expect(f.writes).toEqual(['create-user-pool-domain', 'change-resource-record-sets']);
});

it('waits for a certificate and resumes', async () => {
  const f = fake();
  f.db.issues = false;
  const { env } = await f.run();
  expect(env.COGNITO_DOMAIN).toContain('.amazoncognito.com');
  expect(f.out.join('\n')).toContain('Rerun this in a few minutes');
  expect(f.out.join('\n')).toContain(`https://${HOST}/oauth2/idpresponse`);
  expect((await f.run({ apply: false })).changes).toBe(0);
  f.db.issues = true;
  expect((await f.run()).env.COGNITO_DOMAIN).toBe(`https://${HOST}`);
  expect(f.writes.filter((w) => w === 'request-certificate')).toHaveLength(1);
});

it('prints the records to add without a Route 53 zone', async () => {
  const f = fake();
  f.db.zones = [];
  await f.run();
  expect(f.out.join('\n')).toContain(`_x.${HOST} CNAME _y.acm-validations.aws`);
  f.db.certs[0].Status = 'ISSUED';
  await f.run();
  expect(f.out.join('\n')).toContain(`${HOST} CNAME ${FRONT}`);
});

it('refuses what it should leave alone', async () => {
  const f = fake();
  for (const domain of ['zolvery.com', 'https://auth.zolvery.com', 'a.auth.x.amazoncognito.com'])
    await expect(f.run({ domain })).rejects.toThrow('--domain');
  await expect(f.run({ ses: false })).rejects.toThrow('run of its own');
  f.db.records.push({ Name: `${HOST}.`, Type: 'CNAME', ResourceRecords: [{ Value: 'x.test' }] });
  await expect(f.run()).rejects.toThrow('already has CNAME');
  f.db.records = [];
  await expect(f.run()).rejects.toThrow('A record for zolvery.com');
  f.db.domain = { Domain: HOST, UserPoolId: 'other' };
  await expect(f.run()).rejects.toThrow('another pool');
  f.db.pool.CustomDomain = 'login.zolvery.com';
  await expect(f.run()).rejects.toThrow('login.zolvery.com');
  f.db.pool = undefined;
  await expect(f.run()).rejects.toThrow('No pool');
  expect(f.writes).toEqual([]);
});
