# Invitations to public games are sent as the link alone

- **Status**: accepted. Supersedes the line in [0066](0066-chat-invitations.md) that kept words beside an invitation's link, and extends [0053](0053-sharing-through-a-host.md).
- **Date**: 2026-12-31

## Context

Invitations went out with a line such as "Spare Lance? Your move!" above the link, while moves and results went out as the link alone. Some messengers drop a link's preview when words come with it.

## Decision

`invitation()` in `apps/web/src/table/handoff.ts` marks invitations to public games `bare`, by the same rule `handoff()` uses. The share sheet, the clipboard, and the link to Messages on a Mac then pass on the link alone. The preview says who is inviting and to which game.

## Alternatives

- Putting the words after the link: messengers differ in which order they accept, and the preview already says the same.
- Keeping the words and accepting fewer previews: the preview carries more than the words did.

## Consequences

- Where a messenger shows no previews at all, the recipient sees only the address. The sender can add words of their own.
- Private games have no preview, so their invitations keep their words. A native host still receives `text`.
