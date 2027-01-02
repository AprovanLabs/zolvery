# Mini mode

Mini mode lets people play a game in a small space, such as a home screen widget or a watch. The game describes what to show with shared parts and lists the moves on offer. Zolvery lays the parts out, draws them, adds the bar with players and scores, and turns taps into moves.

## Add it to a game

Every new turn-based game in `games/` is expected to include a mini view, since [voice control](../apps/web/src/voice/README.md) plays through it too. When a game doesn't suit one, as with aiming, drawing, or play in a noisy room, give a one-line reason in the pull request that adds it.

Export `defineMini()` as the default of `games/<slug>/mini.ts`:

```ts
import { defineMini, miniGrid } from 'zolvery';
import { free, type State } from './rules';

export default defineMini<State>({
  scored: true,
  things: { stone: 'stone' },
  view: (s, { myTurn }) => ({
    prompt: myTurn ? 'Place a stone' : '',
    a11y: `${free(s).length} squares left`,
    parts: [
      {
        ...miniGrid(5, 5, (i) => ({
          piece: s.cells[i] === null ? undefined : { seat: s.cells[i], a11y: { thing: 'stone' } },
        })),
        a11y: 'Board',
      },
    ],
    moves: free(s).map((i) => ({
      to: i,
      move: ['place', i],
      a11y: `Place a stone in row ${Math.floor(i / 5) + 1}, column ${(i % 5) + 1}`,
    })),
  }),
});
```

`mini.ts` is compiled apart from the rules, so editing it leaves open matches running. Import from the game's rules modules and keep React out. It runs in the same sandbox as the rules, without `Date` or `Math.random`.

`view` receives what seat `ctx.me` may see. `ctx` also has `myTurn`, `room`, `watching`, `daily`, and everything a summary gets (`seats`, `settings`, `turn`, `result`, `seq`). Moves returned outside the player's turn are ignored.

Every field is described in [`packages/kit/src/mini/types.ts`](../packages/kit/src/mini/types.ts).

| Option          | Meaning                                                                                   |
| --------------- | ----------------------------------------------------------------------------------------- |
| `scored`        | Shows the summary's scores in the bar. A view may give `scores` and `unit` itself.        |
| `players`       | Seats in a game against computers. Defaults to 2, or the nearest allowed.                 |
| `settings`      | Settings for games against computers. Tables choose their own.                            |
| `accent`, `art` | The color of accented things, and drawings of pieces as in [widgets](widgets.md).         |
| `lines`         | Lines kept for the prompt (0–3, default 1). With 0 a two-player game puts it in the bar.  |
| `watch`         | The game's place in the watch's list, or `false` to keep it off. See [Watches](#watches). |
| `preview`       | `false` keeps the view out of link previews. See [Link previews](#link-previews).         |
| `things`        | Words for kinds of pieces, places, and actions. See [Words](#words).                      |
| `order`         | Lower numbers come first in the list of games.                                            |

## Parts

Parts stack from top to bottom, at most 8. Each is an object named by its kind, such as `{ hand: { cards } }`, and may carry an `id`, `a11y`, `optional` (dropped when room is short), `panel`, and `directions: false` ([Words](#words)).

| Part      | Draws                                                                                                         | Targets                                     |
| --------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| `grid`    | Up to 12 by 12 cells with pieces, a `card`, `text`, `note`, `regions`, edge `clues`, `flip`, and `wide` cells | Cell index                                  |
| `track`   | `places` joined by `links`, with cells as in a grid, `count` on stacks, and `drawn` links                     | Place index, `'track:e3'` for link 3        |
| `hand`    | The player's `cards`. Unplayable cards fade and long hands page                                               | Card index                                  |
| `table`   | `piles` of cards, or a `trick` with a `winner` and a `center`                                                 | Pile id, `'table:2.1'` for card 1 of pile 2 |
| `dice`    | `dice` or a `race`, as pips, lots, sticks, or numbers, with a `total`                                         | Die index                                   |
| `choices` | Buttons, chips, or a list. `tool` makes a switch and `range` a number chooser                                 | Choice id                                   |
| `stats`   | Up to 4 numbers, pips, meters, or a prize                                                                     | None                                        |
| `keys`    | A rack, a `letters` keyboard, `digits`, or a `pad`                                                            | The key, as `'keys:5'`                      |
| `roster`  | Players with a `tag`, or a slim `strip`                                                                       | Seat                                        |
| `scene`   | The game's own drawing, using the kit's scene shapes plus seat colors, pieces, drawings, and cards            | Spot id                                     |
| `groups`  | Things to swap between groups of fixed size, or to put in order                                               | Index across all groups                     |

Cards are `'AS'` strings or a face with a `label`, `mark`, `art`, `domino`, and `tone`. A face with a playing `card` may add a `label` in place of the rank and a `sub` line under it. In a scene, `{ card, r }` draws a card, and a spot over it takes its name and lights it when chosen. Other spots a chosen thing can go to get an outline and a dot, or only a thicker outline where the dot would cover text or a drawing. Give `most` to hands, tables, dice, and choices so their size holds still between turns.

Colors come from the shared tones and accents. Where a color is part of the rules, name it: `red`, `orange`, `yellow`, `green`, `teal`, `blue`, `purple`, `pink`, `brown`, or `gray`. Named colors are drawn at full strength and described with the same word.

### Drawings

`art` on a piece, card, choice, cell, stat, or move in a menu names a drawing. It finds the first of these with that name:

1. A drawing in `art` on `defineMini`.
2. A picture in the game's `art/` folder.
3. One of the drawings `<Figure>` knows, such as `'crown'`, `'tree'`, or `'fox'`.

Every animal `<Animal>` knows is also a figure, and both draw the same picture. Its plain name draws it calm. Put its mood in front for another face: `'happy-fox'` is `<Animal name="fox" mood="happy" />`, and `'sad-fox'` looks sad. An entry in `things` named `fox` describes the fox in every mood. [Least Pleased](../games/least-pleased/mini.ts) draws its animals this way.

On a cell, `art` lies under any piece, and the piece is drawn smaller so the edge of the drawing shows around it. `faint` fades it. On a stat, `art` grows into spare room, up to 56 points. In a scene, `{ art, at, size, dim }` draws one in a square centered on `at`. It is silent, so put a spot with words over it.

With a figure or a picture from `art/`, a piece's `label` sits in a badge in its corner, a cell's `text` is written in ink over the middle of the drawing, and a cell's `note` gets a tag of its own.

Figures, animals, and recolorable pictures keep the colors they have in the full game. On a piece they take its `seat` or `tone`, on a stat its `tone`, and on a card its `tone` when that is a seat or a named color. To choose a color anywhere, write `art: { name: 'crown', tone: 'accent' }`. `tone` there, and `fill` and `line` in a scene, also take an exact color such as `'#d9a877'` to match the game's art.

For art of your own, put square `.svg` or `.png` files in the game's `art/` folder. `art/rosette.svg` is `<Figure art="rosette" />` in `game.tsx` and `art: 'rosette'` in `mini.ts`. Give an SVG a `viewBox` and fixed colors, since CSS variables don't reach it. A game holds up to 64 pictures and 128 KB in all, apart from the 40 other files a game may have. The build turns them into pixels, and the rules never see them.

To recolor one picture, paint the part that changes with `currentColor` and give the usual color as `color="#d9a877"` on `<svg>`. `<Figure art seat>` or `<Figure art color>` then fills that part as it fills a figure's body. Such an SVG holds only `<g>` and plain shapes such as `<path>` and `<circle>`, styled with attributes. Gradients, `<style>`, `<text>`, and `<use>` need a file with fixed colors.

In `game.tsx`, `<Figure art at={[x, y, size]} />` places a picture inside another `<svg>`, and `still` keeps it from gliding as pieces do.

## Moves

A target is a number on the first part that isn't `stats`, or `'part:id'`.

| Move                                                | Use                                                                                                                                                                                                                                                                                         |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `{ to, move }`                                      | One tap.                                                                                                                                                                                                                                                                                    |
| `{ from, to, move }`, `{ path: [a, b, c], move }`   | Several taps in turn. `ask` is the prompt after the first, or a list with one prompt after each tap.                                                                                                                                                                                        |
| Several moves on the same taps, each with a `label` | The player chooses one from a menu of up to 100. Long menus page. `confirm: true` opens the menu for a single move too.                                                                                                                                                                     |
| `{ to: 'menu', label, move }`                       | A side action, such as resigning, in a menu opened from the bar. It takes no room beside a board.                                                                                                                                                                                           |     |
| `{ pick: { from, min, max, submit, move } }`        | Choose several, then tap `submit`. `sets` lists the only allowed sets, `values` what each target stands for, and `alike` groups interchangeable targets. Without `submit` a button is added, worded by `label`. `suggest` lists sets to offer outright where moves are listed, as by voice. |
| `after` on a `pick` or `range`                      | Opens that input once a target or path is tapped. `via` names the way in where other moves use the same taps. Several picks may share one way in.                                                                                                                                           |     |
| `{ enter: { length, min, as, move } }`              | Type with a `keys` part.                                                                                                                                                                                                                                                                    |
| `{ choices: { range: { min, max, step, move } } }`  | Choose a number. Up to 10 steps show as buttons, and long ranges get buttons that jump.                                                                                                                                                                                                     |
| `{ groups: { groups, move, label } }`               | Swap two things at a time, then submit. `ordered` makes order within a group matter, `fixed` pins a thing, and `change` waits for a swap.                                                                                                                                                   |     |
| `{ auto, label?, to? }`                             | A move without a decision. Against computers it plays at once. At a table it follows the player's own move at once, and is a button when it opens a turn.                                                                                                                                   |
| `{ to, draft }`                                     | Changes the view's [draft](#drafts) instead of moving.                                                                                                                                                                                                                                      |
| `{ to, open: true }`                                | Opens the full game for a step that doesn't suit mini mode.                                                                                                                                                                                                                                 |

Put `MINI_INPUT` in a move's arguments where the picked list, entered text, or chosen number goes: `['guess', MINI_INPUT]`. `groups` fills in a list of values for each group, and `'$mini.1'` or `'$mini.1.0'` takes one group or one value. The rules may refuse free input, and the player sees the reason. Typed text, arrangements, and input opened with `after` stay so they can be mended. Every other move offered must be legal.

In a daily puzzle whose state has `hints: 0`, the moves `hint` and `check` ask first, as `HintButton` does. Set `hints` on the view to decide that yourself.

Aim for one tap per turn. Each tap is a request to the server.

## Helpers

- `miniGrid(rows, cols, cell, more)` builds a grid.
- `miniPlaces(cols, rows, at)` and `miniChain(order, loop)` build tracks.
- `miniButton(label, move, id, a11y)` returns a `part` and its `moves`.
- `miniRace(race, ctx, { moves, faces })` gives the dice, prompt, and moves of a race. Add `step` and `hits` to each move to mark the leading piece, the rearmost, and captures. For voice control, `enters` marks a move that brings a waiting piece on, `ends` gives where the piece starts and stops, and `by` and `both` give the count where dice are played one by one. A race that builds its own moves gets the same facts from [`miniOffer()`](#describing-moves-as-data), as [Backgammon](../games/backgammon/mini.ts) does.
- `miniCourse(race, state, ctx, { layout })` gives the whole view of a race run by `courseRace`, with buttons where the board is too fine to tap. Voice control gets both ends of every move on the board and facts such as "moves 4 forward". `courseSummary(race, state, ctx, { layout })` gives its summary.
- `miniTrick(ctx, { hand, trick, play, rules, last })` gives the trick, hand, prompt, and moves of a trick-taking game, and says which cards would win. Pass `ctx` whole so that voice control gets its own wording. `about(card, wins)` adds facts. It follows a `judge` in `rules`, as `rankRules` and `matchRules` give, and a null `winner` for a tied trick.
- `miniSheet(sheet, { most, cols, tools })` gives tools and moves for a `sheetPuzzle`, and a `puzzle` for its controls. Pass `unit` as `useSheet` takes it, and `wrong` when a check counts something other than cells. A view that makes its own moves can take only `puzzle`.
- `miniSteps(steps, { from })` gives the same for a `stepPuzzle`. Spread its result into the view. `from` keeps the steps before it, as in a puzzle of several rounds.
- `miniBid(ctx, { bids, bid, pass, suits })` gives the bids on offer and their moves. With `suits`, a menu asks for the suit after the bid.
- `miniRecap(ctx, { prompt, columns, rows, next })` gives the scores of a finished hand and the button for the next one.
- `miniPush(board, { prompt, walker, block, floor })` is the whole view of a game made with `pushBoard(...).game(...)`. One tap steps, pushes, or walks to any open cell.
- `miniBouts(ctx, { hand, bouts, can, defend, attack })` gives the attacks, hand, and moves of a game of attack and defense. With `reply` and `follow(card, next)`, one card answers and another attacks. `miniShed(ctx, left, out)` shows the cards each player holds and who got out, and `miniShedRecap(ctx, hands, out)` ends the game.

With `puzzle` on the view, Undo, Clear, Check, and Hint are offered in the menu. Controls the view's own moves already offer are left out. Both helpers take `reset` for Start over, `without` to drop controls, `at` to put one on a target of your own, and `says` to word one. Undo in a `sheetPuzzle` takes back the fills made in that widget or by voice, and a hint starts its history over. After a check, the prompt says what it found.

A puzzle with rules of its own can write `puzzle` itself. `fills` then gives what follows the cell in a `fill` for each value, such as `[[0, 0], [1, 0], [2, 0]]` when a fill is `[cell, digit, notes]`. Undo and Clear send one fill for each cell. See [Sudoku](../games/sudoku/mini.ts).

Examples: [Royal Game of Ur](../games/royal-game-of-ur/mini.ts) (track, race, watch), [Carryover](../games/carryover/mini.ts) (tricks), [Crazy Eights](../games/crazy-eights/mini.ts) (piles, menus, roster), [Ones and Fives](../games/ones-and-fives/mini.ts) (dice, picks), [Five Scales](../games/five-scales/mini.ts) (scene), [Bulls and Cows](../games/bulls-and-cows/mini.ts) (keys), [Star Battle](../games/star-battle/mini.ts) (regions, tools), [Pyramid Solitaire](../games/pyramid-solitaire/mini.ts) (cards in a scene), [Cassino](../games/cassino/mini.ts) (picks after a tap), [Table for Three](../games/table-for-three/mini.ts) (groups), [Target Number](../games/target-number/mini.ts) (puzzle controls), and [Spare Lance](../games/spare-lance/mini.ts) (drafts).

### Hidden roles

`miniCouncil(ctx, { role, stats, seat })` is the table of a hidden-role game, the counterpart of `<Council>`. It shows the player's role and the players, and returns the parts and moves of each step.

```ts
const c = miniCouncil(ctx, {
  role: role && { name: 'Pirate', bad: true, goal: 'sink three ships', secret: '{2} is with you' },
  stats: [{ label: 'Round', value: v.round }],
  seat: (i) => ({ stance: v.said[i], secret: i === 2 && 'Ally', done: v.done[i] && 'voted' }),
});
return c.view({ about: 'Final vote', news, ...c.vote({ vote: (i) => ['vote', i] }) });
```

- `c.vote({ vote, can, skip })` chooses one player. A plain vote asks first. With `does: 'Protect {who}'` it is any other choice of player and asks only with a `caution`.
- `c.approve({ vote, what })` is a yes or no vote. `c.team({ count, move, does })` chooses several players and suggests none.
- `c.talk({ say, claims, remarks, reports })` makes one statement: suspect or trust a player, claim a role, or stay quiet. `say` turns what was said into a move. With `combine`, a single part is still said at once, and "Say several things" or a claim that needs more gathers parts in the draft until "Say it".
- `c.choose(options)` gives buttons. An option with `step` changes `c.step`, which lasts until the next move or while `at` stays the same. `c.draft(next)` does the same for a tap of your own.
- `c.view({ about, news, facts, past, board, players })` puts it together. `players: false` leaves the players out beside a board.

The player can hide their role. `secret` and `secrets` are left out while it is covered, and the cover is shared with `useCover()` in the full game. Check `c.open` before drawing private marks of your own. Pass `secret: true` to `view` when the moves on offer would give the role away, for every role alike. `past` facts show only at the end or with `recordSetting()`.

`miniSays(seat, 'take')` writes a seat with its verb, `miniWho(seats)` lists seats, and `miniSquare('C4')` gives other ways a square is heard. See [Mafia](../games/mafia/mini.ts), [Sourcomb](../games/sourcomb/mini.ts), and [this decision](decisions/2027-01-01-hidden-roles-by-voice.md).

## Drafts

A draft holds what a player sets up before moving, such as where ships go. It is the same draft the full game keeps with `useDraft(empty, key, name)`, so a change made by voice shows on the board and the other way round.

```ts
view(v, { draft }) {
  const fleet = valid(draft) ? draft : v.fleet;
  return {
    draft: { name: 'fleet', key: 'start' },
    parts,
    moves: [
      { to: 'choices:mix', draft: mixed(fleet), a11y: 'Shuffle the fleet' },
      { to: 'choices:go', move: ['deploy', fleet] },
    ],
  };
}
```

- `ctx.draft` is undefined until the player changes something. Check its shape.
- Without a `key` a draft lasts until the next move. Use the key the full game uses.
- With a `key` a draft is kept while the player waits for their turn, so a choice such as hiding a secret role holds between turns.
- Drafts also suit a turn built step by step ([Backgammon](../games/backgammon/mini.ts)) and a hint that only marks a move ([Three Peaks](../games/three-peaks/mini.ts)).
- Give a draft move `news` when the player needs to hear what it showed, such as "Try the jack of spades". Voice control says it in place of what was done.
- `draft` on `groups` keeps each swap at once, in the shape `MINI_INPUT` and `'$mini.1.0'` give it, and `move` submits. Draw the groups from `ctx.draft`. Voice offers each swap as a move of its own.
- A draft holds 2,000 characters. Mini views have no dice, so work a shuffle out from the draft.

## Between rounds

When the rules begin the next round at once and the full game holds the finished one on screen, hold it with `useRecap(finished)` in `game.tsx`. `mini.ts` describes only the current round. While the recap shows, voice control offers one move, which leaves it as the button does. Widgets skip the recap.

```tsx
const recap = useRecap(v.rounds.length, { label: 'Next crossing' });
// recap.at is the finished round to show, or null. recap.next() moves on.
```

`label` is the words on the button, or a function of `at`, and defaults to "Next round". `latest: true` holds only the latest of several finished rounds. A new `key` starts over with nothing held. `miniSession()` handles this through a draft of its own, so the view keeps its `draft`. See [this decision](decisions/2027-01-01-voice-between-rounds.md).

## Words

Name seats in text as `{1}` ("Sam" or "you"), `{1's}` ("Sam's" or "your"), and `{1:take|takes}`. The bar already shows who is playing, so keep names out of the parts.

Everything that is drawn or done takes `a11y`: the view, each part, cells, pieces, faces, piles, stats, keys, players, spots, and every kind of move. A string is the label. Every field is optional:

```ts
a11y: {
  label: 'Capture their piece',            // what it is, or what the move does
  about: ['sends it back to the start'],   // up to 5 short facts
  aliases: ['knock it off'],               // other names players use
  icon: 'attack',                          // the kind of action
  value: 7,                                // a rank, count, or points
  caution: "Ends today's run",             // why a move needs a yes first, or false
  thing: 'rosette',                        // an entry of the game's `things`
}
```

Write words for a kind of piece, place, or action once, in `things` on `defineMini`, and name it with `thing`. Pieces and cards drawn with `art` of that name, and choices, piles, and spots with that `id`, use it without being told. The entry's label joins the words around it, as in "Row 2, column 3, your knight".

```ts
things: {
  rosette: { label: 'rosette', about: ['gives another throw'], aliases: ['flower'] },
}
```

Screen readers read the label and then the facts in `about`. The view's `a11y` joins the turn, prompt, and scores in the status they hear. `describeMini()` in `zolvery/runtime` returns the whole moment with every action, for other ways of playing. `playMini()` takes an action's `move` in place of a tap. [Voice control](../apps/web/src/voice/README.md) uses the same words, so a game with a mini view can be played by speaking. `observedMini()` gives a device the frame for its own seat from an observation alone. `miniSession(host, drafts)` does the same across moves, remembers fills for Undo, and shares drafts with the frame. Play its actions through `session.move()`.

When a move's label can't say what it did, as with a free pick, list it in `news` on the view that follows: `news: [{ move: ['find', [[3, 8]]], says: 'Found OTTER' }]`. Voice control says that in place of the label. Give `news: []` before there is any. See [Word Search](../games/word-search/mini.ts).

Much is worked out already, so leave it out:

- Rows, columns, regions, corners, edges, and "third from the left".
- The direction of a move that carries a piece, captures on a board, and which piece is furthest forward or back. Placing, bidding, and other moves that carry nothing get no direction. Set `directions: false` on a part drawn folded or otherwise unlike the full game's board. It drops those directions and extremes, and outside grids the places worked out from the drawing.
- Card and domino names, suits, colors, and ranks, and the colors of plain pieces. A light or dark sign on a colored cell takes no color of its own.
- The highest and lowest by `value`. Cards, dominoes, dice, counts, and written numbers have one.
- Common other names, such as "skip" for pass and "cash in" for bank, and an `icon` for each action. "Draw" means a card, a line, or a tie by its wording and whether the view has cards. "Fold" gives up a hand of cards, unless its wording bends something over, as in "Fold the left column over".
- Some sets of a free pick without `suggest`: every combination when there are at most 20, otherwise each single thing.
- Whose turn it is, the scores, and what is chosen or unavailable.
- A `caution` for moves that cost something: the first hint or check of a daily puzzle, starting over, clearing everything, resigning, accepting a draw, ending a daily run while other moves remain, and a move that asks first with `confirm: true` or by tapping one target twice.

When several taps make one move, the one called Undo names it and keeps the names of other buttons among them as aliases. A move without arguments that several targets make, such as a hint, gets no facts about any of them. Worked-out positions and extremes go in `derived` on the description and stay out of what screen readers read. A long track may be turned to fit, so give it `upright: true` when directions matter.

`caution` on an action of `describeMini()` is the reason to ask before playing it. Voice control shows that reason and waits for a yes, even when it only guessed the move. A single guess at any other move plays after a longer countdown. Give one on a move, on its `thing`, or on the target it taps. `false` turns off a worked-out one. Tapping in widgets ignores it.

A move with `confirm: true` takes its reason from a fact about its cost or from the question in `ask`. Moves in the `'menu'` target and menus that ask which move, such as "What will you do?", get none from that.

Say the rest, as facts this player can see. Leave out advice and anything hidden. The decision model is poor at arithmetic and ranking, so work those out: write "moves 4 forward" beside "from 13 to 17".

- What each piece, shaded cell, and colored key means, and how custom art looks.
- Where places on a track are, and what a scene shows.
- What each move on a track, table, or scene does, and what a pick or entry is for. Start with a verb and give every move its own label.
- What a move causes, in `about`: "extra turn", "captures 4".
- A `value` when the drawing doesn't show one, and `aliases` only for the game's own slang. Leave out "help", which lists moves by voice.
- Where the game stands, in a sentence or two on the view itself.

`icon` is one of `up`, `down`, `left`, `right`, `move`, `place`, `attack`, `defend`, `card`, `draw`, `discard`, `roll`, `keep`, `score`, `bid`, `pass`, `challenge`, `yes`, `swap`, `build`, `word`, `number`, `choose`, and `undo`.

Labels hold 80 characters (120 on a part, 200 on the view), `about` 5 facts of 100, `aliases` 6 of 40, `caution` 80, and `things` 60 entries. Going over, or naming an unknown icon or thing, is an error.

### Describing moves as data

`miniOffer(ctx, offer)` turns what the moves on offer are and do into `a11y`, one entry per action in the same order. `miniRace()`, `miniCourse()`, and `miniTrick()` word their moves through it. Use it where moves differ in several measures or outcomes.

```ts
const words = miniOffer(ctx, {
  has: { coins: 9 },
  things: { mill: { name: 'the mill', kind: 'building', has: { size: 3 } } },
  actions: [
    {
      do: 'build',
      on: 'mill',
      say: 'Raise a mill by the river',
      effects: [
        { is: 'pay', what: 'coins', n: 4 },
        { is: 'gain', what: 'points', n: 2, say: 'earns {n} points a round' },
      ],
    },
  ],
});
// moves: [{ to: 'menu', move: ['build', 'mill'], a11y: words[0] }]
```

- `things` are pieces, cards, places, and sides. Each has a `name` and may have a `kind`, an owner `of`, a holder `in`, a place `at` in the holder's `space` (`grid`, `row`, `map`, or `path`), `links` to other things, and other names in `also`. The other side is `them`.
- `has` holds numbers, which are measured and compared, and traits. `{ n, say }` gives one number its own words. `has` on the offer holds the player's levels now, and `things.them.has` the other side's.
- An action has a verb `do`, the things it concerns in `on`, `from`, `to`, and `with`, `effects`, `final` for a caution, and `note` for facts that fit nowhere else.
- An effect `is` one of `gain`, `pay`, `lose`, `change`, `take`, `give`, `add`, `remove`, `become`, `block`, `reveal`, `again`, `end`, and `win`. It may name `what`, `n`, the level `to`, whom it is `for`, a `chance` from 0 to 1, and an `if`. Costs and risks are effects too.
- `say` on an action or an effect is kept as written. Give it whenever the game has its own words. `scales` and `verbs` set wording for the whole offer. Names such as `progress`, `distance`, `price`, `rank`, `points`, and `risk` come with wording.

For voice control it states differences ("raises total by 10 to 72"), distances, the most and least of each measure at least half the actions share, what only one action does, and the best sure thing among uncertain ones. It drops facts every action shares. For screen readers it states briefly what each action does. It keeps the four weightiest effects and fits the limits above. Build offers from what this player can see, and leave out `space` where the drawing already gives positions. See [this decision](decisions/2027-01-02-action-offers.md).

## Sizes and tables

- The usual room is 320 by 340 points, and tap areas need 28. A layout that doesn't fit fails the check.
- A picture holds 100 tap areas. A board that needs all of them takes the places of the bar's buttons.
- `ctx.room` is `square`, `wide`, `tall`, or `watch`. Most games ignore it. It matters mostly on [watches](#watches).
- At a table any seat may be `me`, with any seat count and settings the game allows. Turn the board so the player's side is at the bottom.
- With `ctx.watching`, `view` is the spectator's. Return something sensible without private cards.
- A view with a hand is hidden on locked devices. Set `private` for other secrets.

## Watches

A watch has about 176 by 160 points, and the smallest watches show that at about 85%. Players tap or turn a crown through the targets. Only games that play well there are offered.

`tryWatch()` in [`wrist.ts`](../packages/kit/src/runtime/mini/wrist.ts) plays up to 30 turns against computers and leaves a game off watches when:

- most targets are under 30 points, or targets under 28 touch on two sides on more than a quarter of turns. One line of tall columns, as in Four in a Row, is fine down to 20;
- more than a quarter of turns page;
- buttons replace the board the phone shows, or a board shown only to look at has cells under 16 points;
- an average turn offers more than 8 places or takes more than 3 taps;
- more than a fifth of prompts are cut off.

`watch: 3` puts a game third in the watch's list without moving it on phones. Games without a number follow in their usual order. `watch: false` keeps a game off watches. A number doesn't skip the trial, and the test below fails when a numbered game doesn't pass it or has a prompt cut off. `defineWidget` takes `watch` too.

What changes on a watch:

- Optional parts drop out. A crowded hand shows only the cards that can be played, and takes a second row before it pages.
- The prompt sits in the bar and wraps to two lines. About 30 characters fit between two scores. Give a longer prompt a `brief` of up to 40 characters, which only watches draw. Screen readers keep `prompt`. `miniRace` takes a `brief` lead too.
- The crown passes over dimmed dice.
- Keep the board in view. Buttons beside it, as in the [Royal Game of Ur](../games/royal-game-of-ur/mini.ts), work better than buttons in its place.

## Link previews

The card a messenger shows for a table's link can draw one part of what spectators see. Most games need nothing extra. See [this decision](decisions/2027-01-01-mini-views-in-previews.md).

`tryPreview()` in [`preview.ts`](../packages/kit/src/runtime/mini/preview.ts) plays up to 60 moves between computers at build time and picks one kind of part for the game: a grid, track, or scene, then a table of cards, then dice. Every card of that game draws that kind, or the summary's board while the part is empty: no face-up card, no dice, or a scene with too little to show. A kind is passed over when:

- it has too little to show in more than 30% of moments, or 40% for cards and dice. A table needs two face-up cards, or one in a trick, dice need three, and a scene needs four shapes, not all of them pale empty boxes;
- cells come out under 28 pixels, cards in a scene under 80, or words under 23;
- more than half of a scene is text, or there are more than 12 words;
- a scene usually holds more than 20 pieces and cards;
- the summary has a board and the view offers only cards, dice, or half as many cells.

`preview: false` keeps a game's view out and leaves the card as the summary draws it.

What changes on a card:

- Hands, buttons, stats, prompts, panels, pile labels, counts, and totals drop out. Scores and notes still come from `summary.ts`.
- One card for each seat sits around the table as a trick. A plain disc in the seat's color marks whose card it is.
- A board twice as wide as tall goes above the players when there are at most four.
- When `sides` aren't in seat colors, each player's piece appears beside their avatar.
- The view is asked for with `ctx.watching`, `me` at 0, and the `square` room.

Only Zolvery's own games whose [`playerContent`](game-tags.md#player-content) is at most `limited` get these cards. A `private` view is left out when the game has no `view` of its own.

```sh
PREVIEW_SHOTS=.data/previews pnpm vitest run scripts/mini-previews.test.ts -t <slug>
```

This draws `<slug>.png` and `<slug>-before.png` and writes the trial's verdict to `<slug>.json`. The test fails when a spectator's view fails.

## Check it

```sh
pnpm vitest run scripts/mini.test.ts -t <slug>
MINI_SHOTS=.data/mini pnpm vitest run scripts/mini.test.ts -t <slug>
```

The test plays a whole match through the mini view, then shorter ones at the fewest and most seats and across settings. It fails on a refused move, a turn without a move, a layout that doesn't fit, missing `a11y`, and a match too large for a widget. The smallest table with default settings has to fit too. Other tables that don't fit open the full game, and `<slug>-tables.json` lists them. `MINI_SHOTS` draws moments of the game for a phone and a watch and writes their words to `<slug>.json`.

The build runs a shorter version in the sandbox. For one position, use `(await play(game)).mini(mini, { seat, room })`.

## Keeping rules unchanged

Compiling a game's rules ignores `mini.ts` and leaves out the kit code in `packages/kit/src/mini`, so editing either keeps the rules digest and open matches. Keep code that only the mini view uses inside `mini.ts`, and kit helpers for mini views inside that folder. Rules can't import those helpers. See [this decision](decisions/2027-01-01-mini-code-apart-from-rules.md).

## How it works

`packages/kit/src/runtime/mini` checks views (`check.ts`), follows taps (`select.ts`), remembers fills (`past.ts`), lays parts out (`layout.ts`, `parts.ts`), describes them (`describe.ts`, `facts.ts`), plays them (`play.ts`), and judges them for watches (`wrist.ts`) and link previews (`preview.ts`). The moment between a move and the computers' answer keeps the layout the player just saw. `layMini()` returns drawing marks and tap areas, and `drawPicture()` in `apps/server/src/previews/scene.ts` paints the marks. Games that only have `defineWidget` are shown as a single grid.

## In widgets

[`apps/server/src/widgets/mini.ts`](../apps/server/src/widgets/mini.ts) serves mini mode as [level 3 stages](widget-contract.md#level-3-stages). [This decision](decisions/2027-01-01-mini-mode-in-widgets.md) explains the choices.

- The release flag `zolvery-mini-mode` turns it on. Run `ZOLVERY_FLAGS=zolvery-mini-mode pnpm dev` and open `/widget/<slug>` to try a game. Accounts the flag includes see mini games in their matches and in the web preview. Installed widgets offer them against the computer once it is on for everyone.
- The build records each game's `order` and whether and where it is listed on watches, and draws its icon tile. Lists at level 3 use both, for `defineWidget` games too, so listing starts no game and draws no icon ([decision](decisions/2027-01-01-prebuilt-widget-tiles.md)).
- At tables, a turn that is stuck or too tight for the client's room shows what spectators see, with a button that opens the full game. A chosen tool outlives the move made with it.
- Watches ask with `surface=watch` ([contract](widget-contract.md#watches)). They list only games that suit a watch, including `defineWidget` games while the flag is off. Other matches show the game's art, without scores counted in `material` unless the game sets `scored`.
- `describeMini()`, `seatMini()`, and `playMini()` ignore the flag, so other features can use a game's moves and words.

## In the editor

A maker's draft can have a `mini.ts` too, and [AI help](../apps/server/src/assist/README.md) writes one when asked. The editor's preview then offers **Mini mode** under **View**. The server plays and draws it as a widget would, through `POST /api/maker/games/:id/mini/:preview`, for the draft's owner alone and whatever the release flag says. Errors from the game are shown as they are. Widgets and voice control still offer only Zolvery's own games, and remixes of those games leave `mini.ts` out. See [this decision](decisions/2027-01-01-ai-builder-kit.md).

## Voice-only views

A game that doesn't fit a widget can still describe its moves for voice control. Set `voiceOnly: true` in `defineMini()`. The view is never drawn or offered in widgets or on watches, `parts` may be left out, and `VOICE_ONLY_LIMITS` in `check.ts` allows larger boards, such as grids of 20 a side and 1,500 moves. Keep parts where highlights or coordinate labels should appear. `ctx.voice` is true in any view that voice control reads.

```ts
export default defineMini<State>({
  voiceOnly: true,
  view: (s) => ({
    prompt: s.question,
    moves: [
      {
        answer: {
          a11y: 'Guess a country',
          hint: 'Say a country',
          known: COUNTRIES,
          move: ['guess', MINI_INPUT],
        },
      },
      { to: 'menu', label: 'Pass', move: ['pass'] },
    ],
  }),
});
```

An `answer` takes the player's own words, read on the device. Its `kind` is `text`, `number` ("2.5 million"), `span` ("between 20 and 50", giving `[low, high]`), `letter`, or `custom`. `known` matches words to a full list of valid names; never narrow it to the right one. Moves are kept and what players say isn't, so a `text` answer needs `known`, or `words: 1` for a single lowercase word of up to 16 letters, as `enter` takes. Leave writing in sentences to typing. Trials fail on any other text answer, and voice control leaves it out. A `custom` value holds numbers and short single words. See [this decision](decisions/2027-01-01-no-spoken-phrases.md). Words no other move claims count as the answer when `open` is `always`, which is the default for the only answer of its kind. Otherwise the player names the answer first or starts with one of its `lead` phrases.

Give an answer a `move`, a `draft`, or `resolve`. `resolve(value)` runs in the sandbox after the player speaks and returns one result, several to choose among, or `null` to let the words pass on. `refuse()` tells the player why. A result has a `move` or `draft` and may add `a11y`, `targets`, `travels`, and `news`. `quick: true` applies a draft at once. `sample` is a valid value that trials play. To report what came of an answer, put `MINI_INPUT` in an entry of the view's `news`, such as `{ move: ['guess', MINI_INPUT], says: 'Correct!' }`.

`pick`, `enter`, and `range` also take `draft` and `news` in place of `move`, in any mini view, and `quick: true` applies a draft tap at once.

`cues` carries plain data for the readers of particular kinds of play. Each kind has a file in `mini/areas`, `runtime/mini/areas`, `locate/areas`, and `apps/web/src/voice/areas`. See [this decision](decisions/2027-01-01-voice-only-views.md).

### Words and paths

For games where a spoken word becomes a path or a placement, or a route is drawn in one breath. Nothing these answers could find is listed before the player speaks.

- `miniWordAnswer({ label, min, max, find, result })` takes one word, said or spelled out. `find(word)` returns every way to lay it, in an order that doesn't judge them, or why there is none. `result(way, word, many)` gives the move. With `rows`, `cols`, `takes`, and `fits`, players can say where: "train down in column 5". With `hold: { draft }` and a `draft` on the view, a word that fits more than three places waits for the player to name one, and `miniHeld(ctx.draft)` reads it.
- `miniCrossPlays(crossword, board, rack, word, words)` finds every legal placement of a word on a crossword.
- `miniLettersAnswer({ id, label, rack, verbs, result })` takes letters of a rack, as in "swap K and V".
- `miniRouteAnswer({ label, rows, cols, starts, going, resolve })` takes routes such as "3 right 2, down 1". `miniWalk()` carries a path along them and `miniRouteName()` words it.
- Set `cues: { path: { cells, cols } }` with the board as the first part, so paths are outlined and rows and columns are labeled. `miniPlace(i, cols)` writes "row 2, column 5".

Examples: [Spellfoot](../games/spellfoot/mini.ts), [Cloverknot](../games/cloverknot/mini.ts), and [Join the Pairs](../games/join-the-pairs/mini.ts). See [this decision](decisions/2027-01-01-voice-paths.md).

### Large boards and ciphers

Four helpers describe a board compactly in `cues.board` and add one `answer`, so hundreds of moves cost a few lines. Each returns `moves` and `cues` for the view and `name(i)` for labeling cells. Put the board first in `parts`, with cells in the order the full game numbers them.

- `miniTravel({ rows, cols, move, pieces })` moves a piece, said whole ("e2 to e4", "king up 2") or in two steps ("e2", then "e4"). `move` holds `'$mini.0'` and `'$mini.1'`. Give each piece `to`, or one `reach` for all. `spots` names cells such as "middle flag".
- `miniPut({ rows, cols, move, open, does })` puts one thing on one cell.
- `miniRanges(sheet, { rows, cols, tools })` marks stretches of a `sheetPuzzle`, as in "shade row 3, columns 2 to 6".
- `miniCipher(sheet, { keys, words })` takes "7 is E", "X stands for T", and whole words.

`names` is `rows` ("row 3, column 4"), `squares` ("e4"), or `numbers`, which numbers the places in play on a board given as `at` points. Labels appear on the board while voice is on. Pass `live: false` outside the player's turn. See [Viking Chess](../games/viking-chess/mini.ts), [Nonogram](../games/nonogram/mini.ts), and [this decision](decisions/2027-01-01-voice-large-boards.md).

### Crowded tables and maps

`cues.table` describes the things players name on a busy table or map. `miniTable()` builds a part for them and the cues together. Each thing can have a `name`, a `card`, a number `n`, a holder (`in`), two `ends` for a road, and `find`, which is `'#id'` of a cell, line, card, or drop zone on screen or the start of its label. Numbers are drawn over the board while voice is on.

```ts
const table = miniTable('Map', { noun: 'territory', fuzzy: true, ask: 'Where to?' });
const a = table.add({ n: 1, name: 'Ashford', x: 10, y: 20, find: '#0' });
const b = table.add({ n: 2, name: 'Kelwick', x: 60, y: 40, find: '#1' });
const { part, cues } = table.done();
return { parts: [part], cues, moves: [{ from: table.at(a), to: table.at(b), move: ['go', [0, 1]] }] };
```

Commands such as "1 to 2", "the seven in column 3", or "the left dragon" are read on the device. `verbs` maps the first word of a move's label to other ways to say it. For moves too many to list, `miniTableAnswer()` hands the things named to `resolve`. See [this decision](decisions/2027-01-01-voice-on-tables-and-maps.md).

### Online tables

Seated players at casual tables get voice control with the same views and answers. A game played only online (`onlineOnly`) needs a `voiceOnly` view. The view and `resolve` see only what that player sees. Name players with `{seat}` in results and refusals, so that the model reads seat numbers when it helps choose among results. Readers that build choices of their own should write `text` from `m.told` for the same reason.
