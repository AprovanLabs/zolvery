# Race games share one track, turn loop, and board

- **Status**: accepted.
- **Date**: 2027-01-01

## Context

Race games for several players differ in their boards and a handful of rules, but each needs the same machinery: a route per player over shared squares, bases, safe squares, captures, stacks, throws that pass or repeat, bots that weigh risk, and a board that turns toward the player. Cards and Marbles and Yut Nori each keep that logic to themselves.

## Decision

- `raceCourse` in `packages/kit/src/play/course.ts` holds the rules of a track. A route is a list of square numbers, and routes meet where they share one. A piece's position is one number, its step along its owner's route, so state stays a flat list.
- Bases, home lanes, safe squares, gates, loops, shortcuts, stacking, capture, and blocking are options. `CourseNow` covers what changes during play.
- `courseRace` in `play/courserace.ts` builds on `raceTurns` and supplies the moves, the result, and bots for `defineGame`. Hooks narrow moves, grant extra throws, and adjust what bots value.
- `CourseBoard`, `miniCourse`, and `courseSummary` draw the same race from one `courseLayout`.

## Alternatives

- A graph of squares with branches: more general, but most races give each player one route, and a list keeps positions and distances trivial.
- Moving the existing race games onto it now: that would change their compiled rules and close open matches.

## Consequences

- A new race game is mostly a description of its track and its exceptions.
- Races driven by cards can use `raceCourse` and `chooseRaceMove` without `courseRace`.
- Changing this code later changes the compiled rules of every game built on it.
