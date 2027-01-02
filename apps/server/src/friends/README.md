# Friends

Private friends lists for signed-in players. One player asks and the other accepts. See [the decision](../../../../docs/decisions/2027-01-01-friends-lists.md).

## Release flag

Everything here waits behind the [flag](../flags/README.md) `zolvery-friends`, which is off until PostHog turns it on. Both players need it, so a partial rollout only connects players who have it. While it is off the routes answer 404, the web app shows nothing, and stored friendships wait out of sight. For local work, start with `ZOLVERY_FLAGS=zolvery-friends pnpm dev`.

It [reaches the website alone](../flags/README.md#platforms) until a `flag_platform` condition adds an app or [its internal builds](../flags/README.md#internal-builds). In apps left out its routes answer 404, tables offer no friends to invite, and no notifications about it arrive. Invitations already sent still do.

Before adding an app, update the App Store and Google Play privacy answers and review notes, and decide whether it is a significant change for [age consent](../consent/README.md).

## Storage

- `friendships` holds one row for each pair of accounts. `pair` joins both ids in order, so two players asking each other at once make one row. `state` is `asked`, `friends`, `declined`, or `withdrawn`.
- An account has up to `FRIENDS_MAX` friends. Changes take a `guard` on both accounts, so limits hold under concurrent requests. `BUDGET.friends` holds the other limits.
- Requests expire after `FRIEND_REQUEST_DAYS` days. An hourly sweep deletes them.
- A declined request still looks open to its sender until it expires. Cancelling it leaves `withdrawn`, and asking again shows it as open without telling the recipient. The recipient may still add the sender. Only the newest `declined` declines are kept for one account.
- Removing a friend or cancelling an open request deletes the row. Nobody is notified.
- `friends_closed` holds the accounts that turned friend requests off.

## Privacy and safety

- Only the two players in a friendship see it. No route lists another player's friends, and profiles don't mention them.
- Players find each other by exact display name, friend link, or profile link. There is no partial search, and lookups aren't stored. The friend link is `/friends/add/<player id>`, the id a profile link already shows.
- A player can turn friend requests off on `/friends`. That declines the requests waiting and refuses new ones, and others who look them up are told so. Friendships stay, and the player can still ask others. Turning requests back on doesn't restore declined ones.
- People met only at [matched tables](../../../../docs/matchmaking.md#matched-tables) aren't suggested.
- Guests, hidden players, and players on either side of a block can't be found or added. Every refusal reads the same.
- Blocking deletes the row between the two, and unblocking doesn't restore it. A block of an anonymous author hides the row once it takes effect and deletes it when lifted.
- Hiding a player deletes their requests and keeps their friendships out of sight until they are restored. A hidden player can still see and remove their own friends.
- Deleting an account deletes its rows. Cleanup for blocking, hiding, and deletion runs whatever the flag says.

## API

Types are in `packages/kit/src/platform/friends.ts`. `account.friends` in `can()` covers reading and removing, and `account.befriend` covers asking and accepting.

- `GET /api/friends` lists friends and open requests.
- `GET /api/friends/recent` suggests people from recent matches.
- `POST /api/friends/find` with `FindFriend`.
- `GET /api/friends/settings` and `POST /api/friends/settings` with `FriendSettings`.
- `GET /api/friends/:id`
- `POST /api/friends/:id/ask` asks, or accepts a waiting request.
- `POST /api/friends/:id/accept`
- `POST /api/friends/:id/remove` declines, cancels, or ends a friendship.

## Other features

- [Tables](../tables/README.md) read friends through `FRIENDS.of()` in `service.ts` and offer them beside recent opponents. `FRIENDS.onEnd()` withdraws waiting invitations when a friendship ends.
- [Notifications](../notifications/README.md) tell of a new request and an accepted one, at most once a day for each pair and kind.
- The privacy policy describes friends lists while the flag is on for anyone.

## Web

`apps/web/src/friends` loads only for players who have the flag. It adds `/friends`, `/friends/add/:id`, and `/friends/invite/:id`, an entry in the top bar of the home, browse, and profile pages and on the account page, requests on the home page, a control on profiles, and choices in the options for any player. Choosing a game opens its setup screen with `?invite=<id>`, which opens a table and sends an ordinary invitation. Analytics count these pages without recording them.
