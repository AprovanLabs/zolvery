# Flags

Temporary switches that release a feature to some accounts or to everyone without a deploy. They follow the [Aprovan feature flag standard](https://github.com/AprovanLabs/aprovan/blob/main/docs/feature-flags.md). See [decision 0068](../../../../docs/decisions/0068-release-flags.md).

Use flags only for releases. Permissions stay in `can()`, paid entitlements in [billing](../billing/README.md), and lasting settings in the environment or, when they must change without a deploy, in a [remote setting](#remote-settings).

## Adding a flag

1. Declare it in `FLAGS` in `contract.ts` as `zolvery-<feature>`, with a plain title, a sentence on what changes for players while it is on, an owner, and a review date at most 90 days away.
2. Read it in the one feature that owns it, with `after: ['flags']`. Other features ask that feature.

   ```ts
   const flags = app.services.get(FLAGS_SERVICE);
   const on = (actor: Actor) => flags.on(FLAG, flags.subject(actor));
   app.route('GET /api/thing', handler, { shown: on }); // 404 while off
   ```

   `everyone` is true only when the flag is on for all, `anyone` when it is on for somebody, and `onChange` hears changes. `guard` lets the owner refuse a rule.
3. Build the subject from an authenticated actor. Evaluate once for work that spans requests, and use `everyone` for things several players share. Keep webhooks, cancellation, and deletion working whatever the flag says.
4. `client: true` lists the flag in `Session.flags`. Prefer a field the session already carries.
5. Test the feature with the flag off and on.
6. Create the flag in PostHog, disabled, as a boolean toggle evaluated server-side only, with one empty condition set at 0%.

To retire a flag, delete it and its checks, add its name to `RETIRED`, deploy, and then delete it in PostHog.

## Changing a flag

Flags are changed in PostHog. `/moderation/settings` shows their state and gives out flag ids.

| For           | Condition set in PostHog, at 100%                            |
| ------------- | ------------------------------------------------------------ |
| Everyone      | No filters                                                   |
| A group       | `flag_group` equals `zolvery-moderators` or `zolvery-makers` |
| Some accounts | `flag_account` equals one or more flag ids, at most 100      |

Put one filter in each set. Sets at 0% are ignored. Visitors and guests get a flag only when it is on for everyone. Disabling or deleting a flag turns it off.

## Platforms

A flag that declares `platforms` in `contract.ts` reaches only those places. `zolvery-friends`, `zolvery-matchmaking`, and `zolvery-voice-navigation` declare `['web']`. See [the decision](../../../../docs/decisions/2027-01-01-web-only-flags.md).

Without a `flag_platform` condition they stay there. To change where such a flag reaches, add one `flag_platform` condition to every condition set, with the same values in each. Alone in a set it means everyone in those places. Beside `flag_account` or `flag_group` it limits that set.

| `flag_platform`    | Reaches                                       |
| ------------------ | --------------------------------------------- |
| `web`              | The website in an ordinary browser            |
| `ios`              | Every build of the iOS app                    |
| `android`          | Every build of the Android app                |
| `ios@1.2`          | That release of the app and later ones        |
| `ios-internal`     | Internal test builds of the iOS app alone     |
| `android-internal` | Internal test builds of the Android app alone |
| `ios-internal@1.2` | Internal test builds from that release on     |

The Android app reports no release, so `android@…` reaches nobody there yet. Other flags refuse `flag_platform`, because their owners don't ask with a client.

The web app sends `x-zolvery-client` with every API request. `clientIn()` in `apps/web/src/app/shell.ts` decides it and `clientOf()` in `core/http.ts` reads it. Embeds, widgets, chat, and callers that send nothing are `other` and get none of these flags. Callers can claim any client, so never rely on this to protect anything.

Owners ask with the request: `flags.on(FLAG, flags.subject(actor, req))`, which fits `shown` as `(actor, req) => …`. Without a client `on` is false. Use `granted` for background work and for judging other players. `everyone` and `anyone` ignore platforms too. `webOnly` says whether the public gets the flag on the website alone, as the privacy policy tells. Give notifications `reaches` and `webOnly` so they follow the same limits.

### Internal builds

To try a flag in the apps before the stores have it, give it `flag_platform` equals `web`, `ios-internal`, and `android-internal`. Keep `web` in the list, because the condition replaces the flag's usual places. See [the decision](../../../../docs/decisions/2027-01-01-internal-build-flags.md).

Only builds cut for internal testing carry the `internal` channel:

- iOS: `apps/ios/scripts/release.sh --xcode --internal --yes`, or the **iOS** workflow with upload and internal checked. The same option locks the upload to internal TestFlight testing. The app adds `ZolveryChannel/internal` to its user agents, and the server takes an iOS channel from there alone.
- Android: the **Android** workflow with `build_type` set to `internal`. The app adds `channel=internal` to every address it opens and names `android-internal` when it links notifications. Google Play lets anyone with access promote that bundle, so never promote it.

Builds without the channel, including every one cut before it existed, stay out. While only internal builds of the apps are added, `webOnly` stays true for everyone except readers in those builds. Notifications reach those builds' devices with the usual link. To release to everyone, replace the values with `ios` and `android`.

## Remote settings

A remote setting is one JSON value for everyone, read in the same poll as flags. Declare it in `CONFIGS` in `contract.ts` and take it with `flags.configure(name, fallback, read)` during setup. `read` returns the value or why it is refused. A refused value leaves the last accepted one, which is saved beside the rules. `/moderation/settings` shows both.

In PostHog, create a remote config flag with that key, or a boolean flag on for everyone with a payload. Leave encryption off: PostHog leaves encrypted payloads out of the definitions the server reads. Anyone with the project token may be able to read the payload, so keep secrets out. Disabling or deleting it returns to the defaults.

## Source

`source.ts` is what flags need from wherever they are managed. `posthog.ts` reads `GET /flags/definitions` at start and every minute, using `POSTHOG_SECRET_KEY`. Without that key every flag is off. The server sends PostHog nothing about players, and browsers never evaluate flags. [Voice control](../voice/README.md#monitoring) can send anonymous totals, [OpenRouter](../voice/README.md#monitoring) can send a record of each model request without its content, [telemetry](../telemetry/README.md) can send totals and each flag's mode, and [website analytics](../analytics/README.md) can send events that carry no flag id.

Reads come from memory and never query. Accepted rules are saved in the database and survive restarts and outages. A definition Zolvery can't follow is refused: the last accepted rule stays and `/moderation/settings` shows why.

A flag id is `zolvery-` and 24 random hex characters, made the first time a moderator asks. Asks at the same moment get the same id. Deleting the account deletes it.

## Development and tests

Development servers ignore `POSTHOG_SECRET_KEY`. `ZOLVERY_FLAGS=zolvery-billing` turns flags on for everyone there, and `zolvery-friends:web+ios` also names where one reaches. `ZOLVERY_CONFIG='{"zolvery-plans":{}}'` sets remote settings there. `switchable()` in `testing.ts` sets rules and settings in server tests.
