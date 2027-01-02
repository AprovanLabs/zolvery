# Friends lists are private and mutual

- **Status**: accepted.
- **Date**: 2027-01-01

## Context

Players could invite only people they had recently played with. They had no way to keep a friend close or to reach someone they hadn't played with yet.

## Decision

Signed-in players keep a friends list. A friendship starts when one player asks and the other accepts, and either can end it.

- Only the two players see a friendship. Profiles show no friends and no counts.
- Players add people they played with lately, or find someone by exact display name, profile, or friend link. The friend link uses the public player id, since it only leads to a request the owner still has to accept.
- Requests carry no message. There is no chat.
- A declined request looks open to its sender until it expires after 30 days, so nobody learns they were declined or can ask again at once.
- Blocking deletes the friendship for good. Hiding a player puts friendships out of sight and deletes requests. Deleting an account deletes everything.
- Inviting a friend uses the invitations tables already have. The player picks a game, then chooses live or turn-based on its usual setup screen.
- The `zolvery-friends` flag keeps it off in production until the app stores have reviewed it.

## Alternatives

- Following without consent: it would let strangers reach players who never agreed.
- Partial name search: it would let anyone browse the list of players.
- A secret, replaceable friend link: it adds a stored token for little gain while every request needs approval.
- Telling senders they were declined: it invites repeat requests and hurt feelings.

## Consequences

- Anyone signed in who knows a display name can send that player one request. Rate limits, caps on waiting requests, reporting, and blocking contain abuse.
- A sender whose request was declined keeps seeing it as sent for up to 30 days.
- Friend links open in the browser until the native apps claim `/friends/*`.
