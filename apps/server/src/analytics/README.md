# Website analytics

Optional product analytics, web analytics, session replay, heatmaps, error tracking, and web vitals for the website, sent from browsers to PostHog. See the [decision](../../../../docs/decisions/2027-01-01-website-analytics.md).

The server only hands out settings. The browser side is in `apps/web/src/analytics`.

## Turning it on

It is off unless `ZOLVERY_ANALYTICS` is set. `POSTHOG_PROJECT_TOKEN` alone does nothing here, because [voice control](../voice/README.md#monitoring) uses the same token.

| `ZOLVERY_ANALYTICS` | Behavior                                                                                         |
| ------------------- | ------------------------------------------------------------------------------------------------ |
| unset or `off`      | Nothing loads and the content security policy stays closed.                                      |
| `ask`               | Nothing loads or is sent until the visitor chooses Allow.                                        |
| `notice`            | On at once for browsers in US time zones, with a notice that offers Turn off. Elsewhere it asks. |

The question appears on the home page, browsing pages, and the setup screen of a game, and waits everywhere else. It steps aside while a dialog or toast is open, while someone types, and when it would cover a main button. Both modes honor Global Privacy Control and Do Not Track, and both put a switch on `/privacy` and `/account`. `ZOLVERY_ANALYTICS_REPLAY` sets the share of sessions recorded.

Development servers and servers whose `ORIGIN` is localhost ignore the setting. Automated browsers (`navigator.webdriver`) never load it.

### In PostHog

Before turning it on:

1. Enable session replay and autocapture in the project. Both need the project setting as well as the code. Heatmaps, web vitals, dead clicks, and exception capture are switched on in code.
2. On a paid plan, set billing limits for product analytics, session replay, and error tracking to keep within the free allowance. The free plan stops ingesting by itself. Limits cover the whole organization, so reaching one also stops voice totals.
3. Turn on **Discard client IP data**. The privacy page says PostHog may store IP addresses, which covers either choice.
4. Add the site's origin to the authorized URLs in the project settings, and make sure any replay triggers or authorized domains in an older project include it. On the free plan PostHog keeps heatmaps for up to three exact pages, without wildcards. List them in the heatmap capture settings or save a heatmap for each. The site refuses to be framed, so PostHog shows heatmaps over a screenshot or a recording.
5. Check retention. The privacy page promises up to 30 days for recordings and up to a year for everything else, which matches the free plan. Change that text in `apps/web/src/analytics/index.tsx` if the project keeps data longer.
6. Update the date at the top of `/privacy` (`apps/web/src/privacy/index.tsx`) in the release that turns it on.

Every event carries `app = zolvery-web`, so a shared project can filter on it.

## Where it never runs

`openWeb()` in `apps/web/src/app/shell.ts` rules out the iOS app, its iMessage extension, the Android app, older builds of either, pages opened from widgets, Android web views, embeds, and the page where an app's sign-in ends. One sign is enough for the rest of that tab's life.

## What is sent

- `$pageview` and `$pageleave`, with `route` and, for public games, `game`.
- `game started`, `game resumed`, and `game finished`, with `game` and `mode`.
- `rating asked`, `rating dismissed`, and `game rated`, with `game`. The last adds `rating` (`like` or `dislike`) and `source` (`prompt` or `about`). Other features send events through `track()` in `state.ts`.
- `$autocapture`, `$rageclick`, `$dead_click`, and heatmaps on pages that may be recorded, with only the tag, classes, and cleaned link of what was clicked.
- `$exception` for uncaught errors, pages that fail to draw (`source = page`), and games that fail (`source = rules` or `view`).
- `$web_vitals`.
- Recordings of sampled sessions.
- With [telemetry](../telemetry/README.md) on, totals of use, speed, and failures from sampled visits, without the visitor's id.

Visitors are anonymous. Nothing calls `identify`, person profiles are off, and signing out starts a new visitor. `signed_in` says only whether someone was signed in. Events ask PostHog to skip geolocation.

## Privacy rules

- `scrub.ts` lists every page. Addresses keep a slug only for games in the public catalog. Every other parameter is sent as its placeholder, such as `/invite/:token`, and query strings keep only `utm_*`. Unknown pages are `/other`. Add new pages to `PAGES`; a test fails when one written as a literal is missing.
- `gate.ts` passes a fixed list of SDK events and cleans all of them.
- Recordings cover only pages marked `record` in `PAGES`. They stop before any other page draws.
- In recordings all inputs are masked and all text is masked unless an ancestor has `data-replay="show"`. `hide` masks again inside that, and `block` leaves the element out. Shared components take a `replay` prop. Mark only what reads the same for every visitor.
- Attributes pass an allowlist in `mask.ts`. Images are kept only for app assets and game icons inside `show`.
- Game frames and canvases are blocked, so games appear as empty boxes. Console logs and network requests are not recorded.

## Cost

The SDK is a separate chunk loaded after the page is idle, and only for visitors who take part. One browser sends at most 400 events, 15 errors, and 100 batches of telemetry a day (`DAILY` in `gate.ts`). Lower `ZOLVERY_ANALYTICS_REPLAY` as traffic grows.
