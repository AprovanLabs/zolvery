# Widget taps are limited by time spent, and games outlive kit changes

- **Status**: accepted. Extends [Home screen widgets play games the server runs and draws](2027-01-01-game-widgets.md).
- **Date**: 2027-01-01

## Context

Widgets ship in the first phone apps, so installed copies will call `/api/widgets` for a long time. A load test in a cgroup with 200 MB and half a CPU found:

- Memory was comfortable. The server's own memory peaked near 115 MiB, and near 135 MiB while puzzles were imported at startup.
- CPU was the limit. Each sandbox run parses 80 to 130 KB of rules again, and a move took several runs. With limits off the server managed about 450 taps a minute. The cap of 300 a minute, beside light browsing and match starts, used three quarters of the CPU.
- Under overload, taps queued for up to 5 seconds, as long as the Android widget waits, and starting a match slowed from 25 ms to about 200 ms.
- One address was allowed 90 taps a minute and 4 at once. A few active players behind one mobile carrier's address reach that.
- Any change to the compiled rules restarted every widget game. Of 51 merges that touched the kit's runtime, 11 changed the rules of all four widget games.
- A rules worker that failed or ran out of time answered 422, which tells a widget the game is broken.

## Decision

- `Rules.ahead()` runs a player's move and the bot's answer in one sandbox run. Results pass the same checks as before. A game whose pair doesn't fit in one run goes back to separate runs.
- Taps may keep the server busy for half the time, measured as they run, with 8 seconds saved up for bursts. They run one at a time, and a tap that waited over 2.5 seconds gets a 503.
- Each game, known by its seed, may take 90 taps a minute and 2 at once. An address may make 600 requests and start 60 games a minute, with 6 at once. Past 90 taps a minute it continues only while at least half the saved time is left.
- Tokens also carry a digest of the game's own compiled code and `RUNTIME_VERSION`. When only the kit changed, the game goes on, and starts over if it fails to play. The same 51 merges changed that digest 3 times, each for some of the games.
- A renamed game answers under its former slugs. Worker failures answer 503. Requests that arrive together after a deploy load each game's widget once.
- Tests pin the fields shipped apps read and play a token sealed at launch.

| CPU per tap   | Before | After |
| ------------- | ------ | ----- |
| Chess         | 35 ms  | 21 ms |
| Reversi       | 123 ms | 72 ms |
| Four in a Row | 88 ms  | 57 ms |
| Tic Tac Toe   | 75 ms  | 50 ms |

With limits off the server now manages about 630 taps a minute.

## Alternatives

- A higher fixed cap on taps: a chess tap costs a third of a Reversi tap, and new games will differ again.
- Keeping games across every change: state from an edited game may play wrongly without failing.
- Keeping sandbox instances between runs: it would save more, and changes how every game's rules are isolated.

## Consequences

- About 300 taps a minute can be sustained, more when most are chess. Beyond that, widgets ask players to try again soon.
- A change to a kit helper that alters a game's behavior without failing carries into widget games in progress. Bumping `RUNTIME_VERSION` restarts them all.
- Tokens issued before this change restart once, on the next change to their rules.
