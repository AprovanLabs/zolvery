# Product analytics

What people play, how they play it, and whether they come back. Two sources feed PostHog, and both describe players and games in the same words. See the [decision](../../../../docs/decisions/2027-01-01-product-analytics.md).

| Source                                                           | Covers                                 | Good for                            |
| ---------------------------------------------------------------- | -------------------------------------- | ----------------------------------- |
| [Website analytics](../analytics/README.md), `app = zolvery-web` | Each visitor to the website who agreed | Segments, funnels, retention, speed |
| This feature, `app = zolvery-server`                             | Totals across everyone, apps included  | Volume, returns, groups, popularity |

## Shared vocabulary

- `packages/kit/src/platform/insights.ts`: `segmentOf()` (`account`, `plan`, `paid`), `tenureOf()`, `lineupOf()` (`opponents`, `seats`, `bots`, `bot_strength`), `paceOf()` (`live` or `turn_based`), `endingOf()` (`won`, `lost`, `draw`, `forfeited`, `done`), and `ACTIONS`, the named things players do, which [telemetry](../telemetry/README.md) counts too.
- `planOf()` is the one place analytics reads a plan. `none` means paid plans aren't in force.
- `traitsOf()` in `packages/kit/src/browse/traits.ts` describes a public game: `category`, `tag` (the leading one), `tags`, `styles`, `length`, `maker`, `players`, `max_players`, `realtime`, `in_person`, `teams`, `coop`, `has_daily`, `has_bots`, `has_online`, `has_leaderboard`, `leaderboard` (`score`, `time`, `votes`, `none`), `liked`, `liked_band`, `trending`, and `top_rated`.

## Website events

`apps/web/src/analytics/events.ts` lists every event and its properties. `scrub.ts` drops any other property. Every event carries the visitor's segment, `platform` (`web` or `installed_web`), and `tenure` (`new`, `week`, `month`, `longer`). Every event about a game, except clicks, carries its traits.

| Event                                            | Properties                                                                                                                                    |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `visit started`                                  | `route`, `visits`, `days_away`, `load_ms`, `first_paint_ms`, `connection`                                                                     |
| `visit ended`                                    | `seconds`, `pages`, `games_started`, `games_finished`, `actions` since the page was last hidden                                               |
| `signed in`, `plan changed`                      | `from`                                                                                                                                        |
| `game started`, `game resumed`                   | `mode`, lineup, `ranked`, `again`, and at tables `pace`, `matched`, `hosting`. Starts add `open_ms` and `first_move_s`                        |
| `game finished`, `game left`                     | The same with `seconds` in view, `moves`, `move_ms`, `slow_moves`. Finishes add `outcome`                                                     |
| `rating asked`, `rating dismissed`, `game rated` | `game`. The last adds `rating` (`like` or `dislike`) and `source` (`prompt` or `about`)                                                       |
| `action`                                         | `action` and `area`, with the table's game and pace where there is one                                                                        |
| `link shared`                                    | `kind` (`invite`, `turn`, `game`, `leaderboard`, `entry`, `friend`, `browse`) and `how` (`sent`, `copied`, `messages`, `cancelled`, `failed`) |
| `browsed`                                        | `searched`, `category`, `tag`, `players`, `length`, `ways`, `sort`, `scope`. Never the search text                                            |
| `request failed`                                 | `area`, `outcome`. At most five a visit                                                                                                       |

To add an event, declare it in `events.ts`, send it from `product.ts` or, from another feature, through `track()` in `state.ts`, and check that `/privacy` covers it. Use fixed words and numbers only. An action done through the API usually needs only a line in `ACTIONS`.

## Server totals

Off unless `ZOLVERY_INSIGHTS=posthog`. It reuses `POSTHOG_PROJECT_TOKEN` and sends under the fixed id `zolvery-server`, with no person profile. Development and local servers send nothing.

Once for each finished platform day, and again with the same ids after a restart:

- `zolvery daily players`: `players`, `new_players`, `returning_players`, `week_players`, `month_players`, `games_per_player`, `games_played` of `games_listed`, `device_share`, `streak_2`, `streak_3`, `streak_7`, `signups`, `signups_played`, `activation_rate`, `matches_started`, `week_matches_started`, `match_players`, `match_guests`, `pairs` and `repeat_pairs` of people who played together, and the return figures below.
- `zolvery daily group`: the return figures for one group, named by `by` and `value`. Groups by a trait of games, such as `category` or `has_leaderboard`, hold everyone who played such games and add that week's matches. Groups by player hold each player once: `tenure`, `breadth`, `where` (`device`, `server`, `both`), `main_category`, `first_category`, `first_has_leaderboard`, and from the week's matches `week_opponents`, `week_daily`, and `week_ranked`.
- `zolvery daily game`: one per public game with at least five players in 28 days. Traits, the same figures, `player_share`, `device_share`, `age_days`, `played_with`, `gateway_players` of the last 28 days who began with it, its popularity (below), that day's matches, and the week's as `week_started` and so on.
- `zolvery daily matches`: matches started that day by `kind`, `opponents`, `bot_strength`, `matched`, `online`, `category`, `has_leaderboard`, and `realtime`. Groups too small join one with only `kind` and `opponents`, and then one where both are `other`.
- `zolvery daily total`: `what` names the total. `week_matches` covers seven days by way of playing, grouped the same way, so turn-based matches are seen finished. `hours` counts matches started in each UTC hour. `ratings`, `entries`, `judgments`, `entry_likes`, `entry_answers`, and `arrivals` come from other features, with `game = all` for the sum. `arrivals` has only that sum, since visitors aren't known. `ratings` holds `ratings`, `likes`, `dislikes`, `asked`, and `dismissed`.

Match figures are `started`, `finished`, `closed`, `open`, `untouched`, `unfilled`, `forfeits`, `replays`, `moves`, `seconds`, `median_seconds`, `took_<length>`, `unfinished_moves`, `unfinished_seconds`, `match_players`, `match_guests`, `drawn`, and `won` and `lost` of `decided` matches. A sample, when enough players are in it, adds `timed`, `first_move_seconds`, `move_gaps`, `gap_seconds`, and `one_sided`. Divide sums by their counts.

Return figures come from the 90-day record the [usage feature](../usage/README.md) keeps, so they cover accounts that finished a game. `repeat_rate` is the share of 28-day players who played on two or more days, `regular_players` played on three or more and `frequent_players` on eight. `stickiness` is average daily players over 28-day players. `kept_players`, `lapsed_players`, `week_new_players`, and `returned_players` compare this week with the last. `d1_rate`, `d7_rate`, and `d30_rate` follow players whose first day in the last 60 was that long ago: back the next day, back within a week, and back in the week ending on day 30. `d1_week_rate` and `d7_week_rate` pool a week of such cohorts. Sum `_returned` and `_cohort` over time for a weighted rate. `activation_rate` is the share of accounts created 6 to 12 days earlier that finished a game in their first week.

`zolvery activity` carries hourly counts. Sum `count`, and for an average divide a sum only by the `count` of events that carry it. `what = table` counts what happened at online tables, with `ranked`, `opponents`, `outcome`, and summed `waited` seconds for turns and `seconds` and `moves` for matches. `what = action` counts actions about playing. `what = conversion` counts guests who signed in to a `new` or `existing` account. Counts of a group too small wait up to a day for more players. Then they are sent as a plain `count` without labels or sums, or dropped for `what = chat`. Counts live in memory and are sent when the server stops.

### Small groups

`/privacy` promises that figures for a game, group, way of playing, or plan rest on at least five players. `minimum.ts` holds that rule, with `BUDGET.insights.least`.

- Every event of a report says how many different players are behind it, and `add()` in `report.ts` drops those with too few. `tally.ts` does the same for hourly counts.
- Figures inside an event that rest on other players, such as a cohort, a game's ratings, or a group's matches, go through `min.only()`. Counts and sums within one qualified group, such as its forfeits or wins, aren't judged again.
- `min.split()` gathers what is too small for one set of labels under broader ones.
- One person in several games counts once. Where only a count per game is known, the largest count is used.
- Only `EVERYONE` skips the rule: the overall counts in `zolvery daily players`, plain totals across all games, and plain hourly counts. Cohort rates, the split of likes and dislikes, skipped prompts, and `hours` wait for five players even overall.
- A small remainder is dropped without hiding another group beside it, so subtracting groups from an overall total can reveal how many matches were left out.

### Popularity

`popularity.ts` reads the report `USAGE.popularity()` gives, which is at most an hour old. Each game gets `rank`, `trending`, `top_rated`, and `trend`; `likes`, `dislikes`, `ratings`, `like_rate`, `quality`, `top_dislike`, and `dislike_<reason>`; `asked`, `dismissed`, and `response_rate`; and `favorites`, `favorited`, `favorite_players`, and `favorite_rate`. `favorites` counts every account keeping the game. `favorite_rate` is `favorited` of `favorite_players`, the accounts that played it in the last 28 days.

`zolvery daily players` and groups by a trait of games add these counts up over all their games, small ones included, once enough different players are behind them, and categories add `trend` and `trending`. Divide summed `favorited` by summed `favorite_players` for a weighted rate. Scores, holds, and the play counts in that report stay out.

### Adding totals

A feature offers totals of what it keeps with `offerTotals()` from `core/totals.ts`. Give `players`, as ids or a count. Without them the total is sent only across all games. Offer figures that rest on different players as separate totals with the same `what`, `game`, and `about`. When figures tell what players chose, name the plain counts in `plain`, the only ones sent across all games while too few players are behind them. Offer only records `/privacy` lets us use to improve Zolvery. Notifications, widgets, friends, searches for players, moderation, drafts, and the starts devices report for timing stay out. Favorites count only as totals, through popularity.

### Wider splits

Both stay off until the store privacy labels and `/privacy` have been checked for them.

- `ZOLVERY_INSIGHTS_PLATFORMS=on` counts every action in `ACTIONS`, by `platform` where enough players acted, and of tables opened from a chat preset (`what = chat`). Chat tables are remembered in memory, so turns after a restart aren't counted as chat.
- `ZOLVERY_INSIGHTS_PLANS=on` adds `zolvery daily players` per plan while paid plans are on for everyone.

## Cost

A visit adds roughly ten events. The server sends at most about 6,000 events a day, usually a few hundred. Limits are in `BUDGET.insights`.
