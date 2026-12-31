# Accounts

## Set up sign-in

The setup script needs Node 24.2 or later and AWS CLI v2 with credentials that can manage Cognito user pools. It exits with an error on an older Node or AWS CLI, and when it can't read from AWS, including on a dry run.

```sh
node apps/server/src/auth/provision.ts --origin https://zolvery.com        # dry run
node apps/server/src/auth/provision.ts --origin https://zolvery.com --yes  # apply
```

`--region` defaults to `us-east-2`, and `--profile` picks an AWS CLI profile. It creates the `zolvery-players` pool, its managed login domain, and one app client, `zolvery-web`. Rerunning it changes nothing, and rerunning with another `--origin` adds that address. Copy the printed `COGNITO_*` settings to the server and set `ORIGIN` to the same address. Without them, sign-in is off and everyone plays as a guest.

For `https://zolvery.com`, the client allows exactly these addresses:

- Callback: `https://zolvery.com/api/auth/callback`
- Sign-out: `https://zolvery.com/`, with the trailing slash

The pool sends email through Cognito's built-in sender, which allows 50 emails a day across every pool in the AWS account. Before opening sign-up widely to the public, extend `provision.ts` to send through Amazon SES.

Set `ZOLVERY_MODERATOR` to your email. While no moderator exists, the account with that verified email becomes a moderator and maker. Moderators invite makers at `/account/makers`.

## Google sign-in

Google sign-in is optional and needs no server setting. Cognito's managed login shows the Google button. Deploy a server that includes this support before turning it on, so that players get the automatic retry and the error messages. See decision [0066](../../../../docs/decisions/0066-google-sign-in.md).

1. With the pool already created, run the setup script without `--google`. It prints the redirect URI Google needs, `https://<domain>/oauth2/idpresponse`.
2. In the Google Cloud console, open **Google Auth Platform**. Set up branding with an **External** audience, add `amazoncognito.com` under authorized domains, and add only the `openid` and `.../auth/userinfo.email` scopes. Publish the app under **Audience**.
3. Under **Clients**, create a **Web application** client with `https://<domain>` as an authorized JavaScript origin and the printed address as an authorized redirect URI. Download its JSON at once, because Google shows the secret only then. Keep the file outside the repository.
4. Run:

```sh
node apps/server/src/auth/provision.ts --origin https://zolvery.com --google ~/client_secret.json        # dry run
node apps/server/src/auth/provision.ts --origin https://zolvery.com --google ~/client_secret.json --yes  # apply
```

The script refuses a file that lacks the redirect URI. It creates the CloudFormation stack `zolvery-players-linking`, attaches its trigger to the pool while keeping the pool's other settings, creates the `Google` provider, waits up to 70 seconds for the trigger to take effect, and then offers Google on `zolvery-web`. The secret goes to the AWS CLI in a temporary file readable only by you and is never printed. Don't enable `cli_history` in the AWS CLI for this run, since that records request contents.

Rerunning with the same file changes nothing. A new secret or client id updates the provider, and a change to `linking.cjs` updates the stack. Runs without `--google` keep Google on. If a run stops partway, rerun it.

### Permissions

Besides the Cognito permissions the script already uses, `--google` needs:

- Cognito: `DescribeIdentityProvider`, `CreateIdentityProvider`, `UpdateIdentityProvider`, `UpdateUserPool`.
- CloudFormation: `DescribeStacks`, `GetTemplate`, `CreateStack`, `UpdateStack`, `DeleteStack` and `DescribeStackEvents`.
- IAM: `CreateRole`, `GetRole`, `PutRolePolicy`, `GetRolePolicy`, `ListRolePolicies`, `ListAttachedRolePolicies`, `DeleteRolePolicy`, `DeleteRole`, and `PassRole` for `lambda.amazonaws.com`.
- Lambda: `CreateFunction`, `GetFunction`, `GetRuntimeManagementConfig`, `GetFunctionCodeSigningConfig`, `GetFunctionRecursionConfig`, `UpdateFunctionCode`, `UpdateFunctionConfiguration`, `DeleteFunction`, `AddPermission`, `GetPolicy`, `RemovePermission`.
- CloudWatch Logs: `CreateLogGroup`, `DescribeLogGroups`, `PutRetentionPolicy`, `DeleteLogGroup`, `ListTagsForResource`.

A dry run needs only `DescribeIdentityProvider`, `DescribeStacks`, and `GetTemplate` of these. The trigger's own role may call `ListUsers` and `AdminLinkProviderForUser` on this pool and write to its log group.

### Cost

Cognito bills Google sign-ins like password sign-ins: free for the first 10,000 monthly active users per AWS account or organization, then $0.015 each on Essentials. A linked player counts once. The trigger runs only on sign-ups and fits in Lambda's free tier. CloudFormation and Google's OAuth client cost nothing.

### One account per email

`linking.cjs` runs before Cognito creates a user.

- On a first Google sign-in, if exactly one password user has that email, is enabled and `CONFIRMED`, and both sides verified the email, the Google identity is linked to that user. The `sub` stays the same, so the player keeps their Zolvery account and roles.
- With no password user for that email, or only `UNCONFIRMED` ones, Cognito creates a Google-only user named `google_<id>`. Anyone can start a sign-up for someone else's address, and an unconfirmed user can't own a Zolvery account. The unconfirmed user stays in Cognito. If its owner confirms it later, that becomes a separate account.
- If any other password user has that email and can't be linked safely, the sign-in is refused and no user is created. That covers disabled and unverified users, users awaiting a password reset or a first password change, several matches, and a user already linked to a different Google account. The player is told to sign in with their password. Once the password account is usable and verified, the next Google sign-in links it.
- A Google account without a verified email is refused.
- A password sign-up for an email that a Google-only user holds is refused, and managed login says to continue with Google. Users an operator creates with `admin-create-user` skip this check.

Cognito copies the email from Google onto a linked user at each Google sign-in. If the trigger fails, new sign-ups fail until it recovers. Existing sign-ins don't use it. Its logs, kept 7 days, hold outcomes without emails or ids.

### Turn it off

```sh
node apps/server/src/auth/provision.ts --origin https://zolvery.com --no-google --yes
```

This removes the Google button. Linked players keep using their password. Google-only players can't sign in until it is back on, and the trigger keeps them from opening a second account with a password. Rerun with `--google` to restore it.

To remove everything, first turn it off. Then, in the Cognito console, detach the pre sign-up trigger under **Extensions** and delete the `Google` provider under **Social and external providers**. Finally run `aws cloudformation delete-stack --stack-name zolvery-players-linking`. Detach the trigger before deleting the stack, or every sign-up fails.

The iOS prototype in `apps/ios` can't complete Google sign-in, because Google refuses embedded web views.

## Deletion

Deleting an account takes a fresh sign-in. The server removes the account and then the Cognito user, with the token from that sign-in. This works the same for Google and linked users. Cognito ignores its own session and passes `prompt=login` on to Google, which may reuse the browser's Google session. Cognito doesn't pass `login_hint` to Google, and the server still checks that the same user came back.

`deletions.jsonl` in `DATA_DIR` holds one JSON object per line. Entries of kind `account` are the ids of accounts deleted in the last 40 days, which the server deletes again after a restore. Entries of kind `identity` with a `value` of `<pool>:<sub>` are Cognito users still to be removed. Their owners finish that at `/api/auth/finish`, where their next sign-in also leads. An operator with AWS access can remove one by looking up its username, which differs from `<sub>` for Google-only users:

```sh
aws cognito-idp list-users --user-pool-id <pool> --filter 'sub = "<sub>"' --query 'Users[0].Username' --output text
aws cognito-idp admin-delete-user --user-pool-id <pool> --username <username>
```

`None` from the first command means the user is already gone.

## Guests

`POST /api/tables/guest`, `POST /api/tables/:id/guest`, and `POST /api/join/:token/guest` create a guest with only a name. See decisions [0036](../../../../docs/decisions/0036-guests-at-casual-tables.md) and [0052](../../../../docs/decisions/0052-guests-host-tables.md). A guest is a player whose actor has `guest: { until }`, and `GUESTS` in `can.ts` lists what they may do. Use `hasAccount(actor)` or `can()` to tell accounts apart, since guests have an id too.

- Guests expire after `GUEST_DAYS` (7). Each move calls `GUEST_PLAYERS.played()`, which moves that to `GUEST_ACTIVE_DAYS` (30) later, at most `GUEST_MAX_DAYS` (90) after the guest began. The cookie lasts the full 90 days and the server enforces the real end. Expired guests are deleted through the usual `onDelete` hooks. `POST /api/account/delete` deletes one at once.
- Signing in as a guest turns them into a new account with the same id. For an existing account, `GUEST_PLAYERS.onMerge(hook)` moves what that account keeps before the guest is deleted.
- `SESSIONS` names the session behind a request, for features that keep something per device. `onEnd` hears sign-outs and `onReplace` hears a guest's session give way to an account's.
- `names.ts` screens every new display name for offensive words, links, and phone numbers.
- `BUDGET.guests` in `core/config.ts` holds the limits.
- In tests, `signInFrom()` in `auth/testing.ts` signs in from a guest's cookie. `apps/web/src/guest` holds the join form, the guest menu, and the offer after a game.

## Development

`pnpm dev` uses a fake issuer where any name signs in. Run `ZOLVERY_MODERATOR=dev@example.test pnpm dev` to try moderation. The server refuses `ZOLVERY_DEV=1` in production, on a non-loopback `ORIGIN` or `HOST`, alongside `COGNITO_*` settings, or with a database that holds real accounts.

## Use accounts from another feature

```ts
import { PLAYERS } from '../core/app';

export default defineFeature({
  name: 'boards',
  after: ['auth'],
  setup(app) {
    const people = app.services.get(PLAYERS);
    people.onDelete((id) => {
      app.store.run('DELETE FROM entries WHERE player = ?', id);
    });
  },
});
```

- `people.names(ids)` returns display names. `people.get(id)` returns current roles, which long-lived connections should recheck.
- While a moderator hides a player, `people.get(id)` has `hidden: true` and `people.names` leaves them out. `people.onHide(fn)` hears both changes. See [moderation](../moderation/README.md).
- Deleting an account calls `forget(id)` on every registered ranking.
- Hooks also run at startup, to delete again accounts that a restored backup brought back. A hook that fails then stops the server from starting.
- Hooks are synchronous and run in the deleting transaction. Return a function for work after commit. A foreign key to `players(id)` with `ON DELETE CASCADE` also works.
- In tests, include `auth` and call `signIn(server, 'ada', { maker: true })` from `auth/testing.ts`.
- On the web, link to `signInPath(next)` and `profilePath(id)` from `zolvery/platform`, and fill the `profile.section`, `profile.actions`, `account.links`, `account.section`, and `signin.footer` slots.
- Browser tests run with the fake issuer. `e2e-mod` is the moderator.
- Below 600px the header's account control, though not a guest's menu, is hidden on pages with a title, such as the game page. Offer `signInPath()` there when a visitor needs to sign in.

## API tokens

Makers create tokens at `/make/tokens` (`GET` and `POST /api/tokens`, `POST /api/tokens/:id/revoke`). A token sent as `Authorization: Bearer zlv_…` identifies its player with an `actor.scope` and is never a moderator. Routes refuse tokens unless they set `token: true`, and WebSockets always refuse them. `SCOPES` in `packages/kit/src/platform/can.ts` lists what each scope allows. Tokens last 30 days and end when revoked, when the maker role is removed, or with the account.

## Terms of use

Players accept the terms at `/terms` before sharing anything. New players tick a box on `/welcome`, and guests accept by joining or opening a table. `POST /api/account/terms` with `{ version }` records the acceptance, and `actor.terms` is set while one is due.

- `can()` refuses every action in `SHARING` (`packages/kit/src/platform/can.ts`) until then. Add new actions that share content to that list, and guard routes with `ctx.require()` so the refusal carries `code: 'terms'`.
- In the UI, use `offered()` where a control starts one of those actions. `api()` shows the terms and resends the request after the player accepts.
- `signIn()` in tests accepts the terms. Pass `{ terms: false }` to skip that.
- The text and `TERMS_VERSION` are in `packages/kit/src/platform/terms.ts`. To change them, edit the text, update `TERMS_DATE`, raise `TERMS_VERSION`, and record the new hash in `auth/terms.test.ts`.
