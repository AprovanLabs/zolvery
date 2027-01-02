# AI writes daily puzzles only on request

- **Status**: accepted. Supersedes the schedule in [0035](0035-generated-dailies.md). Extends [puzzles on request](2027-01-01-puzzles-on-request.md) and [0070](0070-ai-game-building.md).
- **Date**: 2027-01-01

## Context

0035 had the server fill upcoming days of official games by itself once a budget was set. Puzzles on request later added a way for moderators to ask for more, and left room for others to pay with credits. Makers' games had no way to use either.

## Decision

- No model writes a puzzle unless someone asked for it. The schedule is gone, and requests are the one way to make upcoming days. **Generate again** starts a request for one day.
- Zolvery pays for official games. Generation for them stays off until `ZOLVERY_GENERATE_BUDGET` is set, and moderators ask at `/moderation/puzzles`.
- Puzzles for official games wait for a moderator's approval unless `ZOLVERY_GENERATE_APPROVAL=0`. Players can't report a built-in game, and the store listings count on that review.
- A maker pays for puzzles for their own game with the AI credits of Zolvery Max, through the `PAID_AI` service of AI help. Each puzzle is charged separately, with the limits and refunds AI help has.
- One generator serves every maker's game. It follows an example of a day's content, and the game's rules judge the result in the sandbox.
- A maker's generated puzzles are stored as uploads are, so listed games get the same review.
- Only models from Anthropic and OpenAI are accepted for AI help and generated puzzles. Both publish guidance for products used by minors. Google's terms bar them, as [voice control](2027-01-02-voice-jev.md) found.

## Alternatives

- Keeping the schedule behind another setting: two ways to fill the same days, and spending nobody asked for.
- Letting invited makers without Max use the shared AI budget: Zolvery would pay for community puzzles.
- Storing makers' puzzles in `generate_days`: they would bypass review of daily content, and makers couldn't edit them.
- A list of barred providers: any provider nobody checked would pass.
- A `check` function in the game contract: `setup` and the bot already judge content, and the contract stays as it is.

## Consequences

- Upcoming days of official games stay on built-in content until a moderator asks.
- Makers need both an invitation to publish and Zolvery Max.
- A deployment that names a model from another provider for AI help or generation fails to start.
- Requests from makers and moderators share one queue. Makers take at most half of it.
