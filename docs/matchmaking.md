# Finding players

Players with nobody to play with say what they'd like to play, wait, and are seated with others who fit. Players know it as **Find players**. See [the decision](decisions/2027-01-01-matchmaking.md).

It is offered to players the release flag `zolvery-matchmaking` includes. While the flag is off, every route answers 404 and the web app shows none of it. Try it with `ZOLVERY_FLAGS=zolvery-matchmaking pnpm dev`.

The flag [reaches the website alone](../apps/server/src/flags/README.md#platforms) until a `flag_platform` condition adds an app or [its internal builds](../apps/server/src/flags/README.md#internal-builds). Apps left out get neither its routes nor the notification that players were found. A matched game is an ordinary table and carries over to them. Update the app stores' listings and review notes before adding an app's store builds.

## Who and what

- Only accounts that accepted the terms may look (`table.match`). Visitors are asked to sign in.
- `matchGame()` in `packages/kit/src/platform/matchmaking.ts` decides for both sides which games qualify: first-party games the phone apps offer, known to carry no [player content](game-tags.md#player-content) (`playerContentWithin()`), played at tables. That leaves out words and pictures players make, even from pieces the game supplies, gambling, cooperative real-time games, in-person games, games dealt from players' entries, and community games. Clue-giving games are left out too, since they need players who can talk.
- A new game needs nothing of its own. Games with a [chat preset](app-contract.md) can also be played turn-based and use that preset's settings and sizes. Others use their defaults. At most six people sit at one table.

## Choosing

`/find-players` opens from the home page, from `/tables`, and from a game's multiplayer setup, where `matchmakingPath()` fills in that game and the pace chosen there.

A player picks up to 40 games, or none for any game, and a pace: live, turn-based, or either. Player count, game length, and ranked play are firm. The level a player gives themself is a preference. Each choice appears only where the picked games differ in it. The device remembers the last choices.

## Matching

`apps/server/src/matchmaking/matcher.ts` serves whoever waited longest first. It prefers games someone picked, then well-known and quick ones. A table holds out briefly for the size the game suits best, 20 seconds live and 30 minutes turn-based, and then starts with fewer. The gap allowed between levels widens over three such waits. Players open to either pace are tried live first.

Players are never seated with someone they blocked or who blocked them, and don't count each other among those looking. A block made while a match is offered calls it off.

## Waiting and answering

- A live search lasts 30 minutes and ends two minutes after its player's page was last heard from. The page suggests games to play meanwhile, and a reminder follows the player around the site.
- A live match is offered for 30 seconds, with a sound, a dialog on whatever page is open, and a notification. Names stay hidden until it starts. Declining or missing it ends that player's search. The others keep their place.
- A turn-based search lasts seven days. Its match starts at once and notifies everyone through the usual news of a table.
- Players can change a search or leave it at any time. Changing keeps their place unless it moves between a live search and one that lasts days.

## Matched tables

`TABLES.gather()` opens an ordinary [table](../apps/server/src/tables/README.md) marked `matched` and starts its first match. Nobody hosts it, nobody else can join, and its settings and teams stay as they are. Matches played in turns always run on the server. Under paid plans, each counts against the allowance of the player with the most left.

Before the first move, the others can claim a forfeit after one minute live or one day turn-based. Afterwards players can ask for a rematch or look for new players.

Being matched doesn't make players contacts. Each match at such a table, rematches included, is marked in `matches.matched`, and `MATCHES.partners()` leaves those out. So neither player can invite the other to another table or to a private game, and neither is suggested as a friend. Players who also met some other way, or who become [friends](../apps/server/src/friends/README.md), can invite each other as usual. See [the decision](decisions/2027-01-01-social-safeguards.md).

## Real-time games

Every competitive real-time game that seats two people and passes the checks above qualifies. Inkwander, where players build words, stays out. See [the decision](decisions/2027-01-01-realtime-matchmaking.md).

- They join a search for any game only with **Include real-time games** on (`MatchWishes.realtime`). Picking one, or coming from its page, asks for it too.
- Matches are live and casual, for two people, and marked `matched` like the rest. Team games fill their sides with bots, and `matchBots()` adds bots up to four seats in other games with room for them. A forfeit there gives the win to the remaining person.
- One player's device runs the match, and the server forwards every message. `peers.ts` marks all devices at such a table relay-only, sends no STUN servers, and refuses signals. Each rematch moves the hosting to the other player.
- Of a reported result only the winners are kept, and reported turns are dropped.
- No host is chosen until both players have the page open. The match begins once both games have spoken. If that takes over 20 seconds it closes, and `missed` tells matchmaking who came. They go back to their place in line, and the other's search ends as `absent`. Pages keep asking for news meanwhile (`arriving`).
- The server alone judges absence, from closed sockets and hidden pages. The game waits and no bot fills in. A host hidden for 5 seconds hands over. After 10 seconds the other player may claim the win, and after 30 it is given. A match both left closes.
- A match closes two minutes past the game's own limit.
- `BUDGET.matchmaking.realtime` caps these matches at 20, counting offers. Beyond it searches wait with `busy` set, and other games go on being matched.

## API

Types are in `packages/kit/src/platform/matchmaking.ts`.

- `GET /api/matchmaking` says where the caller's search stands and counts as being there.
- `GET /api/matchmaking/room` counts others looking and names the games they picked.
- `POST /api/matchmaking` starts or changes a search.
- `POST /api/matchmaking/answer` accepts or declines an offer.
- `POST /api/matchmaking/leave` ends a search or puts away how the last one ended.

## Storage and limits

`match_searches` holds one row for each player. Searches under way are also held in memory, at most `BUDGET.matchmaking.searches`, and are matched every two seconds. They survive a restart. An unanswered offer does not, and its players go on looking. How a search ended is kept for a day. Deleting or hiding an account deletes its row.

Open pages ask every three seconds during a live search. There are no extra sockets or workers.

## Web

`apps/web/src/matchmaking` fills the `home.sections`, `tables.more`, `setup.lobby`, `app.overlay`, and `privacy.section` slots, and uses `alerts.offer`.
