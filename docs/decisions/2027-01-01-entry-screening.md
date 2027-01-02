# A model screens the text of entries before others see it

- **Status**: accepted. Extends [moderating judged entries](2026-12-31-moderating-judged-entries.md) and amends [held public content](2027-01-01-held-public-content.md).
- **Date**: 2027-01-01

## Context

A word filter and reports miss abuse written in ordinary words, and an automatic hold takes three reports. Games that publish free player content were [held out of the catalog](2027-01-01-held-public-content.md) until each entry could be checked first. The [earlier decision](2026-12-31-moderating-judged-entries.md) turned down an outside service for drawings, in part because it would send players' work to a third party. Sending public entries out is now acceptable when the provider keeps nothing.

## Decision

- One service, `SCREENING`, checks the text of every entry on a vote board. `needsScreening()` includes first-party games with `free` words and every game that declares nothing, so maker games are covered without opting in. For those, any text in an entry and in its secret is read.
- OpenRouter serves Microsoft Decision 1.1, and TypeSafe Jev 1.16 when that fails. Requests ask for zero data retention and no data collection, and carry no identity. The models are fixed in code because each has its own thresholds and `/privacy` names their providers.
- The model scores ten concerns and `judgeScores()` decides. Clear abuse refuses the move, so the player can try again. Doubtful entries are held for a moderator under the same `hidden` value reports use. Possible child safety and self-harm concerns always reach a moderator first.
- Unchecked means unseen. An entry without a verdict is stored under a new `hidden` value and tried again later. Storing an entry enforces this, so no path around the check shows one.
- Held entries wait at `/moderation/entries`. Allowing one keeps later reports from holding it, and removing one hides it as moderators always have.
- A moderator may relist one held game whose free content is text alone, while screening is on for everyone and `ZOLVERY_PUBLIC_CONTENT` is `limited`. The choice is kept in `released_games`. The game is held again whenever screening stops guarding it.
- Allowed and refused entries leave only anonymous totals. The record of a held entry goes 90 days after a decision, or with the entry.
- The flag `zolvery-screening` ships off. A person enables it.

## Alternatives

- Jev first: it is faster and holds fewer harmless entries, but in testing it stopped about 90% of harmful ones against 98%.
- Gemini Decision: Google's terms bar services likely to be used by people under 18.
- Holding every doubtful entry without refusing any: the queue would fill with plain abuse.
- Showing entries while the service is down: an outage would open the door.
- Setting `ZOLVERY_PUBLIC_CONTENT=free`: it returns every game at once, drawings included.
- Different thresholds for single games: one set held up well enough, and maker games have none of their own.
- Asking each player to opt in: a safety check on public posts has to apply to all of them.

## Consequences

- Drawings aren't screened, so games with freehand drawing stay held. In maker games only the text beside a drawing is read.
- Entries stored before screening began stay as they are.
- Someone has to review held entries while their round is open.
- A refused player can't appeal in the app. `/privacy` points to the site's contact.
- What players say at tables, names, profile pictures, and result labels aren't screened.
- The terms already allow moderating shared content and are unchanged.
- `assist/decisions.ts` holds a shared client for decision models. Voice control keeps its own for now.
