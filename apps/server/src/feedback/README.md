# Feedback

Players send feedback about first-party games, with an optional screenshot, and moderators read it. An operator can also have it sent to a [webhook](#webhook). See [decision 0041](../../../../docs/decisions/0041-game-feedback.md).

- `POST /api/games/:slug/feedback` takes feedback. `GET /api/feedback`, `GET /api/feedback/:id/shot`, and `POST /api/feedback/:id/delete` are for moderators.
- `BUDGET.feedback` holds the limits. The daily limits are checked again in the guarded transaction that stores the feedback, so requests at the same moment can't pass them.
- Feedback past `FEEDBACK.keepDays`, or beyond what is kept, goes in batches. `BUDGET.feedback.kept` keeps the whole table small enough that deleting a sender's or a game's feedback fits in one transaction.
- Screenshots live in the `feedback` storage folder through `keptBlobs()` in `core/uploads.ts`.

## Metadata

Each piece of feedback keeps a `meta` object that says where and on what it was sent. Moderators see it under the message, `GET /api/feedback` returns it, and the webhook carries the same object. See the [decision](../../../../docs/decisions/2027-01-02-feedback-metadata.md).

```json
{
  "platform": "ios",
  "os": "iOS 18.6",
  "browser": "WebKit",
  "appVersion": "1.2",
  "commit": "0123456789ab",
  "gameVersion": "0123456789abcdef0123456789abcdef"
}
```

| Field         | Meaning                                                                                                                                                    |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `platform`    | `web`, `ios`, `android`, or `other`, from `clientOf()` in `core/http.ts`, which reads `x-zolvery-client` and the iOS app's user agent as release flags do. |
| `os`          | The operating system, such as `Windows` or `iOS 17.5`. A version is given only where the user agent tells a real one.                                      |
| `browser`     | The browser and its version, such as `Chrome 140`. `WebKit` inside the iOS app.                                                                            |
| `appVersion`  | The phone app's release, such as `1.2`. The Android app reports none.                                                                                      |
| `commit`      | The first 12 characters of the commit the page was built from.                                                                                             |
| `gameVersion` | Hash of the game version on screen, the same as `version`.                                                                                                 |

- Every field but `platform` and `gameVersion` is `null` when unknown. `meta` itself is `null` for feedback sent before this was kept.
- The `meta` column holds the object as JSON without `gameVersion`, which comes from the `version` column.
- `os` and `browser` are read from the user agent in `meta.ts` and hold only fixed names and version numbers. The user agent itself isn't stored.
- `pnpm build` writes the commit into the page as `<meta name="zolvery-commit">`, and the form sends it as `commit`. `scripts/commit.ts` reads it from `.git`, of which `deploy/Dockerfile.dockerignore` lets in only `HEAD`, `packed-refs`, and `refs/heads`. A build outside a checkout, or an image built from a git worktree, has none. An unusable `commit` is dropped.
- Callers can claim any of these values except `gameVersion`.

## Webhook

The server can post each new piece of feedback to one receiver the operator runs. It is off by default. See the [decision](../../../../docs/decisions/2027-01-02-feedback-webhook.md).

| Variable                  | Meaning                                                                                                          |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `FEEDBACK_WEBHOOK_URL`    | `https` address to post to. Unset, the webhook is off. In development, `http` on localhost works too.            |
| `FEEDBACK_WEBHOOK_SECRET` | Shared secret that signs each delivery, such as the output of `openssl rand -hex 32`. Required with the address. |

With only one of the two, or an unusable address, the webhook stays off and the server logs a warning. Restart the server after changing them.

### Request

```http
POST <FEEDBACK_WEBHOOK_URL>
Content-Type: application/json
X-Hub-Signature-256: sha256=<hex>
```

```json
{
  "id": 42,
  "game": "chess",
  "version": "0123456789abcdef0123456789abcdef",
  "text": "The board is cut off on my phone",
  "viewport": { "width": 390, "height": 844, "scale": 3 },
  "meta": {
    "platform": "web",
    "os": "iOS 17.5",
    "browser": "Safari 17.5",
    "appVersion": null,
    "commit": "0123456789ab",
    "gameVersion": "0123456789abcdef0123456789abcdef"
  },
  "createdAt": "2027-01-02T02:40:00.000Z",
  "screenshotUrl": "https://zolvery.com/api/feedback/42/shot/signed?exp=1798861200&sig=5bdcc146..."
}
```

| Field           | Meaning                                                                                                    |
| --------------- | ---------------------------------------------------------------------------------------------------------- |
| `id`            | The feedback's id, a number.                                                                               |
| `game`          | The game's slug.                                                                                           |
| `version`       | Hash of the game version the player had on screen.                                                         |
| `text`          | What the player wrote, as stored.                                                                          |
| `viewport`      | Window `width` and `height` in CSS pixels, and `scale` in device pixels per CSS pixel.                     |
| `meta`          | Where and on what it was sent. See [Metadata](#metadata).                                                  |
| `createdAt`     | When it was stored, in ISO 8601 UTC.                                                                       |
| `screenshotUrl` | A [signed link](#screenshot-links) to the JPEG screenshot, good for one hour. `null` without a screenshot. |

Reported mistakes arrive the same way. The body doesn't mark them or carry the puzzle's day.

### Checking the signature

`X-Hub-Signature-256` is `sha256=` followed by the lowercase hex HMAC-SHA256 of the raw request body, keyed with `FEEDBACK_WEBHOOK_SECRET`, in the same format GitHub webhooks use. Check it against the bytes received, before parsing them.

```js
import { createHmac, timingSafeEqual } from 'node:crypto';

function genuine(rawBody, header, secret) {
  const want = Buffer.from(`sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`);
  const got = Buffer.from(header ?? '');
  return got.length === want.length && timingSafeEqual(got, want);
}
```

### Screenshot links

`GET /api/feedback/:id/shot/signed?exp=<unix>&sig=<hex>` serves one screenshot. The server reads the file from its own storage, on disk or in S3, so the receiver needs no access to the bucket. The link starts with `ORIGIN`.

- `exp` is when the link expires, in Unix seconds, one hour after it was made.
- `sig` is the lowercase hex HMAC-SHA256 of `<id>:<exp>`. Its key is derived from `FEEDBACK_WEBHOOK_SECRET` with HKDF-SHA256 (no salt, info `zolvery feedback screenshot link`, 32 bytes), apart from the key that signs deliveries.
- The link needs no sign-in. An expired link or a missing or wrong signature gets 403. A valid link gets 404 once the feedback is deleted. The route exists only while the webhook is on.
- `GET /api/feedback/:id/shot` still serves moderators only.

### Delivery

- Delivery starts after the feedback is committed and runs in the background. Submissions never wait for it.
- Any 2xx answer counts as delivered. Each attempt has 10 seconds.
- Timeouts, connection failures, 408, 429, and 5xx are tried again after 5, 10, and 20 seconds, four attempts in all. Other answers end the delivery, and redirects aren't followed.
- Each attempt reads the feedback again and signs a fresh screenshot address. Feedback deleted meanwhile isn't sent.
- At most 2 deliveries run at once and 100 wait. `BUDGET.feedbackWebhook` holds these limits.
- Delivery is best effort. What still waits is lost when the server stops, and only feedback sent after the webhook was turned on is delivered. Everything remains at `/moderation`.
- A piece can arrive twice when an answer is lost, and pieces can arrive out of order. Skip ids already handled.

### Privacy

- The body holds no player id, name, email, IP address, or user agent. The text and the screenshot can still show names or other personal details.
- Anyone holding a `screenshotUrl` can fetch that image until it expires. Keep it out of logs. Whoever knows `FEEDBACK_WEBHOOK_SECRET` can make links to any stored screenshot, so share it only with the receiver. Changing it ends every link.
- While the webhook is on, the feedback form and the privacy page tell players that "an automated, secure internal service" receives feedback.
- Deleting feedback here doesn't reach copies the receiver kept.
- Anyone can write feedback. Treat `text` and screenshots as untrusted input.
- Server logs name only the feedback id and the outcome.
