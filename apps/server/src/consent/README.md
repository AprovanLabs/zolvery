# Age assurance and withdrawn consent

Where state laws require it, the iPhone app asks Apple for the player's age range and lets in only players 13 or older. A parent can later withdraw consent. Apple then stops the app from launching and tells the server, which has to shut the player out on the web too. This feature links installs of the app to players and acts on that notice. The web side is in `apps/web/src/consent`.

## No age data

The age check runs on the device and keeps the answer in memory. The server never receives an age, an age range, how it was declared, or whether the check applied. Every install links the same way, so having a link says nothing about age. `POST /api/app/transaction` refuses any field besides `jws`. Keep it that way: Texas Business & Commerce Code §121.055 requires deleting app-store age data once verification is done, and §121.056 forbids disclosing it.

## Linking

`POST /api/app/transaction` with `{ "jws": "<signed AppTransaction>" }` links the install to the player behind the session cookie: an account, a guest, or a visitor in a daily game. It answers `{ "linked": true }`, or `false` when the transaction has no `appTransactionId`. Linking needs no accepted terms and can be repeated.

The page asks the app for the transaction through the `appTransaction` bridge call and posts it in the background. The app also posts it directly at launch. Failures are silent and play goes on. See the [phone app contract](../../../../docs/app-contract.md#age-assurance).

`app_installs` keeps the `appTransactionId`, its environment (`Production` or `Sandbox`), the player, and when the link was made. Apple gives one id per Apple Account and app. One install can link to several players and one player to several installs; `BUDGET.consent` bounds both and drops the oldest. Links follow a guest into an account and go when the player is deleted.

## Notifications

`POST /api/app-store/notifications` receives App Store Server Notifications V2 for production and sandbox. Apple's signature is the only credential.

- 200 for every verified notification for this app, including `TEST`, other types, and repeats.
- 400 when verification fails or the notification is for another app. The log names the failed check.
- 500 when a suspension failed. Apple retries, and the retry finishes the rest.

On `RESCIND_CONSENT` the server suspends every player linked to that install in the same environment, except moderators. Sandbox notifications reach the same accounts as production, so this keeps a test from locking out the only moderator. It then records the `notificationUUID` in `app_store_notices` for 30 days, so a repeat does nothing. The log shows the environment and how many players were suspended.

## Verification

`apple.ts` makes the checks of Apple's App Store Server Library with online checks off. The chain in `x5c` has three certificates and ends in Apple Root CA - G3, which is built in. The leaf and its issuer carry Apple's App Store signing extensions, the signature is ES256, and the certificates were valid when the data was signed. `bundleId` must be `IOS_BUNDLE` and, in production, `appAppleId` must be `IOS_APP_ID`. The transaction inside a notification passes the same checks.

## Suspension

`people.setSuspended(id, true)` ends the player's sessions and API tokens, refuses sign-in, withholds maker and moderator roles, and hides the player. Hiding runs every `onHide` hook, which removes push registrations, takes the player out of open tables, and hides their results.

Signing in to a suspended account leads to `/signin?error=suspended&until=<ms>`, which shows when the account will be deleted. There its owner can delete it at once: `POST /api/auth/leave` starts a fresh sign-in and deletes the account only if it is suspended. It takes the same path as any deletion, including the phone app's sign-in handoff and revoking Sign in with Apple.

Moderators see suspended players and the date each will be deleted under **Suspended accounts** at `/moderation`, and can restore access (`GET /api/suspensions`, `POST /api/suspensions/:id/lift`). Apple sends nothing when a parent gives consent again, so this is the way back. Restore only when a parent or guardian has given permission again or the suspension was a mistake, for example a sibling who once signed in on the same device.

With [report alerts](../moderation/README.md#email-alerts) on, each suspension sends an email to `ZOLVERY_REPORT_EMAIL` counting the accounts and guests suspended. It holds no names and comes at most once an hour.

## Deletion after 30 days

An account still suspended after `SUSPENDED_DAYS` (30) is deleted through the same path its owner would use, with every `onDelete` hook and the same journal entry. Restoring access before then cancels the deletion, even if an older backup is restored later, and a later suspension starts a new 30 days. Guests expire on their usual schedule, which is never later than this.

The sweep runs hourly and takes up to `BUDGET.consent.removals` players, the oldest first. A deletion that fails is logged and tried again an hour later. The log shows how many players went.

If the players due, together with those deleted in the last 24 hours, exceed `BUDGET.consent.removalsPerDay` (5), the sweep deletes none of them and puts deletion on hold. It logs a warning and emails `ZOLVERY_REPORT_EMAIL`, then once a day while the hold lasts. A moderator restores any accounts suspended by mistake and approves the rest under **Suspended accounts** (`POST /api/suspensions/release`). Approval covers only the accounts that were due when the moderator looked. The hold also ends by itself once every held account is restored.

Nobody signs in for this deletion, so the server needs [`COGNITO_ADMIN_DELETE`](../auth/README.md#removing-cognito-users-without-their-owners) to remove the Cognito user too. Without it the email stays in Cognito until an operator or the owner removes it. A Sign in with Apple connection can't be revoked without the owner. The account is deleted all the same, and the suspension screen and `/privacy` explain how to end the connection by hand.

A withdrawn install isn't remembered, so if Apple lets the app launch again, a new guest or account links normally.

## Deploying

The endpoints need no settings, keys, or outbound connections. They are always on, and migrations add `app_installs`, `app_store_notices`, and `suspensions`.

1. Deploy, and check that `curl -s -o /dev/null -w '%{http_code}\n' -X POST https://zolvery.com/api/app-store/notifications -H 'content-type: application/json' -d '{}'` prints 400.
2. In App Store Connect, open the app, then App Information > App Store Server Notifications. Choose Version 2 and enter `https://zolvery.com/api/app-store/notifications` as both the Production Server URL and the Sandbox Server URL.
3. Set `PRIVACY_CONTACT`, which the suspension screen shows, turn on [`COGNITO_ADMIN_DELETE`](../auth/README.md#removing-cognito-users-without-their-owners), and turn on [report alerts](../moderation/README.md#email-alerts). Without alerts, a hold on deletions shows only in the log and at `/moderation`.
4. With an App Store Server API key, Apple's Request a Test Notification call should log no refusal. On a device with Developer Mode, sign in to a throwaway account that isn't a moderator's in a development or TestFlight build, then use Settings > Developer > Sandbox Apple Account > Manage > Revoke App Consent with `app.aprovan.zolvery`. The log should say `Consent withdrawn in Sandbox: 1 suspended`. Restore or delete that account afterwards, or it is deleted after 30 days.

## Privacy label

- **Identifiers → User ID** covers `appTransactionId`. Purpose: App Functionality. Linked to the user: Yes. Used for tracking: No. The id belongs to an Apple Account and is stored against a player, so User ID fits better than Device ID. `apps/ios/Config/PrivacyInfo.xcprivacy` already declares `NSPrivacyCollectedDataTypeUserID` this way.
- The age range needs no row, because it stays in memory on the device. Storing or sending it would change that and needs legal review.
- The suspension record and the notification id add no data type.
- The privacy page explains all of this under "Age checks in the app". Update that text and the label together with any change here.

## Local testing

Under `ZOLVERY_DEV=1` both endpoints accept unsigned data in any environment, including `Xcode` and `LocalTesting`. The [contract](../../../../docs/app-contract.md#age-assurance) has a command that simulates a withdrawal.

## Later: significant changes

This isn't built. The first release has no change to consent to, but the flow has to be in an installed build before the first significant change after it. Under Texas §121.053 that means a new kind of personal data collected or shared, a change to the age rating, new monetization, or a material change to what the app does. Likely cases here are a new sign-in provider, paid plans, chat, and admitting games with free text or drawings. New games within the current rating and data practices likely don't count.

The server side:

- Keep a list of changes in code, each with a stable `id`, an `effective` date, and a `description` a parent can read. Add it to `GET /api/app/catalog` as `changes`.
- Hold a significant server-side feature back from builds that lack the flow, by raising the version in the `ZolveryApp/` user agent token for builds that have it.
- The server learns nothing about who was asked or what they answered.

The app side, all native:

1. Skip changes effective before `AppTransaction.originalPurchaseDate`. Also treat a change in `AppStore.ageRatingCode` (iOS 26.2 and later) since the last launch as significant.
2. Read `AgeRangeService.shared.requiredRegulatoryFeatures` (iOS 26.4 and later).
3. With `.significantAppChangeRequiresParentalConsent`, block the app or the changed feature and ask through PermissionKit: `AskCenter.shared.ask(_:in:)` with a `PermissionQuestion` about a `SignificantAppUpdateTopic(description:)`. Listen on `AskCenter.shared.responses(for: SignificantAppUpdateTopic.self)` from launch. Unblock only on `.approval`.
4. With `.significantAppChangeRequiresAdultNotification`, call `showSignificantUpdateAcknowledgment(in:updateDescription:)` before continuing.
5. On iOS 26.2 and 26.3, use PermissionKit when `isEligibleForAgeFeatures` is true and the upper bound is below 18.
6. Remember only the ids of handled changes, in iCloud key-value storage as Apple's sample does.
