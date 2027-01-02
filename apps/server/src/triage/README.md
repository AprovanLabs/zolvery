# Feedback triage

Lets an automated tool the operator runs read [feedback](../feedback/README.md) and hear when new feedback arrives. Both parts are off by default and are turned on separately. See the [decision](../../../../docs/decisions/2027-01-02-feedback-triage.md).

## Settings

| Variable                       | Meaning                                                                                                                    |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| `ZOLVERY_FEEDBACK_TOKEN`       | Turns on the read API. 32 to 1024 printable ASCII characters without spaces, such as the output of `openssl rand -hex 32`. |
| `ZOLVERY_FEEDBACK_WEBHOOK_URL` | `https` address that hears of new feedback. It can't hold a user name, password, or fragment.                              |
| `ZOLVERY_FEEDBACK_WEBHOOK_KEY` | The key the receiver issued, without the `Bearer ` prefix. Up to 1024 printable ASCII characters without spaces.           |
| `ZOLVERY_FEEDBACK_WEBHOOK_GAP` | Optional. Least number of minutes between two webhooks, from 1 to 1440. Defaults to 15.                                    |

The webhook needs both the address and the key. Missing settings leave that part off. Unusable or incomplete settings also leave it off and log a warning that names the setting. If the token and the key are the same, both parts stay off. Settings are read at startup, so restart the server after changing them. To revoke the token, remove or replace it and restart.

## Read API

Every request needs the header `Authorization: Bearer <token>`. A token anywhere else, such as in the query string, is ignored, and so are session cookies. The token works on these three `GET` routes only. It can't delete feedback or reach moderator routes.

| Route                               | Answers                          |
| ----------------------------------- | -------------------------------- |
| `GET /api/triage/feedback`          | A page of feedback, oldest first |
| `GET /api/triage/feedback/:id`      | One piece of feedback            |
| `GET /api/triage/feedback/:id/shot` | Its screenshot, as `image/jpeg`  |

```sh
curl -H "Authorization: Bearer $ZOLVERY_FEEDBACK_TOKEN" \
  'https://zolvery.com/api/triage/feedback?after=0&limit=20'
```

### Listing

| Parameter  | Default | Meaning                                                         |
| ---------- | ------- | --------------------------------------------------------------- |
| `after`    | `0`     | Only feedback with a greater id. `0` starts at the oldest kept. |
| `limit`    | `20`    | Pieces in one page. Values above 50 count as 50.                |
| `mistakes` | `0`     | `1` lists only reported mistakes.                               |

```json
{
  "items": [
    {
      "id": 42,
      "game": { "slug": "chess", "name": "Chess" },
      "version": "0123456789abcdef0123456789abcdef",
      "current": true,
      "viewport": { "width": 390, "height": 844, "scale": 3 },
      "text": "The board is cut off on my phone",
      "at": 1798848000000,
      "shot": "/api/triage/feedback/42/shot",
      "mistake": null
    }
  ],
  "next": 42,
  "hasMore": false
}
```

- `next` is the id to pass as `after` on the next request. It equals the `after` given when `items` is empty.
- `hasMore` is true when another page is waiting now.
- To read the backlog, start at `after=0` and follow `next` while `hasMore` is true. Keep the last `next` and pass it later to get only newer feedback.

### Fields

| Field      | Meaning                                                                                                                              |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `id`       | Increases with each piece of feedback. There can be gaps.                                                                            |
| `game`     | `slug` and `name`. `gone: true` is added when the game has left the catalog.                                                         |
| `version`  | Hash of the game version the player had on screen.                                                                                   |
| `current`  | Whether that is still the game's current version.                                                                                    |
| `viewport` | Window `width` and `height` in CSS pixels, and `scale` in device pixels per CSS pixel.                                               |
| `text`     | What the player wrote, up to 2000 characters.                                                                                        |
| `at`       | When it was sent, in milliseconds since 1970.                                                                                        |
| `shot`     | Path of the screenshot on the same origin, or `null`. Fetch it with the same header.                                                 |
| `mistake`  | `null` for ordinary feedback. For a reported mistake, `{ "day": "YYYY-MM-DD" }`, or `{ "day": null }` when no daily puzzle is known. |

### Errors

Errors are JSON with an `error` message.

| Status | Cause                                                                       |
| ------ | --------------------------------------------------------------------------- |
| 400    | A malformed, unknown, or repeated query parameter                           |
| 401    | Missing or wrong token                                                      |
| 404    | The API is off, or that feedback or screenshot doesn't exist or was deleted |
| 429    | More than 120 reads in a minute with the token                              |
| 503    | The database or file storage is briefly unavailable                         |

## Webhook

After feedback is committed, the server sends:

```http
POST <ZOLVERY_FEEDBACK_WEBHOOK_URL>
Authorization: Bearer <ZOLVERY_FEEDBACK_WEBHOOK_KEY>
Content-Type: application/json

{"type":"feedback.created","firstId":42,"lastId":45}
```

`firstId` and `lastId` bound the new feedback, both included. The body holds nothing else. The receiver should read from its own saved `next`, so that it also picks up anything an earlier webhook missed. Reading `after=firstId-1` gets only this batch.

- The first piece after a quiet spell waits 30 seconds, so a burst goes out as one webhook. Later feedback waits until the gap since the last webhook has passed and goes out together. The default gap allows at most 4 webhooks an hour.
- Any 2xx answer counts as delivered. The answer's body is ignored. Each attempt has 10 seconds.
- Timeouts, connection failures, 408, and 5xx are tried again after 10 and then 20 seconds, three attempts in all. Other answers, including 429 and redirects, end the delivery. Redirects are never followed.
- After giving up, the server logs the status and the id range. The next webhook, sent when more feedback arrives, covers that range too. The gap applies after failures as well.
- Submitting feedback never waits for the webhook.
- Waiting webhooks live in memory and are dropped when the server stops. A webhook can also arrive twice when an answer is lost. Receivers should read from their saved `next` now and then, and skip ids they have handled.

`BUDGET.triage` in `core/config.ts` holds these limits.

## Privacy

- Responses leave out the sender's id and name. The text and the screenshot can still show names or other personal details.
- While the read API is on, the feedback form and the privacy page tell players that an automated service reads feedback.
- Feedback is read straight from the `feedback` table and its storage, so it disappears from this API when it expires or is deleted. Copies the tool keeps are outside that. Keep them no longer than needed, and at most 90 days.
- Anyone can write feedback. Treat `text` and screenshots as untrusted input.
- Logs never include the token, the key, or the webhook address.
