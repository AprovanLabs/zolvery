import { expect, it } from 'vitest';
import { REFUSALS } from './cognito';
import { FAILURES, linkingCode } from './provision';

const source = linkingCode();
const alarms = (line: string) =>
  [...FAILURES.matchAll(/"([^"]+)"/g)].some(([, term]) => line.includes(term));
const POOL = 'us-east-2_Pool1';

function user(over: any = {}, attrs: Record<string, string> = {}) {
  const all = { email: 'ada@example.com', email_verified: 'true', sub: 'sub-1', ...attrs };
  return {
    Username: 'sub-1',
    Enabled: true,
    UserStatus: 'CONFIRMED',
    Attributes: Object.entries(all).map(([Name, Value]) => ({ Name, Value })),
    ...over,
  };
}
const google = (over: any = {}) =>
  user({ Username: 'google_999', UserStatus: 'EXTERNAL_PROVIDER', ...over });
const ids = (providerName: string, userId: string) => ({
  identities: JSON.stringify([{ providerName, userId }]),
});
const apple = (attrs: Record<string, string> = {}) =>
  user({ Username: 'signinwithapple_001.a.1', UserStatus: 'EXTERNAL_PROVIDER' }, attrs);
const linkedTo = (id: string) => user({}, ids('Google', id));

/** Loads the trigger as Lambda does, with a stand-in for the AWS SDK. */
function trigger(users: any[] = [], o: { pageSize?: number; fail?: string; reject?: string } = {}) {
  const calls: { op: string; input: any }[] = [];
  const logs: string[] = [];
  const command = (op: string) =>
    class {
      op = op;
      constructor(public input: any) {}
    };
  const sdk = {
    ListUsersCommand: command('list'),
    AdminLinkProviderForUserCommand: command('link'),
    CognitoIdentityProviderClient: class {
      async send({ op, input }: { op: string; input: any }) {
        calls.push({ op, input });
        if (o.fail === op)
          throw Object.assign(new Error('arn:aws:secret detail'), { name: 'AccessDenied' });
        if (op === 'link') {
          if (input.DestinationUser.ProviderName === o.reject)
            throw Object.assign(new Error('no'), { name: 'InvalidParameterException' });
          return {};
        }
        const from = Number(input.PaginationToken ?? 0);
        const to = from + (o.pageSize ?? 60);
        return {
          Users: users.slice(from, to),
          PaginationToken: to < users.length ? String(to) : undefined,
        };
      }
    },
  };
  const exports: any = {};
  const log = (s: string) => logs.push(s);
  new Function('require', 'exports', 'console', source)(
    (name: string) => {
      expect(name).toBe('@aws-sdk/client-cognito-identity-provider');
      return sdk;
    },
    exports,
    { log, error: log },
  );
  const run = (
    attrs: Record<string, string> = {},
    userName = 'google_1234',
    triggerSource = 'PreSignUp_ExternalProvider',
  ) => {
    const event = {
      triggerSource,
      userPoolId: POOL,
      userName,
      request: { userAttributes: { email: 'ada@example.com', email_verified: 'true', ...attrs } },
      response: { autoConfirmUser: false, autoVerifyEmail: false },
    };
    return exports.handler(structuredClone(event)).then((out: any) => {
      expect(out).toEqual(event);
      return out;
    }) as Promise<any>;
  };
  const links = () => calls.filter((c) => c.op === 'link').map((c) => c.input);
  return { run, calls, links, logs };
}

it.each(['google_1234', 'Google_1234'])('links %s to the one confirmed user', async (name) => {
  const t = trigger([user()]);
  await t.run({ email: 'Ada@Example.com' }, name);
  expect(t.calls[0].input).toMatchObject({ UserPoolId: POOL, Filter: 'email = "ada@example.com"' });
  expect(t.links()).toEqual([
    {
      UserPoolId: POOL,
      DestinationUser: { ProviderName: 'Cognito', ProviderAttributeValue: 'sub-1' },
      SourceUser: {
        ProviderName: 'Google',
        ProviderAttributeName: 'Cognito_Subject',
        ProviderAttributeValue: '1234',
      },
    },
  ]);
  expect(t.logs.join()).not.toMatch(/ada|1234|sub-1/);
});

it('lets Cognito create a user when no one has that email', async () => {
  for (const users of [[], [user({}, { email: 'other@example.com' })]]) {
    const t = trigger(users);
    await t.run();
    expect(t.links()).toEqual([]);
  }
});

it('ignores local users when all of them are unconfirmed', async () => {
  const pending = (Username: string) =>
    user({ Username, UserStatus: 'UNCONFIRMED' }, { email_verified: 'false' });
  for (const users of [[pending('sub-1')], [pending('sub-1'), pending('sub-2')]]) {
    const t = trigger(users, { pageSize: 1 });
    await t.run();
    expect(t.links()).toEqual([]);
  }
});

it('refuses instead of creating a duplicate', async () => {
  const unsafe = [
    [user(), google()],
    [google()],
    [google({ Username: 'facebook_1' })],
    [google({ Username: 'signinwithapple_1', Enabled: false })],
    [apple(ids('Google', '5'))],
    [user({ UserStatus: 'RESET_REQUIRED' })],
    [user({ UserStatus: 'FORCE_CHANGE_PASSWORD' })],
    [user({ Enabled: false })],
    [user({}, { email_verified: 'false' })],
    [user(), user({ Username: 'sub-2' })],
    [linkedTo('5678')],
  ];
  for (const users of unsafe) {
    const t = trigger(users, { pageSize: 1 });
    await expect(t.run()).rejects.toThrow(REFUSALS.unlinked);
    expect(t.links()).toEqual([]);
  }
});

it('accepts a repeated call after linking', async () => {
  const t = trigger([linkedTo('1234')]);
  await t.run();
  expect(t.links()).toEqual([]);
});

it('refuses an email Google has not verified', async () => {
  const t = trigger([user()]);
  await expect(t.run({ email_verified: 'false' })).rejects.toThrow(REFUSALS.unverified);
  await expect(t.run({ email_verified: '' })).rejects.toThrow(REFUSALS.unverified);
  await expect(t.run({ email: '' })).rejects.toThrow(REFUSALS.unverified);
  expect(t.calls).toEqual([]);
});

it('refuses a password sign-up for an email that uses Google', async () => {
  const signUp = (users: any[], attrs: Record<string, string> = {}) =>
    trigger(users).run(
      { email_verified: 'false', ...attrs },
      'ada@example.com',
      'PreSignUp_SignUp',
    );
  await expect(signUp([google()])).rejects.toThrow(/continue with Google/);
  await expect(signUp([google()], { email: '' })).rejects.toThrow(/continue with Google/);
  await expect(signUp([apple()])).rejects.toThrow(/continue with Apple/);
  await signUp([]);
  await signUp([user()]);
});

it('leaves other sign-ups alone', async () => {
  const t = trigger([user(), google()]);
  await t.run({}, 'facebook_1');
  await t.run({}, 'ada@example.com', 'PreSignUp_AdminCreateUser');
  expect(t.calls).toEqual([]);
});

it('escapes the filter and hides internal failures', async () => {
  const t = trigger();
  await t.run({ email: 'a"b\\c@example.com' });
  expect(t.calls[0].input.Filter).toBe('email = "a\\"b\\\\c@example.com"');
  await expect(t.run({ email: `${'a'.repeat(260)}@example.com` })).rejects.toThrow(/unavailable/);
  for (const fail of ['list', 'link']) {
    const f = trigger([user()], { fail });
    await expect(f.run()).rejects.toThrow(/unavailable/);
    expect(f.logs).toEqual(['Linking failed: AccessDenied']);
    expect(alarms(f.logs[0])).toBe(true);
  }
  await expect(t.run({ email_verified: 'false' })).rejects.toThrow(REFUSALS.unverified);
  expect(t.logs.at(-1)).toMatch(/^Refused/);
  expect(alarms(t.logs.at(-1)!)).toBe(false);
});

it('links one provider onto a user of the other', async () => {
  const t = trigger([google(), user({ UserStatus: 'UNCONFIRMED' })]);
  await t.run({}, 'SignInWithApple_001.b.2');
  expect(t.links()[0]).toMatchObject({
    DestinationUser: { ProviderName: 'Cognito', ProviderAttributeValue: 'google_999' },
    SourceUser: { ProviderName: 'SignInWithApple', ProviderAttributeValue: '001.b.2' },
  });
  const both = trigger([linkedTo('5')]);
  await both.run({}, 'signinwithapple_001.b.2');
  expect(both.links()).toHaveLength(1);
  const again = trigger([
    user(
      { Username: 'google_999', UserStatus: 'EXTERNAL_PROVIDER' },
      ids('SignInWithApple', '001.b.2'),
    ),
  ]);
  await again.run({}, 'signinwithapple_001.b.2');
  expect(again.links()).toEqual([]);

  const other = trigger([apple()], { reject: 'Cognito' });
  await other.run();
  expect(other.links()[1].DestinationUser).toEqual({
    ProviderName: 'SignInWithApple',
    ProviderAttributeValue: '001.a.1',
  });
  const local = trigger([user()], { reject: 'Cognito' });
  await expect(local.run()).rejects.toThrow(/unavailable/);
  expect(local.links()).toHaveLength(1);
});
