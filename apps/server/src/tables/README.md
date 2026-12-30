# Online tables

A table is a private room, reached by link, where signed-in players play a series of matches. Each match is an ordinary `MATCHES` match, so moves go through `POST /api/matches/:id/moves`.

## How a table runs

- Any turn-based game with two or more seats and non-daily matches has tables (`hasTables(manifest)`). A table needs at least two people (`tableMinimum`), and there are no bots.
- The first match starts when the table fills, or earlier when the host starts it. If the host leaves, the next player hosts.
- A rematch starts when everyone at the table asks for one. Enough ready players may start without the rest. Each rematch moves the first seat along.
- Anyone with the link can watch. Each viewer receives only their own view.
- Matches are ranked when `ranks(manifest, 'online')` holds.

## Forfeits

A player may forfeit at any time. After three minutes without a move, the players waiting may claim a forfeit from the one holding up the game. `MATCHES.forfeit` ends the match with `result.forfeit` set and the other seats as winners. Only boards with `forfeits: true` count it, and never for the player who forfeited.

## Republishing and deletion

Tables hear about both through `MATCHES.onGame`.

- When a maker resets the leaderboards, an open match keeps going with `reset: true` and doesn't count. Players can finish it, or all ask for a `rematch` to replace it with a ranked one on the new version.
- When a game or its maker's account is deleted, its tables are removed in the same transaction and watchers' sockets close with `GAME_GONE`.

## Hidden and blocked players

- Hiding a player takes them off every table. Until restored they can't open, join, or watch one. A match in progress ends without a result, and `Table.match` is null.
- When either of two players blocked the other, neither can join or watch a table where the other sits. If they share one when the block is made, the blocker leaves it and forfeits any match in progress there, through `MATCHES.concede`.
- The server answers 403, and sockets close with `TABLE_BARRED`.

## API

Types are in `packages/kit/src/platform/tables.ts`.

- `GET /api/tables` lists your active tables. `POST /api/tables` opens one.
- `GET /api/tables/:id` and `POST /api/tables/:id/<action>` for `join`, `leave`, `settings`, `start`, `rematch`, `forfeit`, and `claim`.
- WebSocket `/api/live?table=<id>` sends the whole `Table` on connect and after every change. Clients send `ping` and get `pong`. `rev` orders copies. Close codes are `TABLE_GONE`, `TABLE_BARRED`, `GAME_GONE`, and `TABLE_ELSEWHERE`.

## Limits

`TABLE_LIMITS` in `service.ts` holds them. A player has at most 8 active tables. Tables without a match in progress close after 24 idle hours. The server keeps up to 120 sockets: 4 per player, 20 for guests in all (6 from one address), and 10 watchers per table. A socket closes at the next update after its session ends. Where sockets fail, the client polls.

`acceptSocket` in `core/socket.ts` is a small WebSocket server for pushing updates. Clients may send only short text frames.

## Web

`apps/web/src/table` adds the `online` mode (`/play/:slug?mode=online`), the page `/table/:id`, and a list of your tables on the home page. The mode is a `LobbySource`, which shows its own content in place of a match. The `table.player` slot adds a control beside each other player.
