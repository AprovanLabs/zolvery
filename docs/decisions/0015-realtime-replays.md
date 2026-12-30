# 0015. Real-time games verified by replay

- **Status**: accepted
- **Date**: 2026-12-30

## Context

Real-time games need ranked results. The frame allows 60 messages a second, and the server has about 10% of a CPU and 200 MB.

## Decision

The device simulates a fixed-step game inside the frame and sends only its inputs when the run ends. The server replays them in the sandbox in chunks of 600 steps, one replay at a time within a CPU allowance. Runs are capped at 18,000 steps and 48 KB of inputs. Starting a run spends the daily attempt, and a run can't finish sooner than it could be played.

The compiler gives real-time games a `Math` built from exactly rounded operations. A publish check compares a sample run recorded natively with its replay in the sandbox. Makers' code never runs natively on the server, so the maker's browser or CLI records the native side.

## Alternatives

- Trusting scores from the device: trivial to forge.
- Simulating on the server: too much latency and CPU.
- Running the native side of the check on the server: breaks the isolation in 0010.

## Consequences

- Players can see the whole state and future chance, and a bot can play a run.
- Real-time games are for one player, and a run can't be resumed after leaving.
- Checks without a recorded run, such as for proposed files, verify only that the replay fits the budget.
