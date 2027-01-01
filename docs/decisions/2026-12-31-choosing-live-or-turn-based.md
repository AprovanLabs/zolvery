# Choosing live or turn-based play

- **Status**: accepted. Amends [0066](0066-chat-invitations.md) and [0094](0094-described-settings.md).
- **Date**: 2026-12-31

## Context

[0094](0094-described-settings.md) made the pace of a table a menu row like any other setting. The row showed only the chosen pace, so someone who wanted to take turns over chat couldn't tell that was possible without opening a menu labeled "Pace".

## Decision

Wherever a host can choose the pace, the choice leads the settings as two cards side by side, **Live** and **Turn-based**. Each card carries an icon and one line saying how that kind of play works, and one tap chooses it. `PaceChoice` in `apps/web/src/table/parts.tsx` draws it for the setup screen, the waiting table, and game details, using the shared `Cards` in `apps/web/src/app/ui.tsx`.

`Cards` is for the one choice that shapes the rest of a form. It marks the chosen card with a check. Without `onChange` it only shows its cards, which is how guests, who host only turn-based tables, read the same explanation.

## Alternatives

- A segmented control: it is one tap, but has no room to explain both choices at once.
- New names for the two paces: invitations, notifications, and the privacy page already say "Turn-based". The line under the name does the explaining.
- Making turn-based the default: it would change what returning hosts get and wouldn't help anyone looking for live play.

## Consequences

- Every other setting stays a row.
- Once the pace is fixed at a table, it reads as a plain fact.
