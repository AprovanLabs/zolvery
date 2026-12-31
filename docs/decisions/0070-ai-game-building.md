# 0070. AI game building with credits

- **Status**: accepted. Amends [0005](0005-invite-only-makers.md), [0016](0016-ai-budget-and-moderation.md), [0037](0037-one-shot-games.md), and [0060](0060-paid-plans.md).
- **Date**: 2026-12-30

## Context

AI help sat in a small box under the code, only invited makers could reach it, and it answered with a diff. People who don't code need to describe a game, play it, and ask for changes. The kit had also grown until every request carried 53,000 tokens and a new game cost about $0.18.

## Decision

**My games** opens with a box for describing a game, and the editor opens on a **Design** pane beside the board. Code is a second tab. A new game is saved straight into its draft. A change is previewed as a playable build before it is kept. The server keeps recent requests, so leaving the page loses nothing and follow-ups have context.

Access is separate from publishing. `draft.create` and `draft.edit` admit invited makers, moderators, and accounts whose plan includes `ai.credits`. Publishing, sharing, and CLI tokens stay with invited makers. `paysForAi()` is false while billing is off, since `can()` grants entitlements to everyone then.

Moderators use the operator's budget without paying and may spend all of it. `ZOLVERY_AI_BUDGET` can raise that budget. Subscribers spend credits from an append-only ledger: 500 a month, 150 a day, half a cent each. Paid use has its own OpenRouter key and its own daily cap, and Max goes on sale only once that key is set.

Each request reads a shared core of the guide and reference plus the topics it touches. The guide gained advice on design. `anthropic/claude-sonnet-5.6` builds new games and `openai/gpt-6.1-terra` makes shorter changes.

| Model                         | New games, first try | Cost  | Changes, first try | Cost  |
| ----------------------------- | -------------------- | ----- | ------------------ | ----- |
| `anthropic/claude-sonnet-5.6` | 14 of 14             | $0.11 | 4 of 4             | $0.08 |
| `openai/gpt-6.1-terra`        | 4 of 4               | $0.03 | 9 of 9             | $0.02 |
| `openai/gpt-6.2-sol`          | 4 of 4               | $0.07 | 3 of 4             | $0.06 |
| `google/gemini-helium`        | 7 of 8               | $0.06 | 2 of 4             | $0.06 |
| `google/gemini-4-neon`        | 4 of 4               | $0.16 |                    |       |
| `google/gemini-4-hydrogen`    | 1 of 4               | $0.08 |                    |       |
| `anthropic/claude-opus-5.6`   | 1 of 2               | $0.28 |                    |       |

## Alternatives

- Fine-tuning a model: a few dozen examples are too few, and the kit changes weekly. The guide and reference carry the house style.
- One model for everything: Sonnet makes small changes three times dearer, and Terra builds plainer games.
- Letting subscribers publish: that waits for the safeguards paid publishing needs.
- Charging the worst case up front: most requests cost well under it, and the shared cap bounds the difference.

## Consequences

- A request whose words match no topic is built from the core alone.
- Reservations count 1.8 bytes to a token. An unusually dense prompt could cost slightly more than was reserved.
- When Max ends, an uninvited subscriber's drafts are kept but closed until they subscribe again.
- A Pro subscriber can't switch to Max before Pro ends.
- Credit packs and generated images aren't offered.
