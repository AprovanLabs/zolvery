# Tagging a game

A first-party game describes itself for browsing in `games/<slug>/listing.json`. Every field is optional except [`playerContent`](#player-content) in games people share, and editing the file changes no version of the game.

```json
{
  "category": "party",
  "tags": ["in-person", "clue-giving", "teams", "classic"],
  "length": "medium",
  "aliases": ["charades", "acting game"],
  "playerContent": "none"
}
```

| Field                                 | Holds                                                                          |
| ------------------------------------- | ------------------------------------------------------------------------------ |
| `category`                            | One of `word`, `logic`, `cards`, `board`, `dice`, `party`, `sports`, `trivia`. |
| `tags`                                | Up to three tags, most important first, and up to three styles.                |
| `length`                              | `quick` (under 5 min), `medium` (5–20 min), or `long` (over 20 min).           |
| `aliases`                             | Up to five other names players search for.                                     |
| `playerContent`                       | What players make that other players see. See [below](#player-content).        |
| `app`                                 | Admits the game to the [phone apps](app-contract.md#admitting-a-game).         |
| `featured`, `collections`, `formerly` | See [discovery](../apps/server/src/discovery/README.md).                       |

## Choosing tags

- Lead with the tag that best says what players do. Similar games follow it most.
- One or two good tags beat three loose ones.
- Any game may carry any tag. A card game with a hidden traitor takes `category: "cards"` and `tags: ["social-deduction", "trick-taking"]`.
- Styles such as `classic` go in the same list and take none of the three places. They appear in Filter and at the end of All categories.
- Player count, daily play, computer opponents, offline play, real-time play, and pass and play come from the rules.
- Players see a tag once three games carry it. Search finds games by every tag before then.
- Each tag brings its own search words, so `aliases` need not repeat them.
- The home page features the tags at least four games carry, or any offered tag while none has four. It opens on the tag of the day, and players can turn through the rest.

## In-person party games

A game for a group sharing one device declares `group` in `defineGame`, or is made with `partyGame`. The catalog, filters, and search read its player count and whether it has teams from there, so the listing gives no count. Search also reads teams from a game's own `teams`.

Start with `category: "party"` and the `in-person` tag, then add up to two more:

| The game is about                                         | Tags                                                      |
| --------------------------------------------------------- | --------------------------------------------------------- |
| Acting, describing, or guessing from spoken clues         | `in-person`, `clue-giving`, then `teams` or `cooperative` |
| Drawing for others to guess                               | `in-person`, `clue-giving`, `creative`                    |
| One clue that links several words                         | `in-person`, `clue-giving`, `word-links`                  |
| Guessing where a clue falls on a scale                    | `in-person`, `clue-giving`, `cooperative`                 |
| Finding the player with a different word or a secret role | `in-person`, `social-deduction`, `bluffing`               |
| Trivia for a room                                         | `in-person`, `general-knowledge`                          |

Use `social-deduction` alone for a hidden traitor. Add `cooperative` or `bluffing` only when the game is also clearly about that.

## Player content

`playerContent` says what players can make inside a game that other players see. Features that bring people together read it to decide which games are safe. The build requires it in every game for more than one player, in-person games included, and in every game with a vote board. Other games may leave it out.

```json
{ "playerContent": "none" }
{ "playerContent": { "words": "limited" } }
{ "playerContent": { "words": "free", "images": "free" } }
```

| Kind     | `limited`                                                                                  | `free`                                       |
| -------- | ------------------------------------------------------------------------------------------ | -------------------------------------------- |
| `words`  | Words from the game's own list, or text put together from tiles or letters the game deals. | Whatever a player types, even a single word. |
| `images` | Things built from pieces the game supplies, to be looked at, judged, or played.            | Whatever a player draws by hand.             |

- Count everything another player can see at any point, including after the game ends, as a spectator, or on a shared screen.
- `"none"` covers choosing among preset statements, answers, or names, and guesses that only the guesser sees.
- Ordinary play on a board is `"none"` too: placing pieces, laying track, arranging a fleet, building a deck, dropping a pin, and drawing a route for a piece to follow.
- Clues spoken or acted out in the room are `"none"`, since the game carries none of them. Tag such games `clue-giving`.
- When unsure, declare the content.

`packages/kit/src/platform/content.ts` reads it from any `GameSummary`, on the server and in the browser. `playerContentWithin(game)` is true only for a game known to have none, and `playerContentWithin(game, 'limited')` also accepts limited content. `playerContentOf(game)` returns the declaration. Maker games have none, so both treat them as unknown. [Finding players](matchmaking.md) offers only games with none.

### Public entries

A vote board shows entries to people their author didn't choose. The server keeps every first-party game with a vote board and `free` content unlisted, so only moderators can open it. Games played at invited tables or on one screen stay listed.

`ZOLVERY_PUBLIC_CONTENT` sets the freest content a listed game may show that way. `limited` is the default, `none` also holds games with `limited` entries, and `free` lists them all again with their entries and results. Development servers default to `free`, so these games can still be tried and tested there. `publicContentExceeds()` makes the choice. See [the decision](decisions/2027-01-01-held-public-content.md).

[Entry screening](../apps/server/src/screening/README.md) checks the text of entries in games with `free` words and in every maker game. While it is on for everyone under `limited`, a moderator can relist a held game one at a time if its only `free` content is words. Put everything a player wrote in the entry itself, since a first-party game's `secret` isn't read. See [the decision](decisions/2027-01-01-entry-screening.md).

## Every tag

The list lives in `packages/kit/src/platform/tags.ts`, with each tag's search words. Add a tag there when several games share a way of playing that players would look for. Tags describe play and never name a brand. Ids are stored, so keep old ones valid.

### Party

| Id                 | Name             | Meaning                                                          |
| ------------------ | ---------------- | ---------------------------------------------------------------- |
| `social-deduction` | Social deduction | Someone at the table is lying. Work out who.                     |
| `in-person`        | In person        | Games for a group in the same room, sharing one screen.          |
| `clue-giving`      | Clue giving      | Give clues with words, gestures, or drawings while others guess. |
| `bluffing`         | Bluffing         | Make claims you can’t back up, and call out anyone who does.     |
| `cooperative`      | Cooperative      | Everyone plays on the same side and wins or loses together.      |
| `teams`            | Teams            | Play with a partner or on a team against the other side.         |

### Cards

| Id               | Name           | Meaning                                                     |
| ---------------- | -------------- | ----------------------------------------------------------- |
| `trick-taking`   | Trick-taking   | Everyone plays a card, and the best one takes the trick.    |
| `solitaire`      | Solitaire      | Sort, stack, and clear a deal on your own.                  |
| `sets-and-runs`  | Sets and runs  | Draw and discard to build sets of a kind and runs in order. |
| `shedding`       | Shedding       | Be the first to play every card in your hand.               |
| `drafting`       | Drafting       | Choose from a shared pool and build up a collection.        |
| `push-your-luck` | Push your luck | Bank what you have, or risk it for more.                    |

### Board

| Id              | Name          | Meaning                                                   |
| --------------- | ------------- | --------------------------------------------------------- |
| `capture`       | Capture       | Take your opponent’s pieces off the board.                |
| `territory`     | Territory     | Spread out and claim more of the board than anyone else.  |
| `in-a-row`      | In a row      | Line up your pieces before your opponent lines up theirs. |
| `race`          | Racing        | Get to the finish first.                                  |
| `hidden-pieces` | Hidden pieces | Hunt for pieces your opponent keeps out of sight.         |

### Logic

| Id             | Name         | Meaning                                                |
| -------------- | ------------ | ------------------------------------------------------ |
| `grid-logic`   | Grid logic   | Fill a grid by following a few simple rules.           |
| `numbers`      | Numbers      | Add, combine, and balance numbers.                     |
| `paths`        | Paths        | Draw routes, connect points, and find the way through. |
| `deduction`    | Deduction    | Weigh the clues and work out the one answer that fits. |
| `planning`     | Planning     | Think a few moves ahead to make the most of each one.  |
| `matching`     | Matching     | Find pairs and clear them away.                        |
| `block-pusher` | Block pusher | Walk around a board and push blocks into place.        |

### Word

| Id              | Name           | Meaning                                               |
| --------------- | -------------- | ----------------------------------------------------- |
| `word-guessing` | Guess the word | Uncover a hidden word or phrase, one guess at a time. |
| `word-building` | Build words    | Make words from the letters you’re given.             |
| `crosswords`    | Crosswords     | Fit words into a grid where they cross.               |
| `word-links`    | Word links     | Find the words that belong together.                  |
| `codebreaking`  | Codebreaking   | Crack a hidden code.                                  |
| `creative`      | Creative       | Write, draw, or make something of your own.           |

### Trivia

| Id                  | Name              | Meaning                                                    |
| ------------------- | ----------------- | ---------------------------------------------------------- |
| `geography`         | Geography         | Countries, cities, flags, and maps.                        |
| `estimation`        | Estimation        | Guess a number or a size. Closer is better.                |
| `general-knowledge` | General knowledge | Questions from across history, science, and everyday life. |

### Sports

| Id            | Name          | Meaning                                                 |
| ------------- | ------------- | ------------------------------------------------------- |
| `ball-sports` | Ball sports   | Score goals, baskets, and points on the field or court. |
| `aiming`      | Aim and shoot | Line up your shot and judge the power.                  |
| `arcade`      | Arcade        | Fast reflexes and high scores.                          |

### Styles

| Id           | Name       | Meaning                                  |
| ------------ | ---------- | ---------------------------------------- |
| `classic`    | Classic    | Games people have loved for generations. |
| `historical` | Historical | Games with roots centuries in the past.  |
| `original`   | Original   | New games invented by their makers.      |
| `strategy`   | Strategy   | Games where careful choices win.         |
| `relaxing`   | Relaxing   | Calm games to play at your own pace.     |
