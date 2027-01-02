# Online tables

A table is a private room, reached by link, where players play a series of matches. Each match is an ordinary `MATCHES` match, and `POST /api/matches/:id/moves` takes moves except in [device-run matches](#device-run-matches). At most casual tables moves travel directly between players.

## How a table runs

- Any game with two or more seats and non-daily matches has tables (`hasTables(manifest)`). Games need no changes to get direct play, bots, or invitations.
- Tables of a real-time game (`isVersus(manifest)`) are always casual and live, and their matches always run on players' devices, with or without paid plans. Only account holders host them. See [decision 0069](../../../../docs/decisions/0069-realtime-multiplayer.md).
- A game that declares `onlineOnly: true` is played only here. It has no practice or solo matches, and its bots play only at casual tables. See [decision 0036](../../../../docs/decisions/0031-online-only-games.md).
- A table needs at least two people (`tableMinimum`), unless bots fill seats (`peopleNeeded`), and a matched table always does.
- The first match starts when the table fills, or earlier when the host starts it. Games with teams differ; see below. If the host leaves, the next player with an account hosts.
- A rematch starts when everyone at the table asks for one. Enough ready players may start without the rest. Each rematch moves the first seat along.
- Anyone with the link can watch. Each viewer receives only their own view.
- `preset: 'chat'` opens a casual, unhurried invitation with the settings and number of players of the game's [chat preset](../../../../docs/app-contract.md#admitting-a-game).

## Casual and ranked tables

- Tables are casual unless opened with `casual: false` for a game where `ranks(manifest, 'online')` holds. The host may switch with `setup` between matches, and to ranked only while no guest is seated. Tables opened before casual ones existed stay as they were.
- Ranked matches run only on the server and count on leaderboards.
- Casual matches never count on leaderboards or appear on profiles. By default one player's device may run them, and that device holds the full state. See [decision 0029](../../../../docs/decisions/0029-direct-play-at-casual-tables.md).
- `direct: false`, when opening or in `setup`, keeps a casual table's matches on the server, so no device holds hidden state. Bots still play. In a game with a `view`, direct play can't be turned on once others are seated, and switching such a table from ranked to casual leaves it on the server.
- Every turn-based game follows these rules. The old `serverHosted` flag is ignored. See [the decision](../../../../docs/decisions/2026-12-31-one-rule-for-where-tables-run.md).
- At a casual table the host may have bots fill seats up to `bots.seats`. People who join take bots' seats, and one person may start alone.
- [Voice control](../../../web/src/voice/README.md#online-tables) is offered to seated players at casual tables only.

## Teams

A game that declares `teams` seats players by team: seat `n` plays for team `n % teams.length`. See [decision 0098](../../../../docs/decisions/0098-teams.md).

- `TeamSwitcher` in `apps/web/src/table/teams.tsx` shows the teams and changes them.
- Each player in a `Table` has a `team`. Newcomers join the smallest. `team` with `{ team }` moves the caller, the host adds `player` to move someone else or sends `{ shuffle: true }`, and `with` names whom to trade places with on a full team.
- `lineup` works out the seats. At casual tables of a game with bots, bots fill every empty seat and teams grow to fit. Elsewhere only even numbers of people can start.
- In a game with a `squad`, `lineup` takes only the seats people need, and the lobby shows each side's full size and lets the host choose how computer teammates play ([decision](../../../../docs/decisions/2027-01-01-squads.md)).
- A full table waits for the host to start it, except an invitation. Rematches keep teams, and changing them withdraws requests for a rematch.
- A forfeit gives the win to the other teams. Teammates can't claim one.

## Unhurried tables

`pace: 'unhurried'`, when opening or in `setup`, suits players who take turns over hours or days. A forfeit can be claimed after three days without a move, idle tables and invitations last seven days, and matches always run on the server. The host's choice of `direct` waits for live play. The host may slow a table down between matches, and return to `live` only while alone. See [decision 0050](../../../../docs/decisions/0050-unhurried-tables.md).

Players know this pace as **Turn-based**.

### Invitations

`players`, when opening an unhurried table or in `setup`, makes it an invitation for that many people. Its first match starts by itself when they have joined, and `Table.invitation` describes it until then. The host may change the number or `start` early. See [decision 0066](../../../../docs/decisions/0066-chat-invitations.md).

Where `movesAhead` holds and the host has the first turn, the match begins at once with a vacant seat. `invitation.open` lists that seat, `TableBrief.free` counts it, and `join` fills it with `Matches.take` and announces `started`. `leave` cancels the invitation. Opening the same invitation again returns the pending one.

## Other features

List `tables` in `after` and get `TABLES` from `events.ts`. `brief` and `read` apply the same access checks as the API. A `TableBrief` holds names, seats, whose turn it is, who moved last, and the winners, and no game state. `on` hears `joined`, `invited`, `started`, `turn`, `over`, `rematch`, and `missed`, one event at a time and in order, and `told` waits until listeners have heard what happened so far. `here` says whether a player has the table in sight. `words.ts` puts a brief into words.

`recent(actor, { endedSince, limit })` lists the unhurried tables where a player has a seat in a server-run match, going on or ended since `endedSince`, newest move first and without running rules. It leaves out matches with anyone either side blocked, including someone who left. `rematch(actor, req, id, match)` asks for a rematch with the checks and limits of the API, and does nothing once the table has moved on to another match, kind, or settings.

`gather()` seats players at a new table marked `matched` and starts its first match on the server, or for a real-time game between devices through the server. `realtimeRoom()` says how many more of those fit. Nobody hosts that table or joins it later, and its settings stay fixed. `refusal()` says why a player can't be seated now. See [Finding players](../../../../docs/matchmaking.md).

## Direct play

`peers.ts` chooses the device that runs each direct match. A device offers itself by adding `&peer=<id>` to its socket address. Only account holders' devices are chosen. The table's host is preferred, and each player's newest device speaks for them. `Table.peers`, sent only to seated players, names the host and a `term` that changes with every handover.

- The chosen device calls `claim` for the full match. Each other player opens a WebRTC data channel to it. The server passes `signal` messages, for data channels only, between the host and seated players.
- `createPeerHost` in `packages/kit/src/runtime/peer.ts` applies moves and bot replies and sends each player their own view. Both ends validate every message.
- The host sends each move to `commit`, and the server replays it. Views go out at once; the mover hears back once the server has the move. The server's copy decides the result. An illegal commit ends the host's term.
- Moves sent to `POST /api/matches/:id/moves` are relayed to the host, so players without a direct connection play alongside the rest. If the host doesn't answer in 8 seconds, the server applies the move and chooses another host.
- While the server plays out a long run of bot moves (`botting`), no device hosts. The same host is chosen again if a person gets another turn.
- A host away for 3 seconds is replaced. A device that fails or gives up (`drop`) doesn't host that match again. With no device left, the server runs it. Leases live in memory, so a restart chooses again.
- `STUN_URLS` sets the STUN servers browsers use. There is no TURN relay; players who can't connect use the server.

## Device-run matches

While [paid plans](../billing/README.md) are on for everyone, direct matches run on devices alone (`Table.device`, `LiveMatch.device`). See [decision 0065](../../../../docs/decisions/0065-device-run-matches.md).

- `direct: false` at a live casual table needs `table.private`. Holders get it by default; everyone else gets direct play. `tables.direct` keeps only a holder's choice, so a table opened before subscribing turns private. In a game with a `view`, a host without it can't switch a ranked table to casual once others are seated.
- Each host starts at most `allowance(owner, 'table.matches')` server-run matches a day, counted by `billing(app).spend`. `Table.allowance` tells the host what is left. Past it, opening, starting, and rematching answer 429, and whoever fills a waiting table stays seated.
- `table.unhurried` in the [plan settings](../billing/README.md#plan-settings) sets how many unhurried tables a player may be at.
- `packages/kit/src/runtime/device.ts` holds the device side. The host takes `claim`, resumes from its own or the server's copy or starts with a new seed, and sends `report` and `save`. `POST /api/matches/:id/moves` refuses moves.
- In games without a `view` (`checked`), other devices replay every move. They answer a held result with `confirm`, fetch its copy with `proof`, or stop the match with `dispute`, after which `Table.disputed` is set.
- Leases and the latest copy live in `table_leases` (`devices.ts`). A host away 20 seconds is replaced, and a match nobody runs for 3 minutes closes.
- Devices that can't connect send `Forward` pieces over the socket. `&shield=1` asks for that and needs `table.private`; `&relay=1` says the browser has no WebRTC. `DevicePeers.relayed` lists both alike.
- Spectators get no game state. `BUDGET.devices` holds the limits.
- At matched tables real-time matches are always forwarded, and `peers.ts` watches who is there. See [real-time games](../../../../docs/matchmaking.md#real-time-games).

## Invitations

Ranked tables take an account and accepted terms. Visitors who open a link to one can watch, or sign in and return to it.

At a casual table with `guests` set, a visitor joins with `POST /api/tables/:id/guest` and `{ name, terms }`. See [guests](../auth/README.md#guests) and [decision 0036](../../../../docs/decisions/0036-guests-at-casual-tables.md). Guests play and ask for rematches but can't invite.

Guests host casual, unhurried tables. A visitor opens one with `POST /api/tables/guest` and `{ name, terms, game, settings, players }`, and an existing guest with `POST /api/tables`, where `pace` defaults to `unhurried` for them. `BUDGET.guests` caps the tables guests host, how often they open them, and the matches that start with only guests. When the host leaves, the next account holder takes over. At a casual unhurried table without one the next guest does, and other tables close. See [decision 0052](../../../../docs/decisions/0052-guests-host-tables.md).
The host may `remove` a guest, which ends a match in progress. That, hiding a guest, or blocking one at a shared table closes the table to further guests.

`GET /api/tables/:id/partners` lists people the player shared recent online matches with, other than at matched tables, and their [friends](../friends/README.md), and `invite` sends one an invitation. `POST /api/tables` with `with` opens a table meant for one player and leaves alone any table already offered to someone else. Invitations wait two hours, or seven days at unhurried tables, in `GET /api/table-invites`. Each person is invited once per table, and a declined invitation stays declined, unless the table is opened again `with` that player. Leaving the table, blocking, ending a friendship, hiding, and deleting an account remove them. `INVITE_LIMITS` in `invites.ts` caps them.

At a table of a [private game](../review/README.md), only people who can open the game may join or watch. The maker can invite a recent opponent from the table, which also lets them into the game. Losing access to the game removes a player from its tables.

## Forfeits

A player may forfeit at any time. After three minutes without a move, or three days at an unhurried table, the players waiting may claim a forfeit from the one holding up the game. `MATCHES.forfeit` ends the match with `result.forfeit` set and the other seats as winners. In a `coop` game nobody wins by forfeit. Only boards with `forfeits: true` count it, and never for the player who forfeited.

A game that declares `carryOn` offers no forfeit claim. After its own wait, a minute unless it sets `after`, or three days at an unhurried table, `claim` carries `carryOn: true` and the `claim` action calls `MATCHES.carryOn`, which runs the game's `carryOn.play` for the seats holding it up. When a device runs the match, the server relays `~carryOn` to it. `commit` takes that move only for the relay that asked, and in a device-run match `answer` brings the `report` along. See [decision 0099](../../../../docs/decisions/0099-carrying-on-and-kept-drafts.md).

## Republishing and deletion

Tables hear about both through `MATCHES.onGame`.

- When a maker resets the leaderboards, an open match keeps going with `reset: true` and doesn't count. Players can finish it, or all ask for a `rematch` to replace it with a ranked one on the new version.
- When a game or its maker's account is deleted, its first `TABLE_LIMITS.batch` tables are removed in the same transaction and the rest in batches right after it. `dropped_games` remembers a game until its last table is gone, so the next sweep finishes what a restart cut short. Watchers' sockets close with `GAME_GONE`.

## Hidden and blocked players

- Hiding a player takes them off every table. Until restored they can't open, join, or watch one. A match in progress ends without a result, and `Table.match` is null.
- When either of two players blocked the other, neither can join or watch a table where the other sits. If they share one when the block is made, the blocker leaves it and forfeits any match in progress there, through `MATCHES.concede`.
- The server answers 403, and sockets close with `TABLE_BARRED`.

## Changes at the same time

- Actions at one table run one at a time, and so do one player's openings. Changes to who runs a match on devices take turns per table too, including timers and news from the match, and each reads the match afresh.
- Hiding, blocking, merging, and deleting players change tables inside their own transactions. An action therefore checks, in the transaction that writes, that the same people still sit at the table. When they don't, it decides again from the table as it now stands. A match already made for them is closed.
- The limits on tables per player, tables guests host, and invitations are checked under a `guard` in the transaction that adds to them.

## API

Types are in `packages/kit/src/platform/tables.ts` and `peers.ts`.

- `GET /api/tables` lists your active tables. `POST /api/tables` opens one, and `POST /api/tables/guest` does so for a new guest.
- `GET /api/tables/:id/brief` says where a table stands without its game state.
- `GET /api/tables/:id` and `POST /api/tables/:id/<action>` for `join`, `leave`, `settings`, `setup`, `invite`, `team`, `start`, `rematch`, `forfeit`, `claim`, and `remove`.
- `POST /api/tables/:id/peer/<action>` for `claim`, `signal`, `commit`, `answer`, and `drop`, and for device-run matches `report`, `save`, `proof`, `confirm`, and `dispute`.
- WebSocket `/api/live?table=<id>` sends the whole `Table` on connect and after every change. Devices that gave a `peer` also receive `{ peer: PeerEvent }`. Clients send `ping` and get `pong`, and `away` or `back` when their page leaves sight or returns. `rev` orders copies. Close codes are `TABLE_GONE`, `TABLE_BARRED`, `GAME_GONE`, and `TABLE_ELSEWHERE`.

## Limits

`TABLE_LIMITS` in `service.ts` holds them. A player has at most 8 active live tables and 20 unhurried ones. Tables without a match in progress close after 24 idle hours, or seven days when unhurried. The server keeps up to 120 sockets: 4 per player, 20 for anonymous visitors in all, 80 for guests (6 from one address across both), and 10 watchers per table. A socket closes at the next update after its session ends. Where sockets fail, the client polls.

The hourly sweep reads tables in pages and deletes idle ones `TABLE_LIMITS.batch` at a time, checking each again as it deletes. Old disputes and surplus saved copies go in batches as well. When deleting an account at once is too much, `drain` clears its tables and invitations in stages.

`acceptSocket` in `core/socket.ts` is a small WebSocket server for pushing updates. Clients may send only short text frames, unless the handler gives them `room`.

## Web

`apps/web/src/table` adds the Multiplayer choice to a game's setup screen (`/play/:slug?mode=online`), the page `/table/:id`, and lists of your invitations and tables on the home page. `direct.ts` wraps `liveHost` with direct play, and `polled.ts` checks for invitations and your tables every 20 seconds and whenever the page comes back into view. The choice is a `LobbySource`, which shows its own content on the setup screen. The `setup.waiting` slot lists invitations and tables for that game. The `table.player` slot adds a control beside each other player, with `remove` when the viewer hosts that guest.

`handoff.ts` decides what a seated player may share: **Share table link** in the table's details during a match, and **Share result** after it. Both share a short per-turn link (`sharePath`). Outside a chat app nothing under the board asks players to send a move ([decision](../../../../docs/decisions/2027-01-01-table-link-in-the-menu.md)). Short links are `/t/:id` or `/t/:id/:turn`, and the web app opens them at `/table/:id`. New ids are 10 random letters and digits, and older ids keep working. Inside a chat app the host still hands over the long form, `turnPath`. `Table.mover` is the seat of the last person to move. Browsers send invitations and table links in public games as the link alone, so messengers show its preview ([decision](../../../../docs/decisions/2026-12-31-link-only-invitations.md)). All sharing goes through `apps/web/src/app/host.ts`, which also recognizes the `window.__zolveryHost` of [native apps](../../../../docs/app-contract.md#bridge). See [decision 0053](../../../../docs/decisions/0053-sharing-through-a-host.md).

The `table.below` and `table.settings` slots let other features add to a seated player's view, as [notifications](../notifications/README.md) do.

`exit.ts` decides how a player leaves, closes, or forfeits a table and whether to ask first. The table's page and the menu beside each listed table share it.
