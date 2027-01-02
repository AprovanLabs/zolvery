# Feedback

Players send feedback about first-party games, with an optional screenshot, and moderators read it. An operator can also have it sent to a [webhook](#webhook). See [decision 0041](../../../../docs/decisions/0041-game-feedback.md).

- `POST /api/games/:slug/feedback` takes feedback. `GET /api/feedback`, `GET /api/feedback/:id/shot`, and `POST /api/feedback/:id/delete` are for moderators.
- `BUDGET.feedback` holds the limits. The daily limits are checked again in the guarded transaction that stores the feedback, so requests at the same moment can't pass them.
- Feedback past `FEEDBACK.keepDays`, or beyond what is kept, goes in batches. `BUDGET.feedback.kept` keeps the whole table small enough that deleting a sender's or a game's feedback fits in one transaction.
- Screenshots live in the `feedback` storage folder through `keptBlobs()` in `core/uploads.ts`.

## Webhook

The server can post new feedback to one receiver the operator runs. It is off by default. See the [decision](../../../../docs/decisions/2027-01-02-feedback-webhook.md).

| Variable                  | Meaning                                                                                                          |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `FEEDBACK_WEBHOOK_URL`    | `https` address to post to. Unset, the webhook is off. In development, `http` on localhost works too.            |
| `FEEDBACK_WEBHOOK_SECRET` | Shared secret that signs each delivery, such as the output of `openssl rand -hex 32`. Required with the address. |

With only one of the two, or an unusable address, the webhook stays off and the server logs a warning. Restart the server after changing them.

### What is sent

Only feedback from the website and the Android app goes to the webhook. Feedback from the iOS app, in any build and on any surface such as iMessage, stays with moderators. See the [decision](../../../../docs/decisions/2027-01-02-ios-feedback-stays.md).

`forwardable()` in `webhook.ts` decides from `clientOf()` in `core/http.ts`. It accepts `web` and `android` and nothing else, so a request that names no client or names `other` is kept back too. So is any request whose user agent mentions Zolvery, as every build of the iOS app does, or Apple's CFNetwork or Darwin. The same answer decides what the form tells the player: `GET /api/privacy` adds `feedbackKept` for a client whose feedback stays, and the form then says only moderators see it.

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
| `createdAt`     | When it was stored, in ISO 8601 UTC.                                                                       |
| `screenshotUrl` | A [signed link](#screenshot-links) to the JPEG screenshot, good for one hour. `null` without a screenshot. |

Reported mistakes arrive the same way and follow the same rule. The body doesn't mark them or carry the puzzle's day.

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

- The body holds no player id, name, email, or IP address. The text and the screenshot can still show names or other personal details.
- Anyone holding a `screenshotUrl` can fetch that image until it expires. Keep it out of logs. Whoever knows `FEEDBACK_WEBHOOK_SECRET` can make links to any stored screenshot, so share it only with the receiver. Changing it ends every link.
- While the webhook is on, the privacy page and the form shown to players whose feedback is forwarded say that "an automated, secure internal service" receives feedback. The privacy page says everywhere that feedback from the iOS app stays with moderators.
- Deleting feedback here doesn't reach copies the receiver kept.
- Anyone can write feedback. Treat `text` and screenshots as untrusted input.
- Server logs name only the feedback id and the outcome.
