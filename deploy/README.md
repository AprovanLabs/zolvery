# Hosting Zolvery

Zolvery is served at `https://zolvery.com`. It runs as one container on a shared Docker host, behind a reverse proxy that terminates TLS. The container serves the site, the API, game frames, and WebSockets on port 3700, and keeps all its data in one volume.

## Production

Aprovan hosts production and handles DNS, certificates, the proxy, rollouts, and backups. Its setup is in [`infra/aws/box/zolvery`](https://github.com/AprovanLabs/aprovan/tree/main/infra/aws/box/zolvery) in AprovanLabs/aprovan, added by [aprovan#292](https://github.com/AprovanLabs/aprovan/pull/292). This repository supplies the image, `compose.yml`, and the `zolvery-backup` command.

- **Rollouts.** Aprovan runs every rollout. Ask Aprovan for each one and name the commit.
- **Traffic.** The host passes TLS through to a Caddy instance of Zolvery's own, which follows `zolvery.caddy`, hides `/health`, and sets `X-Forwarded-For`. `www.zolvery.com` redirects to `https://zolvery.com`. Keep `TRUSTED_PROXIES` at `private`. Outbound HTTPS is open.
- **Backups.** Aprovan takes a backup with `zolvery-backup` every day and before each rollout, and keeps it in S3 for 30 days. `deploy/backup.sh` is unused in production. The privacy page tells players that deleted data can stay in backups for up to 30 days, and the server remembers deletions for 40.

### Changes that need Aprovan's agreement

Get Aprovan's agreement before changing any of these:

- `deploy/compose.yml`. Aprovan deploys with this file and refuses one that raises the limits, publishes a port, or leaves its network.
- The `zolvery-backup` interface. `create` writes the archive to stdout, and `restore` reads it from stdin, verifying only until `--yes` is given. Aprovan takes exit code 2 from `migrate` to mean a release without remote storage, so `migrate` must never exit 2, and every release with it accepts `restore --yes --rebuild-schema`. The host also looks for `.backup/swapping` in the volume to recognize an interrupted restore.
- `deploy/zolvery.caddy`. Aprovan's Caddy configuration follows it and has to be updated to match.
- `FRAME_ORIGIN`. Production uses `https://frames.zolvery.com` once Aprovan has routed that hostname. See [Frame origin](#frame-origin).

## Files

| File                  | Purpose                                                                        |
| --------------------- | ------------------------------------------------------------------------------ |
| `Dockerfile`          | The image. Build context is the repository root.                               |
| `compose.yml`         | The service, its limits, health check, and volume.                             |
| `zolvery.env.example` | Settings for the server.                                                       |
| `zolvery.caddy`       | An example Caddy site.                                                         |
| `backup.sh`           | Backup and restore for a Compose deployment of your own. Unused in production. |
| `backup-cli.ts`       | The `zolvery-backup` command in the image.                                     |
| `command.ts`          | What each `zolvery-backup` command does.                                       |
| `smoke.sh`            | Builds the image and tests it under its limits.                                |

## Run it yourself

These steps are for a host of your own. Aprovan's tooling does them in production.

Build the image away from a small host, for the host's architecture. The image carries an esbuild binary for that architecture.

```sh
tag=zolvery:$(git rev-parse --short=12 HEAD)
docker build --platform linux/amd64 -f deploy/Dockerfile -t "$tag" .
docker save "$tag" | gzip | ssh host 'gunzip | sudo docker load'
```

Copy `compose.yml`, `backup.sh`, and `zolvery.env.example` to a private folder on the host, such as `/srv/zolvery`, and run there:

```sh
echo "ZOLVERY_IMAGE=zolvery:<commit>" > .env
install -m 600 zolvery.env.example zolvery.env   # then edit it
docker network create zolvery                    # once; attach the proxy to it too
docker compose up -d --wait
```

Compose never pulls the image and publishes no port. The proxy joins the same network and forwards to `zolvery:3700`.

## Settings

### Compose (`.env`)

| Variable          | Default   | Meaning                                                              |
| ----------------- | --------- | -------------------------------------------------------------------- |
| `ZOLVERY_IMAGE`   | required  | The loaded image to run.                                             |
| `ZOLVERY_NETWORK` | `zolvery` | Existing Docker network shared with the proxy.                       |
| `ZOLVERY_CPUS`    | `0.5`     | CPU ceiling in cores. See [Limits](#limits).                         |
| `KEEP_BACKUPS`    | `14`      | Dated backups `backup.sh create` keeps. Set it in the calling shell. |

### Server (`zolvery.env`)

Every variable in this file reaches the server.

| Variable                                     | Default                         | Meaning                                                                                                                                                                                                                                                                                                                       |
| -------------------------------------------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ORIGIN`                                     | required                        | Public origin: `https://zolvery.com` in production. The server derives links, secure cookies, and its cross-site check from it.                                                                                                                                                                                               |
| `COGNITO_POOL_ID`                            | unset                           | Players' Cognito user pool, such as `us-east-2_AbC123`.                                                                                                                                                                                                                                                                       |
| `COGNITO_CLIENT_ID`                          | unset                           | That pool's app client, which has no secret.                                                                                                                                                                                                                                                                                  |
| `COGNITO_SOCIAL_CLIENT_ID`                   | unset                           | A second client of that pool that offers [Apple and Google sign-in](../apps/server/src/auth/README.md#apple-and-google-sign-in).                                                                                                                                                                                              |
| `SIGN_IN_PROVIDERS`                          | unset                           | Outside sign-in to offer: `apple` or `apple,google`. Needs `COGNITO_SOCIAL_CLIENT_ID`, and for `apple` the `APPLE_SIGNIN_*` settings.                                                                                                                                                                                         |
| `APPLE_SIGNIN_CLIENT_ID`                     | unset                           | Services ID for Sign in with Apple. With the two settings below and `APPLE_TEAM_ID`, deleting an account ends its Apple connection.                                                                                                                                                                                           |
| `APPLE_SIGNIN_KEY_ID`                        | unset                           | Id of the Sign in with Apple key.                                                                                                                                                                                                                                                                                             |
| `APPLE_SIGNIN_PRIVATE_KEY`                   | unset                           | Contents of that key's `.p8` file, in the same form as `APNS_PRIVATE_KEY`.                                                                                                                                                                                                                                                    |
| `COGNITO_DOMAIN`                             | unset                           | The pool's login domain, such as `https://name.auth.us-east-2.amazoncognito.com` or `https://auth.example.com`.                                                                                                                                                                                                               |
| `COGNITO_ADMIN_DELETE`                       | unset                           | `1` lets the server [remove the Cognito users of expired suspensions](../apps/server/src/auth/README.md#removing-cognito-users-without-their-owners). Needs AWS credentials allowed `cognito-idp:ListUsers` and `cognito-idp:AdminDeleteUser` on the pool. Stays off without them.                                            |
| `ZOLVERY_MODERATOR`                          | unset                           | Verified email of the account that becomes the first moderator.                                                                                                                                                                                                                                                               |
| `ZOLVERY_PUBLIC_CONTENT`                     | `limited`                       | Freest [player content](../docs/game-tags.md#public-entries) a listed first-party game may show the public through a vote board: `none`, `limited`, or `free`. Games beyond it stay unlisted, except text games a moderator relists under [entry screening](../apps/server/src/screening/README.md).                          |
| `PRIVACY_CONTACT`                            | unset                           | Email address or https link shown on `/support`, `/privacy`, and `/terms` for help and private questions. App stores expect one. When unset, those pages point only to GitHub issues.                                                                                                                                         |
| `ANDROID_CERT_SHA256`                        | unset                           | Comma-separated SHA-256 certificate fingerprints published at `/.well-known/assetlinks.json`. See [Android](../apps/android/README.md#asset-links).                                                                                                                                                                           |
| `ANDROID_PACKAGE`                            | `app.aprovan.zolvery`           | Comma-separated Android application ids that those fingerprints vouch for.                                                                                                                                                                                                                                                    |
| `APPLE_TEAM_ID`                              | unset                           | Ten-character Apple Developer team id. Publishes `/.well-known/apple-app-site-association`, so the iPhone app opens this site's links.                                                                                                                                                                                        |
| `APNS_KEY_ID`                                | unset                           | Id of the APNs key that sends [turn notifications](../apps/server/src/notifications/README.md#apns) to the iPhone app. Needs `APNS_PRIVATE_KEY` and `APPLE_TEAM_ID`.                                                                                                                                                          |
| `APNS_PRIVATE_KEY`                           | unset                           | Contents of that key's `.p8` file on one line: its base64 body, or the whole PEM with `\n` for line breaks.                                                                                                                                                                                                                   |
| `FCM_SERVICE_ACCOUNT`                        | unset                           | JSON key of a Google service account allowed to send [notifications](../apps/server/src/notifications/README.md#fcm) to the Android app, in standard base64 on one line. Needs `FCM_ANDROID_APP_ID` and `FCM_ANDROID_API_KEY`.                                                                                                |
| `FCM_ANDROID_APP_ID`                         | unset                           | `mobilesdk_app_id` from `google-services.json`. The server gives it to the app.                                                                                                                                                                                                                                               |
| `FCM_ANDROID_API_KEY`                        | unset                           | API key from `google-services.json`, restricted to the Firebase Installations and FCM Registration APIs. The server gives it to the app.                                                                                                                                                                                      |
| `SEED_SECRET`                                | generated                       | Secret behind daily seeds. When unset, one is generated and stored in the database, so backups carry it. Changing it changes daily puzzles.                                                                                                                                                                                   |
| `FRAME_ORIGIN`                               | unset                           | Separate origin for game frames: `https://frames.zolvery.com` in production. Keeps saved games reliably offline. Must use another host than `ORIGIN`.                                                                                                                                                                         |
| `TRUSTED_PROXIES`                            | `private` in the image          | Addresses or CIDR ranges of proxies whose `X-Forwarded-For` is believed. `private` means loopback and private ranges, and is what production uses. Empty trusts none.                                                                                                                                                         |
| `STUN_URLS`                                  | `stun:stun.cloudflare.com:3478` | Comma-separated STUN servers that players' browsers ask for their address at casual tables. `off` uses none. The server itself doesn't contact them. Update `/privacy` if you choose another provider.                                                                                                                        |
| `OPENROUTER_API_KEY`                         | unset                           | OpenRouter key that turns on [AI help](../apps/server/src/assist/README.md) for moderators and invited makers. Unset leaves it off.                                                                                                                                                                                           |
| `ZOLVERY_AI_BUDGET`                          | `2`                             | Dollars a day that key may spend, up to 50.                                                                                                                                                                                                                                                                                   |
| `ZOLVERY_AI_MODEL`                           | `anthropic/claude-sonnet-5.6`   | Anthropic or OpenAI model for new games. Set alone, it answers everything. [Choosing a model](../apps/server/src/assist/README.md#choosing-a-model) compares cheaper ones.                                                                                                                                                    |
| `ZOLVERY_AI_PRICE`                           | known for a few models          | Highest price paid, as `input,output` in dollars per million tokens, such as `2,10`. Required for models other than `anthropic/claude-opus-5.6`, `-opus-5.5`, `-sonnet-5.6`, `-sonnet-5.5`, `-haiku-5.5`, `openai/gpt-6.2-sol`, `openai/gpt-6.1-terra`, and `openai/gpt-6-luna`. Only these two vendors.                      |
| `ZOLVERY_AI_STANDARD_MODEL`                  | `openai/gpt-6.1-terra`          | Cheaper model for shorter changes.                                                                                                                                                                                                                                                                                            |
| `ZOLVERY_AI_STANDARD_PRICE`                  | known for a few models          | Price of that model, in the form of `ZOLVERY_AI_PRICE`.                                                                                                                                                                                                                                                                       |
| `ZOLVERY_AI_ICON_MODEL`                      | `ZOLVERY_AI_STANDARD_MODEL`     | Model that draws game icons. Unset, it is the model for shorter changes.                                                                                                                                                                                                                                                      |
| `ZOLVERY_AI_ICON_PRICE`                      | known for a few models          | Price of that model, in the form of `ZOLVERY_AI_PRICE`.                                                                                                                                                                                                                                                                       |
| `ZOLVERY_AI_PAID_KEY`                        | unset                           | Separate OpenRouter key for Zolvery Max subscribers. Setting it puts Max on sale where paid plans are on, and lets makers spend credits on [generated puzzles](../apps/server/src/generate/README.md#makers-games).                                                                                                           |
| `ZOLVERY_AI_PAID_BUDGET`                     | grows with subscribers          | Dollars a day all subscribers may spend, up to 1000. Unset, it grows with their number from $5 to $100.                                                                                                                                                                                                                       |
| `ZOLVERY_GENERATE_BUDGET`                    | unset                           | Dollars per day, up to 10, that [generated dailies](../apps/server/src/generate/README.md) for official games may spend. Setting it lets moderators ask for puzzles. Nothing is generated unasked. Needs a key.                                                                                                               |
| `ZOLVERY_GENERATE_KEY`                       | `OPENROUTER_API_KEY`            | Separate OpenRouter key for generated dailies. Use it to generate without turning on AI help.                                                                                                                                                                                                                                 |
| `ZOLVERY_GENERATE_MODEL`                     | `anthropic/claude-opus-5.6`     | OpenRouter model from Anthropic or OpenAI for generated dailies. A game's generator may name its own.                                                                                                                                                                                                                         |
| `ZOLVERY_GENERATE_PRICE`                     | known for a few models          | Price of that model, in the form of `ZOLVERY_AI_PRICE`.                                                                                                                                                                                                                                                                       |
| `ZOLVERY_GENERATE_GAMES`                     | all                             | Comma-separated slugs of the games to generate for, such as `crossword`.                                                                                                                                                                                                                                                      |
| `ZOLVERY_GENERATE_APPROVAL`                  | `1`                             | Holds every generated puzzle until a moderator approves it. `0` schedules them at once.                                                                                                                                                                                                                                       |
| `ZOLVERY_BACKFILL_BUDGET`                    | `0`                             | Dollars that may ever be spent generating [past days](../apps/server/src/generate/README.md#past-days) for the archive, up to 25. Separate from the daily budget and needs it on.                                                                                                                                             |
| `ZOLVERY_VOICE_KEY`                          | `OPENROUTER_API_KEY`            | Separate key for [voice control](../apps/server/src/voice/README.md). With `ZOLVERY_VOICE_URL` it is sent to that server only.                                                                                                                                                                                                |
| `ZOLVERY_VOICE_MODEL`                        | `typesafe/jev-1.16`             | Decision model for voice control. Its provider's terms must allow players aged 13 and up.                                                                                                                                                                                                                                     |
| `ZOLVERY_VOICE_PRICE`                        | known for that one              | Dollars per million input tokens of another model.                                                                                                                                                                                                                                                                            |
| `ZOLVERY_VOICE_URL`                          | unset                           | Address of a self-hosted decisions endpoint for voice control, used in place of OpenRouter.                                                                                                                                                                                                                                   |
| `ZOLVERY_SCREENING_KEY`                      | `OPENROUTER_API_KEY`            | Separate OpenRouter key for [entry screening](../apps/server/src/screening/README.md).                                                                                                                                                                                                                                        |
| `POSTHOG_SECRET_KEY`                         | none                            | PostHog project secret API key (`phs_`) with `feature_flag:read`, for [release flags](../apps/server/src/flags/README.md) such as `zolvery-billing`. Without it every flag is off.                                                                                                                                            |
| `POSTHOG_HOST`                               | `https://us.i.posthog.com`      | PostHog API host. `https://eu.i.posthog.com` is also accepted.                                                                                                                                                                                                                                                                |
| `POSTHOG_PROJECT_TOKEN`                      | none                            | PostHog project token (`phc_`) for sending anonymous totals of [voice control](../apps/server/src/voice/README.md#monitoring) use and spend, for [website analytics](../apps/server/src/analytics/README.md), and for [telemetry](../apps/server/src/telemetry/README.md). Alone it turns on neither analytics nor telemetry. |
| `ZOLVERY_ANALYTICS`                          | `off`                           | Turns on [website analytics](../apps/server/src/analytics/README.md) through PostHog. `ask` waits for each visitor's consent. `notice` starts on for visitors in US time zones and asks elsewhere. Needs `POSTHOG_PROJECT_TOKEN`. Ignored in development and on localhost.                                                    |
| `ZOLVERY_ANALYTICS_REPLAY`                   | `0.5`                           | Share of website sessions recorded, from `0` to `1`.                                                                                                                                                                                                                                                                          |
| `ZOLVERY_TELEMETRY`                          | `off`                           | `posthog` sends [telemetry](../apps/server/src/telemetry/README.md) over OTLP: totals of use, speed, and errors, and sampled traces. Needs `POSTHOG_PROJECT_TOKEN`. With `ZOLVERY_ANALYTICS`, consenting browsers send totals too. An address on localhost sends to an OTLP receiver there.                                   |
| `ZOLVERY_TELEMETRY_SAMPLE`                   | `0.1`                           | Share of website requests traced and of consenting visits measured in the browser, from `0` to `1`.                                                                                                                                                                                                                           |
| `ZOLVERY_RELEASE`                            | the web build id                | Name of this release in telemetry, such as a commit.                                                                                                                                                                                                                                                                          |
| `ZOLVERY_INSIGHTS`                           | `off`                           | `posthog` sends daily [play totals](../apps/server/src/insights/README.md) across all players to PostHog. Needs `POSTHOG_PROJECT_TOKEN`.                                                                                                                                                                                      |
| `ZOLVERY_INSIGHTS_PLATFORMS`                 | `off`                           | `on` splits those totals by platform and counts games started from chat. Check the store privacy labels first.                                                                                                                                                                                                                |
| `ZOLVERY_INSIGHTS_PLANS`                     | `off`                           | `on` splits those totals by paid plan. Check the store privacy labels first.                                                                                                                                                                                                                                                  |
| `STRIPE_SECRET_KEY`                          | none                            | Secret or restricted Stripe key for paid plans. Opening paid plans to everyone needs a live key. Only test keys work while the subscription terms are a draft.                                                                                                                                                                |
| `STRIPE_WEBHOOK_SECRET`                      | none                            | Signing secret of the Stripe webhook endpoint.                                                                                                                                                                                                                                                                                |
| `STRIPE_PRICES`                              | none                            | Stripe price for each offer, such as `pro-month=price_a,pro-year=price_b,max-month=price_c,max-year=price_d`.                                                                                                                                                                                                                 |
| `ZOLVERY_DB`                                 | `sqlite`                        | Where the database lives: `sqlite` in `DATA_DIR`, or `dsql`. See [Remote storage](#remote-storage).                                                                                                                                                                                                                           |
| `ZOLVERY_DSQL_ENDPOINT`                      | unset                           | Hostname of the Aurora DSQL cluster, such as `<id>.dsql.us-east-2.on.aws`. Required with `dsql`.                                                                                                                                                                                                                              |
| `ZOLVERY_DSQL_USER`                          | `zolvery`                       | Database role to connect as.                                                                                                                                                                                                                                                                                                  |
| `ZOLVERY_DSQL_SCHEMA`                        | `zolvery`                       | Schema that holds every table.                                                                                                                                                                                                                                                                                                |
| `ZOLVERY_STORAGE`                            | `local`                         | Where stored files live: `local` in `DATA_DIR`, or `s3`. See [Files in S3](#files-in-s3).                                                                                                                                                                                                                                     |
| `ZOLVERY_S3_BUCKET`                          | unset                           | Bucket for stored files, without dots. Required with `s3`.                                                                                                                                                                                                                                                                    |
| `ZOLVERY_S3_REGION`                          | unset                           | That bucket's region, such as `us-east-2`. Required with `s3`.                                                                                                                                                                                                                                                                |
| `ZOLVERY_S3_PREFIX`                          | empty                           | Optional prefix for every key.                                                                                                                                                                                                                                                                                                |
| `ZOLVERY_S3_ENDPOINT`                        | AWS                             | Address of an S3-compatible service, reached by path.                                                                                                                                                                                                                                                                         |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | unset                           | Key of an IAM user limited to the bucket and cluster. Required with `s3` or `dsql`.                                                                                                                                                                                                                                           |
| `AWS_SESSION_TOKEN`                          | unset                           | Token that goes with temporary AWS credentials.                                                                                                                                                                                                                                                                               |
| `ZOLVERY_MAIL_FROM`                          | unset                           | Address the server sends [email](../apps/server/src/mail/README.md) from through Amazon SES, such as `no-reply@zolvery.com`, in the region of `COGNITO_POOL_ID`. Needs AWS credentials allowed `ses:SendEmail`. Email stays off without them.                                                                                 |
| `ZOLVERY_REPORT_EMAIL`                       | unset                           | Address that gets [report alerts](../apps/server/src/moderation/README.md#email-alerts) and alerts about suspended accounts. Alerts are off without it.                                                                                                                                                                       |
| `FEEDBACK_WEBHOOK_URL`                       | unset                           | `https` address that receives new player [feedback](../apps/server/src/feedback/README.md#webhook) from the website and the Android app. Needs `FEEDBACK_WEBHOOK_SECRET`. Off without it.                                                                                                                                     |
| `FEEDBACK_WEBHOOK_SECRET`                    | unset                           | Shared secret that signs feedback webhook deliveries and their screenshot links with HMAC-SHA256.                                                                                                                                                                                                                             |

Set all three `STRIPE_*` values or none. [Billing](../apps/server/src/billing/README.md) lists the setup in Stripe. After a restore, the server compares subscriptions with Stripe's as it starts.

Set all three of `COGNITO_POOL_ID`, `COGNITO_CLIENT_ID`, and `COGNITO_DOMAIN` or none. Without them everyone plays as a guest. `node apps/server/src/auth/provision.ts --origin https://zolvery.com` creates a pool used only by Zolvery and prints the values. It needs Node 24.2 or later and AWS CLI v2, and fails if it can't read from AWS. Its client allows the callback `https://zolvery.com/api/auth/callback` and the sign-out address `https://zolvery.com/`. See [accounts](../apps/server/src/auth/README.md). Sign-in needs no AWS credentials. [Apple and Google sign-in](../apps/server/src/auth/README.md#apple-and-google-sign-in) adds a second client and stays off until `SIGN_IN_PROVIDERS` is set.

Cognito's built-in email sender allows 50 emails a day, shared by every pool in the AWS account. Before wide public sign-up, [move to Amazon SES](../apps/server/src/auth/README.md#email-through-amazon-ses) with `provision.ts --ses zolvery.com`. The switch keeps the pool and needs no server settings. `--branded-email` then [adds the logo](../apps/server/src/auth/README.md#branded-email) to the emails.

AI help spends at most `ZOLVERY_AI_BUDGET` a day across moderators and makers and half of that per maker, tracked in the database. Subscribers spend separately through `ZOLVERY_AI_PAID_KEY`. Give each key its own credit limit at OpenRouter as a second safeguard, since restoring a backup forgets later spending. OpenRouter also limits the spending in progress across a whole account with a low balance, so heavy use of another key on that account can delay or refuse AI help. If OpenRouter raises a model's price above `ZOLVERY_AI_PRICE`, calls fail until that setting is raised.

Generated dailies for official games spend separately, up to `ZOLVERY_GENERATE_BUDGET` a day, and only when a moderator asks. Makers' generated puzzles spend through `ZOLVERY_AI_PAID_KEY`. Without a key the `ZOLVERY_GENERATE_*` settings are ignored. Give `ZOLVERY_GENERATE_KEY` its own credit limit too.

Voice control spends up to $5 a day from `OPENROUTER_API_KEY` once its flag is on. Moderators change that ceiling on `/moderation/settings`.

Entry screening spends up to $1 a day once its flag is on, and moderators change that ceiling in the same place. New entries stay hidden while the budget or the key's credit is spent, so give `ZOLVERY_SCREENING_KEY` a limit of its own.

### Fixed by the image or Compose

| Variable                   | Value             | Meaning                                                             |
| -------------------------- | ----------------- | ------------------------------------------------------------------- |
| `NODE_ENV`                 | `production`      | Requires `ORIGIN` and refuses development sign-in.                  |
| `HOST`, `PORT`             | `0.0.0.0`, `3700` | Where the server listens inside the container.                      |
| `DATA_DIR`                 | `/data`           | Database, locks, and local stored files.                            |
| `ZOLVERY_DEV`              | `0`               | Development sign-in. Only for localhost, and refused in production. |
| `MALLOC_ARENA_MAX`         | `2`               | Limits glibc arenas to save memory.                                 |
| `GOMEMLIMIT`, `GOMAXPROCS` | `30MiB`, `1`      | Set by the server for the compiler. Leave them alone.               |

`API` is for `pnpm dev`. With `ZOLVERY_DEV`, `ZOLVERY_PUBLIC_CONTENT` defaults to `free`. `ZOLVERY_AI_FAKE` set to `1` gives development a stand-in model, for voice control and entry screening too, and is ignored without `ZOLVERY_DEV`. So is `ZOLVERY_FLAGS`, a comma-separated list of [flags](../apps/server/src/flags/README.md) to turn on, and `ZOLVERY_CONFIG`, a JSON object of remote settings by name.

### Database tests

`pnpm test:pg` uses `ZOLVERY_TEST_POSTGRES`, a `postgres://` address. `pnpm test:dsql` and `pnpm test:storage` use the `ZOLVERY_DSQL_*` and `AWS_*` settings above. These commands set `ZOLVERY_TEST_DB` and `ZOLVERY_TEST_S3` themselves. See the [database notes](../apps/server/src/core/db/README.md).

## Reverse proxy

[`zolvery.caddy`](zolvery.caddy) meets these requirements for Caddy.

- **TLS and hostname.** Serve `ORIGIN` over HTTPS and forward every path unchanged to `zolvery:3700`. Sign-in, the installable app, and Android all need HTTPS. Requests that change data are refused unless the browser's `Origin` equals `ORIGIN`, so redirect other hostnames to it.
- **WebSockets.** Pass WebSocket upgrades on `/api/live`, keeping the query string, `Origin`, and `Cookie`. Clients ping every 20 seconds and the server every 25, so allow at least 60 seconds idle. Up to 120 sockets stay open. Without WebSockets, tables fall back to polling.
- **Headers in.** Preserve `Host`, `Origin`, `Cookie`, `Authorization`, and `Accept-Encoding`. Set `X-Forwarded-For` to the client's address and discard any value the client sent. Caddy does both by default.
- **Headers out.** Pass the server's `Content-Security-Policy`, `Cache-Control`, `Cross-Origin-Resource-Policy`, `Referrer-Policy`, and `Set-Cookie` through untouched. Don't add `X-Frame-Options` or a second policy: `/embed/*` and `/f/:hash?embed=1` must stay frameable by other sites. Don't rewrite HTML, because frame scripts are pinned by hash. Compression is fine.
- **Caching.** Respect `Cache-Control`. Never cache `/api/*` or add caching of your own to pages.
- **Phone apps.** `/.well-known/assetlinks.json` and `/.well-known/apple-app-site-association` must answer 200 over HTTPS with no redirect and no sign-in in front of it. Apple must reach `POST /api/app-store/notifications` the same way, with bodies up to 128 KB. See [age assurance](../apps/server/src/consent/README.md#deploying), and turn on `COGNITO_ADMIN_DELETE` so that expired suspensions also lose their Cognito user, and `ZOLVERY_REPORT_EMAIL` for alerts about suspensions.
- **Size and time.** Accept bodies up to 1 MB. Publishing a game can take about a minute, so allow 90 seconds for a response.
- **Connections.** The server accepts 200 connections and closes idle HTTP connections after 5 seconds. Keep the proxy's idle timeout below that.
- **Errors.** When the server is down, answer 502, 503, or 504. The app reads those as offline and offers saved games. A proxy's own 503 must not be `application/json`, because that is how the server says it is busy. Pass the server's 503 through.
- **Health.** `GET /health` returns `{"ok":true}`. The host may probe it on the container's address. It can be hidden from the public.
- **Separate frame origin.** With `FRAME_ORIGIN` set, route that hostname to the same upstream with its own `Host` header. See below.

### Frame origin

`FRAME_ORIGIN` gives game frames a hostname of their own, preferably a subdomain of `ORIGIN`. Browsers keep saved games there for [offline play](../apps/web/pwa/README.md#where-frames-are-kept). Without it, everything is served from `ORIGIN`, and offline play lasts only while the browser's HTTP cache holds a game.

To turn it on:

1. Point the hostname at the same proxy and give it a certificate.
2. Forward it to `zolvery:3700` with its own `Host` header, without redirecting it to `ORIGIN`. The header rules above apply. `zolvery.caddy` adds it to the same site.
3. Set `FRAME_ORIGIN=https://frames.zolvery.com` and restart the server. No rebuild is needed.

Then check:

```sh
app=https://zolvery.com frames=https://frames.zolvery.com
curl -s $app/api/session                      # "frameOrigin":"https://frames.zolvery.com"
curl -sI $app/ | grep -i frame-src            # frame-src https://frames.zolvery.com
frame=$(curl -s $app/api/games/tic-tac-toe | jq -r .frame)
curl -sI "$frame"                             # 200, sandbox allow-scripts, frame-ancestors https://zolvery.com, immutable
curl -sI "$frame?embed=1"                     # frame-ancestors *
curl -sI $frames/f/cache                      # 200, frame-ancestors https://zolvery.com
curl -sI $frames/f/cache.js                   # 200, text/javascript
for u in $frames/ $frames/f/ $frames/api/session "$app${frame#$frames}"; do
  curl -s -o /dev/null -w '%{http_code}\n' "$u"   # 404 each
done
```

In a browser, play a game, go offline, reload, and play it again.

To turn it off, clear `FRAME_ORIGIN` and restart. Nothing in the database depends on it. Tabs already open need a reload, and saved games move back to `ORIGIN` on each player's next online visit. Clear it before deploying an image that predates the frame cache.

### Trusted proxies

The server takes its public scheme and host from `ORIGIN` and ignores `X-Forwarded-Proto` and `X-Forwarded-Host`. `X-Forwarded-For` is read only when the connecting address is in `TRUSTED_PROXIES`, from right to left up to the first untrusted hop. Features get the result from `app.clientIp(req)` and limit it with `app.clientLimit()` and `app.clientGauge()`.

`private` is safe while only the proxy shares the network. Narrow it to the proxy's address or subnet if other containers join. If a CDN sits in front of the proxy, configure the proxy to trust the CDN so that it forwards the real client. If the server can't see client addresses, every visitor shares one client's limits.

### Outbound access

With sign-in on, the container needs outbound HTTPS to `COGNITO_DOMAIN`, `cognito-idp.<region>.amazonaws.com`, and `issuer-cognito-idp.<region>.amazonaws.com`. With Sign in with Apple on, it needs `appleid.apple.com`. With AI help on, it also needs `openrouter.ai`. With release flags or telemetry on, it needs `us.i.posthog.com`. With Stripe payments on, it needs `api.stripe.com`, and Stripe must reach `POST /api/billing/webhook`. With email on, it needs `email.<region>.amazonaws.com`. With files in S3, it needs `<bucket>.s3.<region>.amazonaws.com`. With the database on DSQL, it needs TCP port 5432 to `ZOLVERY_DSQL_ENDPOINT`. `zolvery-backup` needs the same access.

[Notifications](../apps/server/src/notifications/README.md) need no settings. The server makes its own signing key and keeps it in the database. It posts over HTTPS to `fcm.googleapis.com`, `updates.push.services.mozilla.com`, `*.push.apple.com`, and `*.notify.windows.com`, and gives those services `PRIVACY_CONTACT`, or `ORIGIN` when that is unset, as a contact.

## Limits

| Resource              | Limit                                                    |
| --------------------- | -------------------------------------------------------- |
| Memory                | 200 MB, with no swap. Node's heap is capped at 96 MB.    |
| CPU                   | 0.5 cores, with half the default share under contention. |
| Processes and threads | 128                                                      |
| Connections           | 200 open, 64 requests in flight.                         |
| One client address    | 1500 requests a minute, 32 in flight, 20 WebSockets.     |
| Logs                  | Three files of 10 MB.                                    |

The CPU ceiling bounds bursts. A much lower one makes publishing exceed its time limits. When overloaded, the server answers 503. A client over its own limits gets 429 with `Retry-After`. Before that, up to 48 of its requests (64 across all clients) wait as long as 2 seconds for a slot, and 8 of its 32 slots are kept for API calls so that a burst of icons can't hold up a table. An IPv6 /64 counts as one client, and a response nobody reads for 30 seconds is dropped. The limits are in `BUDGET.client` in `apps/server/src/core/config.ts`.

The container runs as user 1000 with a read-only root filesystem, no capabilities, and no privilege escalation. Only `/data` and a 16 MB `/tmp` are writable. Docker checks `/health` every 30 seconds. Plain Docker marks a failing container unhealthy and restarts it only if the process exits.

## Data, backup, and restore

The volume `zolvery_data` holds `zolvery.db`, `deletions.jsonl`, and the folders of stored files, including `published/`. Run one server per volume. A second one refuses to start.

Production backups come from `zolvery-backup`, which Aprovan runs in a separate container on the same volume:

```sh
docker run --rm -v zolvery_data:/data "$ZOLVERY_IMAGE" zolvery-backup create > data.tar.gz
docker run --rm -i -v zolvery_data:/data "$ZOLVERY_IMAGE" zolvery-backup restore < data.tar.gz         # verifies only
docker run --rm -i -v zolvery_data:/data "$ZOLVERY_IMAGE" zolvery-backup restore --yes < data.tar.gz   # stop the server first
```

On a host of your own, `backup.sh` wraps that command:

```sh
./backup.sh create                     # backups/zolvery-<time>.tar.gz, server keeps running
./backup.sh restore <file>             # verifies the archive and changes nothing
./backup.sh restore <file> --yes       # stops, saves current data, restores, starts
```

A backup is a gzipped tar of a consistent SQLite snapshot, every stored file, and a manifest of checksums. While it runs, the server postpones deleting stored files, so each file the snapshot refers to is included. A backup needs temporary disk space about the size of the database, and a restore about the size of all the data. Archives hold email addresses and private game content. Copy them off the host and protect them. Settings in `zolvery.env` aren't included.

`deletions.jsonl` records accounts deleted in the last 40 days. A restore keeps that record and merges the backup's copy into it, and the server deletes those accounts again when it starts. It also records lifted suspensions, which the server lifts again. Keep backups for less than 40 days. The record is lost when restoring onto an empty volume or with an image that predates it. To recover an older backup on a new volume, restore the newest backup first and then the older one, so the newest record carries over. See [accounts](../apps/server/src/auth/README.md#deletion). Editor previews in `previews/` aren't backed up.

On your own host, schedule `backup.sh create` from cron or a systemd timer, and take one before each rollout.

Outside Docker, `pnpm backup create <file>` and `pnpm backup restore <file> --yes` work on `DATA_DIR`.

### Files in S3

`ZOLVERY_STORAGE=s3` keeps published games, profile pictures, feedback screenshots, and editor previews in a bucket. The database, `deletions.jsonl`, and the locks stay in `DATA_DIR`, so keep the volume. Keys match the local paths: `[prefix/]<folder>/<aa>/<sha256>`. The server serves every file itself, so the bucket stays private. Run one server per bucket or prefix.

`zolvery-backup` includes files kept in S3. Set up or move to a bucket with the commands under [Remote storage](#remote-storage).

Give the server a dedicated bucket with default encryption and a key allowed `s3:ListBucket` on the bucket and `s3:GetObject`, `s3:PutObject`, and `s3:DeleteObject` on its objects. Don't narrow `s3:ListBucket` with an `s3:prefix` condition, because S3 then answers 403 for missing files. The server refuses to start when it can't list the bucket, and answers 503 while S3 is failing. `ZOLVERY_S3_*` settings without `ZOLVERY_STORAGE=s3` are refused.

`pnpm test:s3`, with those settings in the environment, runs the storage tests against a bucket. It writes only under a prefix of its own and removes what it wrote.

### Remote storage

`ZOLVERY_DB=dsql` keeps the database on Aurora DSQL and `ZOLVERY_STORAGE=s3` keeps files in S3. Switch both together. The volume stays: it holds the locks, `deletions.jsonl`, staging for backups, and `storage.json`, which records that data lives remotely. Run one server per cluster and prefix. Give `zolvery-backup` the same storage settings and network access as the server.

Create the role and schema once as `admin`, one statement at a time, and allow the IAM user `dsql:DbConnect` on the cluster:

```sql
CREATE ROLE zolvery WITH LOGIN;
AWS IAM GRANT zolvery TO 'arn:aws:iam::<account>:user/<user>';
CREATE SCHEMA zolvery;
GRANT USAGE, CREATE ON SCHEMA zolvery TO zolvery;
```

**Commands.** Archives keep the same format, with a SQLite copy of the database and every stored file, so moving data either way is an ordinary restore.

| Command                                                | Effect                                                                                                                                                   |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `zolvery-backup create [file]`                         | Backs up the configured storage. Reading the database must finish within DSQL's 5-minute transaction limit.                                              |
| `zolvery-backup restore [file]`                        | Verifies the archive offline.                                                                                                                            |
| `zolvery-backup restore [file] --yes`                  | Replaces the configured storage's data. Stop the server first.                                                                                           |
| `zolvery-backup restore [file] --yes --rebuild-schema` | The same, and also replaces a schema newer than this release.                                                                                            |
| `zolvery-backup migrate [--yes]`                       | Lists pending schema steps, and applies them with `--yes`. Run it before each start of the server, which only checks the schema. Does nothing on SQLite. |

A restore into DSQL checks every value against DSQL's limits before changing anything, then replaces tables in batches and compares checksums. If it is interrupted, the server refuses to start until a restore completes.

**Returning to an older release.** A plain restore refuses a DSQL schema that a newer release has migrated, even partway. Run `zolvery-backup restore --yes --rebuild-schema < archive` with the older release and its settings. After checking the whole archive, it drops every table in the schema, builds this release's schema, and fills it. Everything written since the archive is lost, as in any restore. The flag changes nothing when the schema isn't newer or storage is local, so a host can pass it on every rollback. If the rebuild is interrupted, run the restore again.

**Recovering an unfinished rollout in production.** When a rollout on remote storage stops the server, Aprovan's host records the backup taken beforehand in its `migrating` marker, and removes the marker just before it next starts a server. If the rollout dies in between, or its rollback fails, the schema may be one the configured release can't back up. While the marker exists and no server runs, `deploy --restore NAME` goes ahead without a fresh backup. Normally name the recorded backup. The host accepts any other backup too, which an older release needs when the recorded one is too new for it. Whatever came after that backup is lost, and deletions stay deleted.

- `serve` restarts only the proxy and leaves the marker in place.
- Moves between local and remote storage use the host's `moving` marker. Finish an interrupted move with `deploy --storage local|cloud --restore NAME`.
- The host ignores `migrating` while a server started by hand is running. Don't start one by hand while the marker exists. Once that server stops, the marker counts again although data has changed since the recorded backup.

**Guards.** While `storage.json` exists, the server and `create` refuse local settings, and only a local `restore --yes` clears it. While `DATA_DIR` holds a local database, remote `migrate --yes` refuses and points to `restore`. On an empty volume, `migrate --yes` sets up a new installation.

**Deletions.** With S3, `deletions.jsonl` is mirrored to `[prefix/]journal/deletions.jsonl` before a deletion takes effect. Startup and restore merge the mirror back, so a replacement host keeps it.

**Moving to remote storage.**

1. Stop the server and run `create` with local settings.
2. Run `restore --yes` on that archive with remote settings. This creates the schema, copies and checks the data, writes `storage.json`, and removes the local copy.
3. Start the same release with remote settings.

Building the schema the first time can take many minutes. Neither command limits the total time, and a rerun continues an interrupted build. To build ahead while the server still runs locally, run `migrate --yes` with the remote settings and an empty scratch folder as `DATA_DIR`, then discard that folder. The later restore reuses the schema. Do this only for a cluster no server is using.

**Moving back.** Stop the server, run `create` with remote settings, run `restore --yes` with local settings, and start with local settings. Afterwards, delete what is left in the unused storage.

**Testing.** `pnpm test:storage` copies data and round-trips a backup on a real cluster and bucket. Set the `ZOLVERY_DSQL_*`, `ZOLVERY_S3_*`, and `AWS_*` settings. The schema must exist and begin with `test_`. Its tables are dropped before and after, and files go under a prefix that is removed after.

## Rollouts and rollback

Aprovan runs every production rollout, so ask for each one. Merging to `main` deploys nothing. A rollout takes a backup, replaces the server, and waits for `/health`. If the new release fails, it restores that backup and the previous release.

Stop the old container before starting the new one. `docker compose up -d --wait` does that. Migrations run at startup, or through `zolvery-backup migrate --yes` on DSQL, and only go forward. An older image refuses a database that a newer one has migrated, so roll back by restoring the backup taken before the rollout.

## App review accounts

`scripts/seed-review-account.mjs` prepares the accounts given to app store reviewers. It signs in as them through the normal sign-in page and uses only the public API. It puts the opponent on the Yacht Dice leaderboard and leaves casual Reversi and Four in a Row matches waiting on the review account, which the Latest game widget can play. Rerunning it is safe.

Keep the accounts' addresses in a file outside the repository:

```sh
REVIEW_EMAIL=reviewer@example.com
PARTNER_EMAIL=opponent@example.com
DELETE_EMAIL=deletion@example.com
REVIEW_SSM=/example/review-{n}-password
```

```sh
node --env-file=review.env scripts/seed-review-account.mjs         # prints the plan
node --env-file=review.env scripts/seed-review-account.mjs --yes
```

`REVIEW_SSM` names the SSM parameters that hold the passwords, with `{n}` standing for 1 to 3. `REVIEW_PASSWORD`, `PARTNER_PASSWORD`, and `DELETE_PASSWORD` work too. Turn `zolvery-widget-matches` on for the review account first, or pass `--no-widget` to leave a single Mancala match. The top of the script lists the other options. `e2e/seed-review-account.spec.ts` runs it against a local server.

## Moving zolvery.com from GitHub Pages

The previous site was served by GitHub Pages. This repository no longer deploys there.

- Replace the GitHub Pages `A` records for the apex and remove its `AAAA` records, which would otherwise keep sending IPv6 visitors to GitHub.
- `www.zolvery.com` is an alias of the apex. Redirect it to `https://zolvery.com`, because sign-in and requests that change data work only on `ORIGIN`.
- A certificate requested through an ACME challenge on the host can be issued only once DNS points there.
- After the move, remove the custom domain and turn off GitHub Pages in the repository settings.
- The previous service worker, also at `/sw.js`, cached nothing. Visitors get the new app on their next visit, and the new worker replaces the old one and deletes its cache. Browsers may reuse the old page for up to 10 minutes.

## Test

`deploy/smoke.sh` builds the image, runs it under these limits, publishes a game, plays matches, opens a WebSocket, applies load, and restores a backup. `pnpm ci:local` and the nightly CI run include it. It fails when the server restarts or its processes hold more than 165 MB (`anon` in the cgroup's `memory.stat`, which leaves out file cache). After any failure it prints the restart count and out-of-memory events.
