// Pre sign-up trigger for the players' Cognito pool. `provision.ts` installs this file
// inline in a CloudFormation stack, which allows 4096 characters.
// It keeps one account per email: a first Apple or Google sign-in joins the existing
// user, and a password sign-up can't shadow a user who started with either.
const sdk = require('@aws-sdk/client-cognito-identity-provider');

const client = new sdk.CognitoIdentityProviderClient({ maxAttempts: 2 });
const PROVIDERS = { google: ['Google', 'Google'], signinwithapple: ['SignInWithApple', 'Apple'] };

// `cognito.ts` recognizes the first two. Managed login shows the third as written.
const UNVERIFIED = 'This email address has not been verified';
const CONFLICT = 'This email already has an account that cannot be linked';
const taken = (name) =>
  `An account with this email already exists. Go back and continue with ${name}.`;
const FAILED = 'Sign-up is unavailable right now. Try again in a moment.';

const refuse = (message) => Object.assign(new Error(message), { refused: true });
const attrs = (u) => Object.fromEntries((u.Attributes ?? []).map((a) => [a.Name, a.Value]));
const lower = (s) =>
  String(s ?? '')
    .trim()
    .toLowerCase();
const verified = (a) => lower(a.email_verified) === 'true';
// Local usernames in an email pool are UUIDs. Federated ones are `<provider>_<id>`.
const federated = (u) => u.UserStatus === 'EXTERNAL_PROVIDER' || u.Username.includes('_');
const split = (name) => {
  const at = name.indexOf('_');
  return [lower(name.slice(0, Math.max(at, 0))), name.slice(at + 1)];
};

async function usersWith(UserPoolId, email) {
  const Filter = `email = "${email.replace(/["\\]/g, '\\$&')}"`;
  // Cognito's limit. Skipping the lookup could let a duplicate through.
  if (Filter.length > 256) throw new Error('Email is too long to look up');
  const found = [];
  let PaginationToken;
  do {
    const page = await client.send(
      new sdk.ListUsersCommand({ UserPoolId, Filter, Limit: 60, PaginationToken }),
    );
    for (const u of page.Users ?? []) if (lower(attrs(u).email) === email) found.push(u);
    PaginationToken = page.PaginationToken;
  } while (PaginationToken);
  return found;
}

async function link(UserPoolId, [from, subject], given) {
  const email = lower(given.email);
  // Zolvery accepts only verified emails, and this trigger runs once per outside account.
  if (!email || !verified(given)) throw refuse(UNVERIFIED);
  // Anyone can start a sign-up for any address, and an unconfirmed user owns no account.
  const owners = (await usersWith(UserPoolId, email)).filter((u) => u.UserStatus !== 'UNCONFIRMED');
  if (!owners.length) return;
  const [user] = owners;
  const a = attrs(user);
  const outside = federated(user);
  const [home, homeId] = outside ? split(user.Username) : [];
  if (
    owners.length > 1 ||
    user.Enabled !== true ||
    user.UserStatus !== (outside ? 'EXTERNAL_PROVIDER' : 'CONFIRMED') ||
    (outside && !PROVIDERS[home]) ||
    !verified(a)
  )
    throw refuse(CONFLICT);

  const linked = JSON.parse(a.identities || '[]')
    .filter((i) => lower(i.providerName) === from)
    .map((i) => lower(i.userId));
  if (home === from) linked.push(lower(homeId));
  // Cognito may call the trigger again after a slow answer.
  if (linked.includes(lower(subject))) return;
  // A second account at one provider for one address suggests the address changed hands.
  if (linked.length) throw refuse(CONFLICT);

  const to = (ProviderName, ProviderAttributeValue) =>
    client.send(
      new sdk.AdminLinkProviderForUserCommand({
        UserPoolId,
        DestinationUser: { ProviderName, ProviderAttributeValue },
        SourceUser: {
          ProviderName: PROVIDERS[from][0],
          ProviderAttributeName: 'Cognito_Subject',
          ProviderAttributeValue: subject,
        },
      }),
    );
  try {
    await to('Cognito', user.Username);
  } catch (e) {
    // AWS also describes naming a federated user by its provider.
    if (!outside || !/InvalidParameter|UserNotFound/.test(e.name)) throw e;
    await to(PROVIDERS[home][0], homeId);
  }
  console.log(`Linked a ${PROVIDERS[from][1]} sign-in to an existing user`);
}

exports.handler = async (event) => {
  const { triggerSource, userPoolId, userName = '' } = event;
  const given = event.request?.userAttributes ?? {};
  try {
    if (triggerSource === 'PreSignUp_ExternalProvider') {
      const who = split(userName);
      if (PROVIDERS[who[0]] && who[1]) await link(userPoolId, who, given);
    } else if (triggerSource === 'PreSignUp_SignUp') {
      const email = lower(given.email || (userName.includes('@') ? userName : ''));
      // Cognito itself refuses a second local user.
      const other = email && (await usersWith(userPoolId, email)).find(federated);
      if (other)
        throw refuse(taken(PROVIDERS[split(other.Username)[0]]?.[1] ?? 'your other sign-in'));
    }
  } catch (e) {
    if (e.refused) {
      console.log(`Refused: ${e.message}`);
      throw new Error(e.message);
    }
    // Trigger errors reach the browser, so details stay in the log.
    console.error(`Linking failed: ${e.name}`);
    throw new Error(FAILED);
  }
  return event;
};
