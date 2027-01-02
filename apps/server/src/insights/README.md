# Product analytics

What people play, how they play it, and whether they come back. Two sources feed PostHog, and both describe players and games in the same words. See the [decision](../../../../docs/decisions/2027-01-01-product-analytics.md).

| Source                                                           | Covers                                 | Good for                            |
| ---------------------------------------------------------------- | -------------------------------------- | ----------------------------------- |
| [Website analytics](../analytics/README.md), `app = zolvery-web` | Each visitor to the website who agreed | Segments, funnels, retention, speed |
| This feature, `app = zolvery-server`                             | Totals across everyone, apps included  | Volume, per-game returns, ratings   |

## Shared vocabulary

- `packages/kit/src/platform/insights.ts`: `segmentOf()` (`account`, `plan`, `paid`), `lineupOf()` (`opponents`, `seats`, `bots`, `bot_strength`), `paceOf()` (`live` or `turn_based`), `endingOf()` (`won`, `lost`, `draw`, `forfeited`, `done`), and `ACTIONS`, the named things players do, which [telemetry](../telemetry/README.md) counts too.
- `planOf()` is the one place analytics reads a plan. `none` means paid plans aren't in force.
- `traitsOf()` in `packages/kit/src/browse/traits.ts` describes a public game: `category`, `tag` (the leading one), `tags`, `styles`, `length`, `maker`, `players`, `max_players`, `realtime`, `in_person`, `teams`, `coop`, `has_daily`, `has_bots`, `has_online`, `has_leaderboard`, `leaderboard` (`score`, `time`, `votes`, `none`), `liked`, `liked_band`, `trending`, and `top_rated`.

## Website events

`apps/web/src/analytics/events.ts` lists every event and its properties. `scrub.ts` drops any other property. Every event carries the visitor's segment, `platform` (`web` or `installed_web`), and `tenure` (`new`, `week`, `month`, `longer`). Every event about a game, except clicks, carries its traits.

| Event                          | Properties                                                                                                                                    |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `visit started`                | `route`, `visits`, `days_away`, `load_ms`, `first_paint_ms`, `connection`                                                                     |
| `visit ended`                  | `seconds`, `pages`, `games_started`, `games_finished`, `actions` since the page was last hidden                                               |
| `signed in`, `plan changed`    | `from`                                                                                                                                        |
| `game started`, `game resumed` | `mode`, lineup, `ranked`, `again`, and at tables `pace`, `matched`, `hosting`. Starts add `open_ms` and `first_move_s`                        |
| `game finished`, `game left`   | The same with `seconds` in view, `moves`, `move_ms`, `slow_moves`. Finishes add `outcome`                                                     |
| `action`                       | `action` and `area`, with the table's game and pace where there is one                                                                        |
| `link shared`                  | `kind` (`invite`, `turn`, `game`, `leaderboard`, `entry`, `friend`, `browse`) and `how` (`sent`, `copied`, `messages`, `cancelled`, `failed`) |
| `browsed`                      | `searched`, `category`, `tag`, `players`, `length`, `ways`, `sort`, `scope`. Never the search text                                            |
| `request failed`               | `area`, `outcome`. At most five a visit                                                                                                       |

To add an event, declare it in `events.ts`, send it from `product.ts`, and check that `/privacy` covers it. Use fixed words and numbers only. An action done through the API usually needs only a line in `ACTIONS`.

## Server totals

Off unless `ZOLVERY_INSIGHTS=posthog`. It reuses `POSTHOG_PROJECT_TOKEN` and sends under the fixed id `zolvery-server`, with no person profile. Development and local servers send nothing.

Once for each finished platform day, and again with the same ids after a restart:

- `zolvery daily players`: `players`, `new_players`, `returning_players`, `week_players`, `month_players`, `games_per_player`, and the return figures below.
- `zolvery daily game`: one per public game with at least five players in 28 days. Traits, the same figures, `likes`, `dislikes`, `like_rate`, `top_dislike`, `dislike_<reason>`, and that day's matches.
- `zolvery daily matches`: matches started that day by `kind`, `opponents`, `bot_strength`, `matched`, `online`, `category`, `has_leaderboard`, and `realtime`, with `started`, `finished`, `forfeits`, `moves`, `seconds`, and `won` of `decided` matches with one person.

Return figures come from the 90-day record the [usage feature](../usage/README.md) keeps, so they cover accounts that finished a game. `repeat_rate` is the share of 28-day players who played on two or more days. `d1_rate`, `d7_rate`, and `d30_rate` follow players whose first day in the last 60 was that long ago: back the next day, back within a week, and back in the week ending on day 30. Sum `_returned` and `_cohort` over time for a weighted rate.

`zolvery activity` carries hourly counts of what happened at online tables. Sum `count`. Counts live in memory and are sent when the server stops.

`ratings.ts` reads ratings through `USAGE`, using its popularity snapshot where the server has one. Favorites are left out.

### Wider splits

Both stay off until the store privacy labels and `/privacy` have been checked for them.

- `ZOLVERY_INSIGHTS_PLATFORMS=on` adds hourly counts of actions by `platform` and of tables opened from a chat preset (`what = chat`). Chat tables are remembered in memory, so turns after a restart aren't counted as chat.
- `ZOLVERY_INSIGHTS_PLANS=on` adds `zolvery daily players` per plan while paid plans are on for everyone.

## Cost

A visit adds roughly ten events. The server sends at most about 5,400 events a day, usually a few hundred. Limits are in `BUDGET.insights`.
