# Game sounds from one shared catalog

- **Status**: accepted
- **Date**: 2026-12-31

## Context

Only party games made sound, with synthesized tones and a switch of their own ([0084](0084-party-kit.md)). Games should sound like a tabletop: wood, marbles, cards, and acoustic instruments. Frames have no network access, and browsers let a press inside a frame unlock audio in the page around it but never the other way.

## Decision

The app plays every sound. A view sends names over a `sound` bridge call, and one player behind `GameFrame` owns the recordings, the loudness, the limits, and the switch.

There is one general-purpose catalog of about a hundred recorded sounds, named for what they are, such as `knock`, `slide`, and `chime`. No sound belongs to one game. `force`, `pitch`, and `material` adapt a sound to its use.

Shared components play sounds by themselves. Games add calls only for moments the kit can't see. Real-time games compare consecutive states from the view, so simulations stay unchanged. Games on `teamSport` ([0089](0089-team-sports-kit.md)) share one set of these comparisons in `sportSounds`, and swap single sounds. The sound of a result plays when the view releases the result, through the same `useHold` that holds back the result on the page ([results wait for the view](2026-12-31-results-wait-for-the-view.md)).

One global setting, remembered on the device, turns sound on or off for every game. Its switch is part of the app's standard chrome wherever a game is mounted, and games have no switch or setting of their own. It is on by default and off in embeds and chat apps.

Recordings are CC0 and ship in small groups that load on demand. Games don't bring their own audio.

## Alternatives

- Playing inside the frame: every frame would carry the recordings and need its own press, and the app couldn't enforce mute.
- Synthesized sound: smaller, but it sounds electronic.
- Sounds made for each game: a larger download, and makers would have nothing to reuse.
- Uploaded audio: it fills the view bundle and needs moderation.

## Consequences

- Existing games gain sound when rebuilt, without changes to their rules.
- `useCue` and `SoundSwitch` are gone. Frames already published keep working with their old tones.
- A game can still call Web Audio directly. The review scan warns about it.
- [Sound](../sound.md) describes the API and lists the catalog.
