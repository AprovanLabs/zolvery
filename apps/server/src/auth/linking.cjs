// Pre sign-up trigger for the players' Cognito pool. `provision.ts --google` installs this
// file inline in a CloudFormation stack, where Lambda loads it as CommonJS.
// It keeps one account per email: a first Google sign-in joins the existing password
// user, and a password sign-up can't shadow a user who started with Google.
const sdk = require('@aws-sdk/client-cognito-identity-provider');

const client = new sdk.CognitoIdentityProviderClient({ maxAttempts: 2 });

// `cognito.ts` recognizes the first two. Managed login shows the third as written.
const UNVERIFIED = 'Google has not verified this email address';
const CONFLICT = 'This email already has an account that cannot be linked to Google';
const TAKEN = 'An account with this email already exists. Go back and continue with Google.';
const FAILED = 'Sign-up is unavailable right now. Try again in a moment.';

const refuse = (message) => Object.assign(new Error(message), { refused: true });
const attrs = (u) => Object.fromEntries((u.Attributes ?? []).map((a) => [a.Name, a.Value]));
const verified = (a) => String(a.email_verified).toLowerCase() === 'true';
const lower = (s) =>
  String(s ?? '')
    .trim()
    .toLowerCase();
// Local usernames in an email pool are UUIDs. Federated ones are `<provider>_<id>`.
const federated = (u) => u.UserStatus === 'EXTERNAL_PROVIDER' || u.Username.includes('_');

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

async function link(UserPoolId, subject, given) {
  const email = lower(given.email);
  // Zolvery accepts only verified emails, and this trigger runs once per Google account.
  if (!email || !verified(given)) throw refuse(UNVERIFIED);
  const local = (await usersWith(UserPoolId, email)).filter((u) => !federated(u));
  // Anyone can start a sign-up for any address, and an unconfirmed user owns no account.
  if (local.every((u) => u.UserStatus === 'UNCONFIRMED')) return;
  const [user] = local;
  const a = attrs(user);
  if (local.length > 1 || user.Enabled !== true || user.UserStatus !== 'CONFIRMED' || !verified(a))
    throw refuse(CONFLICT);

  const linked = JSON.parse(a.identities || '[]')
    .filter((i) => lower(i.providerName) === 'google')
    .map((i) => lower(i.userId));
  // Cognito may call the trigger again after a slow answer.
  if (linked.includes(lower(subject))) return;
  // A second Google account for one address suggests the address changed hands.
  if (linked.length) throw refuse(CONFLICT);

  await client.send(
    new sdk.AdminLinkProviderForUserCommand({
      UserPoolId,
      DestinationUser: { ProviderName: 'Cognito', ProviderAttributeValue: user.Username },
      SourceUser: {
        ProviderName: 'Google',
        ProviderAttributeName: 'Cognito_Subject',
        ProviderAttributeValue: subject,
      },
    }),
  );
  console.log('Linked a Google sign-in to an existing user');
}

exports.handler = async (event) => {
  const { triggerSource, userPoolId, userName = '' } = event;
  const given = event.request?.userAttributes ?? {};
  try {
    if (triggerSource === 'PreSignUp_ExternalProvider') {
      // Case-insensitive pools lowercase the prefix.
      const google = /^google_(.+)$/i.exec(userName);
      if (google) await link(userPoolId, google[1], given);
    } else if (triggerSource === 'PreSignUp_SignUp') {
      const email = lower(given.email || (userName.includes('@') ? userName : ''));
      // Cognito itself refuses a second local user.
      if (email && (await usersWith(userPoolId, email)).some(federated)) throw refuse(TAKEN);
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
