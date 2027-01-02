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

A new pool sends email through Cognito's built-in sender, which allows 50 emails a day across every pool in the AWS account. Before opening sign-up widely to the public, [move to Amazon SES](#email-through-amazon-ses).

Set `ZOLVERY_MODERATOR` to your email. While no moderator exists, the account with that verified email becomes a moderator and maker. Moderators invite makers at `/account/makers`.

## A sign-in domain of your own

Players can sign in at a subdomain you own, such as `auth.zolvery.com`, in place of Cognito's `amazoncognito.com` address. Google shows the app's name on its sign-in screen only when every redirect URI is on a domain you verified, so [brand verification](#show-the-apps-name-on-googles-screen) needs this. Accounts, clients, and tokens stay the same. AWS charges nothing extra for it.

With the pool already created, run, first without `--yes`:

```sh
node apps/server/src/auth/provision.ts --origin https://zolvery.com --domain auth.zolvery.com --yes
```

The script requests a certificate from AWS Certificate Manager in `us-east-1`, or reuses one already issued for that name or its wildcard. It proves the name with a DNS record in the parent's public Route 53 zone, waits up to ten minutes for the certificate, creates the managed login domain, and adds an alias record that points to it. The parent, here `zolvery.com`, must already have an A record. The script never replaces a record. Without such a zone it prints the records to add elsewhere. If the certificate takes longer, rerun the same command later.

Cognito's own address keeps working beside the new one, and players stay on it until you deploy the printed `COGNITO_DOMAIN`. Later runs without `--domain` print the new address.

1. If Apple or Google sign-in is on, register the new domain with both and keep the old entries. On Apple's Services ID, add `auth.zolvery.com` and the printed redirect URI. On Google's OAuth client, add `https://auth.zolvery.com` as a JavaScript origin and the printed address as a redirect URI. Google can take a few hours to apply that. Also add the address to `redirect_uris` in the saved JSON, since Google won't show the secret again and `--google` checks that list.
2. Wait until the domain is online, which can take up to an hour. Rerunning prints its status.
3. Make sure the server can reach the new host over HTTPS, deploy `COGNITO_DOMAIN=https://auth.zolvery.com`, and try each way to sign in, signing out, and deleting an account.

To go back, deploy the old `COGNITO_DOMAIN`.

Besides `CreateUserPoolDomain` and `DescribeUserPoolDomain`, this needs `acm:ListCertificates`, `acm:RequestCertificate`, `acm:AddTagsToCertificate`, `acm:DescribeCertificate`, `cloudfront:UpdateDistribution` on every resource, `route53:ListHostedZonesByName`, `route53:ListResourceRecordSets`, and `route53:ChangeResourceRecordSets`.

## Email through Amazon SES

Amazon SES lifts that limit and sends codes from `Zolvery <no-reply@zolvery.com>`. The script changes the existing pool in place and keeps its accounts, client, and other settings. The server needs no new settings. Each command below is a dry run until you add `--yes`.

1. Prepare the domain. This creates the SES identity and adds its DKIM, MAIL FROM (`mail.zolvery.com`, with SPF), and DMARC records to the domain's public Route 53 zone. It never replaces a record and keeps an existing DMARC policy. Without such a zone it prints the records to add elsewhere.

   ```sh
   node apps/server/src/auth/provision.ts --origin https://zolvery.com --ses zolvery.com --yes
   ```

2. Ask AWS for production access in the pool's region. Until AWS grants it, SES delivers only to addresses you verified, so the pool stays on the built-in sender. AWS can take up to four days to answer. Rerun step 1 to see the status.

   ```sh
   aws sesv2 put-account-details --region <region> --production-access-enabled \
     --mail-type TRANSACTIONAL --website-url https://zolvery.com --contact-language EN
   ```

3. Send a test email to an inbox you read and check that it arrives outside spam.

   ```sh
   node apps/server/src/auth/provision.ts --origin https://zolvery.com --ses zolvery.com --test-email you@example.com --yes
   ```

4. Within a day of that test, confirm it arrived to switch the pool. Then request a password reset or sign up to see a real code arrive.

   ```sh
   node apps/server/src/auth/provision.ts --origin https://zolvery.com --ses zolvery.com --delivery-confirmed --yes
   ```

The switch is refused unless SES has verified the domain and its MAIL FROM, granted production access, reports the account healthy with suppression on for bounces and complaints, and has delivered an email in the last 24 hours. SES counts deliveries for the whole account and region, and a delivery can take a few minutes to show.

Runs without `--ses` leave email as it is. `--no-ses --yes` returns the pool to the built-in sender and keeps the SES identity. Runs with `--ses` or `--no-ses` never create a pool.

Anyone can ask for a code to be sent to any address. Watch the bounce rate on the SES reputation dashboard, since AWS pauses accounts with too many bounces. `--no-ses` is the way back if that happens.

Besides Cognito's `UpdateUserPool`, these flags need `ses:GetAccount`, `ses:GetEmailIdentity`, `ses:CreateEmailIdentity`, `ses:TagResource`, `ses:PutEmailIdentityMailFromAttributes`, `ses:SendEmail`, `route53:ListHostedZonesByName`, `route53:ListResourceRecordSets`, `route53:ChangeResourceRecordSets`, `cloudwatch:GetMetricStatistics`, and `iam:CreateServiceLinkedRole`, which lets Cognito create the role it sends with.

## Branded email

A pool that sends through SES can carry codes in an email with Zolvery's logo. Cognito uses this one email for sign-up, password reset, and a changed address. It costs nothing extra and needs no server settings.

```sh
node apps/server/src/auth/provision.ts --origin https://zolvery.com --branded-email        # dry run
node apps/server/src/auth/provision.ts --origin https://zolvery.com --branded-email --yes  # apply
```

The run changes only the pool's verification email and leaves its other settings, sign-in domain, and clients alone. The logo and the help link point at `--origin`, and the script first checks that the site serves the logo. It refuses an email someone else wrote. Then request a password reset or sign up to see it.

`--plain-email --yes` brings back the one-line email. `--no-ses --yes` does that too. Rerun `--branded-email --yes` after the email's design changes, and after a redrawn logo is deployed, since `pnpm icons` moves its address.

These flags need `cognito-idp:ListUserPools`, `cognito-idp:DescribeUserPool`, and `cognito-idp:UpdateUserPool`.

## Apple and Google sign-in

Both are optional. Cognito's managed login shows their buttons beside the email form. See the [decision](../../../../docs/decisions/2027-01-01-apple-and-google-sign-in.md). Google can be on only beside Apple, because App Store guideline 4.8 asks for an equivalent private login.

1. With the pool already created, run the setup script. It prints the redirect URI both providers need, `https://<domain>/oauth2/idpresponse`.
2. In the Apple Developer account, enable **Sign in with Apple** on the app's App ID. Create a **Services ID**, enable Sign in with Apple on it, and register `<domain>` and the site's host as domains, with the printed address and `https://<site>/api/auth/callback` as return URLs. Create a key with Sign in with Apple and download its `.p8` file.
3. In the Google Cloud console, open **Google Auth Platform**. Set up branding with an **External** audience, add the domain of `<domain>` under authorized domains, which is `zolvery.com` for `auth.zolvery.com` or `amazoncognito.com` for Cognito's own address, add only the `openid` and `.../auth/userinfo.email` scopes, and publish the app. Create a **Web application** client with `https://<domain>` as a JavaScript origin and the printed address as a redirect URI. Download its JSON at once, because Google shows the secret only then.
4. Run, first without `--yes`:

```sh
node apps/server/src/auth/provision.ts --origin https://zolvery.com \
  --apple ~/AuthKey_ABCDE12345.p8 --apple-client com.example.signin --apple-team TEAM123456 \
  --google ~/client_secret.json --alarm-to ops@example.com --yes
```

`--apple` and `--google` take a file or the name of an SSM SecureString, such as `/secrets/google`. The key id comes from the file name or `--apple-key-id`. Keep both outside the repository.

The script creates the CloudFormation stack `zolvery-players-linking`, attaches its trigger to the pool while keeping the pool's other settings, creates the providers, waits up to 70 seconds for the trigger to take effect, and creates a second client, `zolvery-social`, that offers them. That client gets a copy of the login style of `zolvery-web`. `zolvery-web` stays email-only, so nothing changes for players yet. Secrets go to the AWS CLI in a temporary file readable only by you and are never printed. Don't enable `cli_history` in the AWS CLI for this run.

5. Deploy the server with the printed `COGNITO_SOCIAL_CLIENT_ID` and `SIGN_IN_PROVIDERS`, and with `APPLE_TEAM_ID`, `APPLE_SIGNIN_CLIENT_ID` (the Services ID), `APPLE_SIGNIN_KEY_ID`, and `APPLE_SIGNIN_PRIVATE_KEY`. The server uses the Apple key to end the Apple connection when an account is deleted. It never sees the Google secret.

`GET /api/session` then lists `providers` and the sign-in button names them. `/privacy` always explains them, also while they are off, since linked accounts remain.

Rerunning with the same credentials changes nothing. New credentials update a provider, and a change to `linking.cjs` updates the stack. Runs without these flags keep the providers on. If a run stops partway, rerun it. Change email settings in a separate run.

### Show the app's name on Google's screen

Until Google verifies the brand, its sign-in screen names the domain players return to.

1. Move sign-in to [a domain of your own](#a-sign-in-domain-of-your-own).
2. As an owner of the Google Cloud project, verify that domain as a **Domain** property in Google Search Console and keep its TXT record.
3. Delete every `amazoncognito.com` origin and redirect URI from the OAuth client, then that domain from the authorized domains. Going back to the old address after this means restoring them.
4. Under **Branding**, give the home page, `/privacy`, and `/terms` on the same domain, and optionally a square 120×120 PNG logo. The server puts the home page's description, its privacy link, and the policy in the HTML it sends, so Google's checker finds them.
5. Choose **Verify branding**, and **Publish branding** within seven days of approval. Repeated attempts can lock verification for a day.

### Permissions

Besides the Cognito permissions the script already uses, these flags need:

- Cognito: `DescribeIdentityProvider`, `CreateIdentityProvider`, `UpdateIdentityProvider`, `UpdateUserPool`.
- CloudFormation: `DescribeStacks`, `GetTemplate`, `CreateStack`, `UpdateStack`, `DeleteStack` and `DescribeStackEvents`.
- IAM: `CreateRole`, `GetRole`, `PutRolePolicy`, `GetRolePolicy`, `ListRolePolicies`, `ListAttachedRolePolicies`, `DeleteRolePolicy`, `DeleteRole`, and `PassRole` for `lambda.amazonaws.com`.
- Lambda: `CreateFunction`, `GetFunction`, `GetRuntimeManagementConfig`, `GetFunctionCodeSigningConfig`, `GetFunctionRecursionConfig`, `UpdateFunctionCode`, `UpdateFunctionConfiguration`, `DeleteFunction`, `AddPermission`, `GetPolicy`, `RemovePermission`.
- CloudWatch Logs: `CreateLogGroup`, `DescribeLogGroups`, `PutRetentionPolicy`, `DeleteLogGroup`, `ListTagsForResource`, `PutMetricFilter`, `DescribeMetricFilters`, `DeleteMetricFilter`.
- CloudWatch: `PutMetricAlarm`, `DescribeAlarms`, `DeleteAlarms`.
- SNS, when `--alarm-to` is an email address: `CreateTopic`, `GetTopicAttributes`, `SetTopicAttributes`, `Subscribe`, `ListSubscriptionsByTopic`, `GetSubscriptionAttributes`, `Unsubscribe`, `DeleteTopic`, `ListTagsForResource`.
- SSM: `GetParameter`, when credentials come from SSM.

A dry run needs only `DescribeIdentityProvider`, `DescribeStacks`, `GetTemplate`, and any `GetParameter` of these. The trigger's own role may call `ListUsers` and `AdminLinkProviderForUser` on this pool and write to its log group.

### Cost

Cognito bills these sign-ins like password sign-ins: free for the first 10,000 monthly active users per AWS account or organization, then $0.015 each on Essentials. A linked player counts once. The trigger runs only on sign-ups and fits in Lambda's free tier. Its alarm uses two metrics and one custom metric, about $0.50 a month beyond CloudWatch's free tier.

### One account per email

`linking.cjs` runs before Cognito creates a user.

- On a first Apple or Google sign-in, if exactly one user has that email and both sides verified it, the new identity is linked to that user. That user may have begun with a password or with the other provider. The `sub` stays the same, so the player keeps their Zolvery account and roles.
- `UNCONFIRMED` password sign-ups are ignored. Anyone can start one for someone else's address, and an unconfirmed user can't own a Zolvery account. If its owner confirms it later, that becomes a separate account.
- If the existing user can't be linked safely, the sign-in is refused and no user is created. That covers disabled and unverified users, users awaiting a password reset or a first password change, several matches, and a user that already has a different account at the same provider.
- An outside account without a verified email is refused.
- Apple's Hide My Email gives a forwarding address, so that player gets a separate account.
- A password sign-up for an email held by a user who began with Apple or Google is refused, and managed login says which to use. Users an operator creates with `admin-create-user` skip this check.

Cognito copies the email from the provider onto a linked user at each such sign-in. If the trigger fails, new sign-ups fail until it recovers. Existing sign-ins don't use it. Its logs, kept 7 days, hold outcomes without emails or ids. CloudFormation takes at most 4096 characters of inline code.

### When the trigger fails

The stack holds a CloudWatch alarm, `zolvery-players-linking`. It fires when the trigger logs `Linking failed`, times out, crashes, or is throttled. Sign-ups the trigger refuses on purpose don't count, which is why the alarm reads the log and ignores Lambda's `Errors` metric.

`--alarm-to` names who hears of it: an email address, which must confirm the subscription AWS sends, or the ARN of an SNS topic in the same region. Later runs keep that choice, and `--alarm-to` alone changes it. Without it the alarm shows only in the CloudWatch console. A stack made before the alarm existed gains it on the next run with `--apple`, `--google`, or `--alarm-to`.

To investigate, read the log group of stack `zolvery-players-linking`. If the trigger stays broken, [turn both providers off and detach it](#turn-it-off) so password sign-ups work again.

### Phone apps

Google refuses embedded web views. An app that adds `ZolveryHandoff/1` to its user agent signs in through the system's browser sheet, as the [app contract](../../../../docs/app-contract.md#sign-in) describes. A web view with `ZolveryApp/` and without that token uses `zolvery-web` and sees email sign-in alone. The server never sends it to Apple, also after the providers are off. See [Deletion](#deletion).

When `COGNITO_DOMAIN` is a domain of your own, apps with `ZolveryHandoff/1` use the sheet even while providers are off, because older iOS builds open only `*.amazoncognito.com` inside their web view. A build without that token can sign in there only if its web view allows that domain.

### Turn it off

Unset `SIGN_IN_PROVIDERS` and deploy. Then run `provision.ts --origin https://zolvery.com --no-google --no-apple --yes`, or `--no-google` alone. Linked players keep using their password. Players without one can't sign in until it is back on. Keep the `APPLE_SIGNIN_*` settings while any user has an Apple identity, so deleting their account still ends the Apple connection.

That leaves the trigger attached, so it still guards password sign-ups and a failure there still stops them. To detach it as well, add `--detach-trigger`:

```sh
node apps/server/src/auth/provision.ts --origin https://zolvery.com --no-google --no-apple --detach-trigger --yes
```

The script takes the providers off the client first, then detaches only this trigger and keeps the pool's other settings. It refuses while a provider would stay on. The change takes up to 70 seconds to apply. Use the script for this: `aws cognito-idp update-user-pool` resets every setting it isn't given, including SES email. Without the trigger, a password sign-up can create a second user for an email held by an Apple or Google user. A later run with `--apple` attaches the trigger again.

To remove everything, detach the trigger as above, wait 70 seconds, and run `aws cloudformation delete-stack --region us-east-2 --stack-name zolvery-players-linking`. That also deletes the alarm. Deleting the stack while the trigger is attached makes every sign-up fail. The providers can go under **Social and external providers** in the Cognito console.

## Deletion

Deleting an account takes a fresh sign-in. The server removes the account and then the Cognito user, with the token from that sign-in. This works the same for Apple, Google, and linked users. Cognito ignores its own session, but a provider may reuse the browser's session there. The server still checks that the same user came back.

When the user has an Apple identity, the server sends the player to Apple once more, because Cognito doesn't share Apple's tokens. It checks that the same Apple account answered, removes the account, revokes the Apple token, and then removes the Cognito user. No Apple token is stored. Cancelling at Apple deletes nothing. If revocation fails, the Cognito user stays and finishing the deletion asks Apple again.

App web views without `ZolveryHandoff/1` send Apple's pages to the browser, where the trip can't finish. There the fresh password sign-in is enough. The server deletes the account and the Cognito user without visiting Apple, and the page that follows tells the player how to end the connection in their Apple settings. Apple's [TN3194](https://developer.apple.com/documentation/technotes/tn3194-handling-account-deletions-and-revoking-tokens-for-sign-in-with-apple) asks for this when no token is available, since Apple revokes only with a token.

`deletions.jsonl` in `DATA_DIR` holds one JSON object per line. Entries of kind `account` are the ids of accounts deleted in the last 40 days, which the server deletes again after a restore. Entries of kind `identity` with a `value` of `<pool>:<sub>` are Cognito users still to be removed. Their owners finish that at `/api/auth/finish`, where their next sign-in also leads. An operator with AWS access can remove one by looking up its username, which differs from `<sub>` for users who began with Apple or Google. This leaves any Apple connection in place.

```sh
aws cognito-idp list-users --user-pool-id <pool> --filter 'sub = "<sub>"' --query 'Users[0].Username' --output text
aws cognito-idp admin-delete-user --user-pool-id <pool> --username <username>
```

`None` from the first command means the user is already gone.

### Removing Cognito users without their owners

The server deletes [suspended accounts](#suspension) after 30 days, when nobody is there to sign in. With `COGNITO_ADMIN_DELETE=1` it also removes the Cognito users those deletions leave, right after them and every ten minutes. An `unattended` entry in `deletions.jsonl` marks which `identity` entries these are. Users left by an owner's own failed removal still wait for that owner, whose retry can also revoke Sign in with Apple. The same goes for an owner who tries to finish an automatic deletion and fails.

1. Allow the IAM user behind `AWS_ACCESS_KEY_ID` these two actions on this pool alone. Whoever holds that key can then list and delete the pool's users.

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Effect": "Allow",
         "Action": ["cognito-idp:ListUsers", "cognito-idp:AdminDeleteUser"],
         "Resource": "arn:aws:cognito-idp:us-east-2:<account>:userpool/<pool>"
       }
     ]
   }
   ```

2. Set `COGNITO_ADMIN_DELETE=1` and restart.

The server looks the user up by `sub` and deletes that username. A user already gone counts as removed. A failure is logged, the entry stays, and the next sweep tries again. Without the setting or the AWS key, entries wait for their owners or an operator, and `/privacy` says so.

This can't end a Sign in with Apple connection, because Apple revokes only with a token and none is stored. As [Apple's TN3194](https://developer.apple.com/documentation/technotes/tn3194-handling-account-deletions-and-revoking-tokens-for-sign-in-with-apple) describes for that case, the data is deleted anyway, and the suspension screen and `/privacy` link to [Apple's steps](https://support.apple.com/102571) for ending the connection by hand. An owner who deletes a suspended account themselves goes through the usual revocation.

### How deletion runs

The server writes entries with `journal.record()` before the deletion commits, so a copy in S3 has them too when storage is remote.

Deletion runs as one transaction, and a hook that throws refuses it. When that transaction is too large for the database and some feature supplied a `drain`, deletion goes on in stages: the server records it, ends the player's sessions, runs each `drain`, and then deletes the rest in one transaction. A staged deletion that was cut short finishes at the next start, within ten minutes, or when its owner next signs in. Until then nobody can sign in to that account.

## Suspension

`people.setSuspended(id, true)` shuts a player out when a parent withdraws consent for the iPhone app. See [age assurance](../consent/README.md). It ends their sessions, refuses sign-in with `/signin?error=suspended&until=<ms>`, and withholds their roles. `suspensions` records when.

`players.hidden` holds one bit for moderation and one for suspension, so anything but 0 hides the player and `onHide` hears only the change between shown and hidden. Lifting either leaves the other in place.

The owner of a suspended account deletes it through `POST /api/auth/leave`, which starts a fresh sign-in and deletes only a suspended account. The handoff and Apple revocation apply as in any deletion.

Moderators are exempt: `setSuspended(id, true)` returns false for them, they are never deleted this way, and startup lifts any suspension a moderator has. A suspended player isn't made the first moderator.

Lifting a suspension writes a `lifted` entry to `deletions.jsonl` with the time that suspension began. For 40 days, startup lifts that suspension again if an older backup brings it back. A later suspension of the same player stays.

`people.removeSuspended(before, limit, perDay)` deletes players suspended at or before `before` through the same path, and records an `identity` entry for each account. `expired` entries count these deletions over the last 24 hours. When the ones due would pass `perDay`, none of them go and a `hold` entry keeps deletion stopped until `releaseHeld()` approves them or none are left. It checks the suspension again inside the deleting transaction, so a player restored meanwhile stays. Once a staged deletion has begun, the player can't be restored.

## Storage

- The server remembers up to `BUDGET.auth.cached` sessions and players in memory, so identifying a returning player costs no query. Every change to a player or session in `players.ts` forgets what was remembered, and sign-out, deletion, hiding, and role changes apply to the next request. Reads inside a transaction go to the database. Only `players.ts` writes `players` and `sessions`.
- The first moderator, the number of guests, open invites, and tokens per player are guarded, so overlapping transactions keep those limits. A sign-up or rename that loses a race for a name runs again.
- Signing in clears one batch of expired sessions. Every ten minutes the rest go in batches.
- `people.names` and `people.joined` split long lists of ids across statements.

## Guests

`POST /api/tables/guest`, `POST /api/tables/:id/guest`, and `POST /api/join/:token/guest` create a guest with only a name. See decisions [0036](../../../../docs/decisions/0036-guests-at-casual-tables.md) and [0052](../../../../docs/decisions/0052-guests-host-tables.md). A guest is a player whose actor has `guest: { until }`, and `GUESTS` in `can.ts` lists what they may do. Use `hasAccount(actor)` or `can()` to tell accounts apart, since guests have an id too.

- Guests expire after `GUEST_DAYS` (7). Each move in a casual match calls `GUEST_PLAYERS.played()`, which moves that to `GUEST_ACTIVE_DAYS` (30) later, at most `GUEST_MAX_DAYS` (90) after the guest began. The cookie lasts the full 90 days and the server enforces the real end. Expired guests are deleted through the usual `onDelete` hooks. `POST /api/account/delete` deletes one at once.
- Signing in as a guest turns them into a new account with the same id. For an existing account, `GUEST_PLAYERS.onMerge(hook)` moves what that account keeps before the guest is deleted.
- A visitor is a guest without a name (`named = 0`) who only plays [daily matches](../matches/README.md). `GUEST_PLAYERS.visit()` creates one, and only `GUEST_PLAYERS.visitor(req)` reveals them: everywhere else they are an anonymous caller. Visitors last `GUEST_DAYS` and have limits of their own in `BUDGET.guests.daily`. Signing in or being admitted as a guest takes over what they played. `GUEST_PLAYERS.onJoin(hook)` hears every such change, including a guest becoming a new account.
- `SESSIONS` names the session behind a request, for features that keep something per device. `holder` gives the actor a live session signs in, under the checks its cookie passes, for [widget keys](../widgetkeys/README.md). `onEnd` hears sign-outs and `onReplace` hears a guest's session give way to an account's.
- `names.ts` screens every new display name for offensive words, links, and phone numbers.
- `BUDGET.guests` in `core/config.ts` holds the limits.
- In tests, `signInFrom()` in `auth/testing.ts` signs in from a guest's cookie. `apps/web/src/guest` holds the join form, the guest menu, and the offer after a game.

## Development

`pnpm dev` uses a fake issuer where any name signs in. Run `ZOLVERY_MODERATOR=dev@example.test pnpm dev` to try moderation, and `SIGN_IN_PROVIDERS=apple,google pnpm dev` to try the pages and the phone app handoff that go with those providers. The server refuses `ZOLVERY_DEV=1` in production, on a non-loopback `ORIGIN` or `HOST`, alongside `COGNITO_*` settings, or with a database that holds real accounts.

## Use accounts from another feature

```ts
import { PLAYERS } from '../core/app';

export default defineFeature({
  name: 'boards',
  after: ['auth'],
  setup(app) {
    const people = app.services.get(PLAYERS);
    people.onDelete(async (id) => {
      await app.store.run('DELETE FROM entries WHERE player = ?', id);
    });
  },
});
```

- `people.names(ids)` returns display names. `people.get(id)` returns current roles, which long-lived connections should recheck. `people.named(name)` finds an id by display name.
- While a moderator hides a player, `people.get(id)` has `hidden: true` and `people.names` leaves them out. `people.onHide(fn)` hears both changes. See [moderation](../moderation/README.md).
- Deleting an account calls `forget(id)` on every registered ranking.
- Hooks also run at startup, to delete again accounts that a restored backup brought back. A hook that fails then stops the server from starting.
- Hooks are async and run in the deleting transaction. Return a function for work after commit, or use `store.afterCommit`. A feature with many rows per player also passes `drain`, which clears them in batches when one transaction would be too large. A foreign key to `players(id)` with `ON DELETE CASCADE` also works.
- In tests, include `auth` and call `signIn(server, 'ada', { maker: true })` from `auth/testing.ts`. To change a player or session row directly, use `rewrite(server, sql, ...params)` from the same file, which also clears what the server remembers.
- On the web, link to `signInPath(next)` and `profilePath(id)` from `zolvery/platform`, and fill the `profile.section`, `profile.actions`, `account.links`, `account.section`, and `signin.footer` slots.
- Browser tests run with the fake issuer. `e2e-mod` is the moderator.
- Below 600px the header's account control, though not a guest's menu, is hidden on pages with a title, such as the game page. Offer `signInPath()` there when a visitor needs to sign in.

## Terms of use

Players accept the terms at `/terms` before sharing anything. New players tick a box on `/welcome`, and guests accept by joining or opening a table. `POST /api/account/terms` with `{ version }` records the acceptance, and `actor.terms` is set while one is due.

- `can()` refuses every action in `SHARING` (`packages/kit/src/platform/can.ts`) until then. Add new actions that share content to that list, and guard routes with `ctx.require()` so the refusal carries `code: 'terms'`.
- In the UI, use `offered()` where a control starts one of those actions. `api()` shows the terms and resends the request after the player accepts.
- `signIn()` in tests accepts the terms. Pass `{ terms: false }` to skip that.
- The text and `TERMS_VERSION` are in `packages/kit/src/platform/terms.ts`. To change them, edit the text, update `TERMS_DATE`, raise `TERMS_VERSION`, and record the new hash in `auth/terms.test.ts`.
