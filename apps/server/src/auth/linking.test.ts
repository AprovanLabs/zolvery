import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { REFUSALS } from './cognito';

const source = readFileSync(new URL('./linking.cjs', import.meta.url), 'utf8');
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
const linkedTo = (id: string) =>
  user({}, { identities: JSON.stringify([{ providerName: 'Google', userId: id }]) });

/** Loads the trigger as Lambda does, with a stand-in for the AWS SDK. */
function trigger(users: any[] = [], o: { pageSize?: number; fail?: string } = {}) {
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
        if (op === 'link') return {};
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

it('lets Cognito create a user when no local one has that email', async () => {
  for (const users of [[], [google()], [user({}, { email: 'other@example.com' })]]) {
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
    [user({ UserStatus: 'UNCONFIRMED' }), user({ Username: 'sub-2' })],
    [user(), user({ Username: 'sub-2', UserStatus: 'UNCONFIRMED' })],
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
  }
});
