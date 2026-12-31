# 0069. Real-time matches for several players

- **Status**: accepted. Extends [0015](0015-realtime-replays.md), [0048](0048-deterministic-physics.md), and [0065](0065-device-run-matches.md).
- **Date**: 2026-12-30

## Context

Real time was for one player, whose inputs the server replays. Games such as tennis and racing need several people playing at once. The server has about a tenth of one CPU, so it can't simulate their matches.

## Decision

**Contract.** A `realtime` game with two to six seats declares `realtime.bot`. `inputs[seat]` is the input that seat holds until it sends another, so a dropped or merged message loses nothing lasting. Presses travel as a counter. Such games are casual and have no `boards` or `daily`.

**Where it runs.** The simulation runs inside the view, as in 0015. On one device a person plays bots. Online, the match is a device-run match from 0065 whether or not paid plans are on, and is always live. The server introduces devices, forwards messages when needed, hears progress every 10 seconds, and records the result unchecked.

**Netcode.** The hosting device decides. It sends the whole state up to 20 times a second, so state is held to 4,000 characters. Other devices stamp their inputs with a step and run about one round trip ahead of the latest state, replaying from each new one. A bot's chance depends only on the step and seat, so bots are predicted too. `glide` in `useRealtime` smooths motion between steps and across corrections.

**Transport.** Messages ride the existing peer link as `{ t: 'live' }`. Views send through the `run` bridge call and hear through `reveal`. Through the server, all devices of a match share about 28 messages a second, and a brief excess is dropped.

**Absence.** The match waits up to 8 seconds for a silent player, then a bot fills in until they return. Every device keeps a recent copy, numbered by step, and a host away for 3 seconds is replaced by another that carries on from the furthest copy it has.

**Kit.** `arena().fly()` moves one body a step at a time with the contact finding of 0048. `<Playfield>` sizes and turns the field, takes touch, mouse, and keys, and shows the countdown. `readPad` and `toPad` read and write its inputs, and `raceTrack` describes a loop.

**Publishing.** Bots play every seat for 1,200 steps on the device and in the sandbox, which must agree within a small work budget.

## Alternatives

- Simulating on the server: too costly, and it would add delay for everyone.
- Lockstep: every player would feel the slowest connection.
- Sending only changes: whole state is simpler and recovers from any loss.
- Replaying inputs afterward to allow leaderboards: costly, and the host could still cheat live.

## Consequences

- The host plays with no delay and can invent the result. Other players see corrections when they guessed an opponent's move wrong.
- Every device holds the seed the host made and the whole state.
- One person plays per device. Spectators can't watch, guests can't host, and tables can't be opened inside a chat.
- Makers can publish such games privately. Listing them stays closed, as for other real-time games.
