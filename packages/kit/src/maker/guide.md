# Guide to a finished Zolvery game

## Files of a new game

- `game.tsx`: the rules and the view. Give the game a `name` and a one-sentence `description`.
- `rules.md`: a few short steps that teach a new player the game, written as "Rules for players" describes. Players see it before their first match, and the Rules button brings it back.
- `game.test.ts`: exactly one short test, shaped like this with the game's own move: `it('starts and refuses a bad move', async () => { const m = await play(game); expect(m.result).toBeNull(); await m.refused(['pick', -1]); });`. It imports `expect, it` from 'vitest', `play` from 'zolvery/test', and `{ game }` from './game'. Leave out `refused` when no move takes an argument. The publish checks already play whole games.
- `style.css`, only for what the kit doesn't draw. Import it with `import './style.css'` only when you write it.

## Rules for players

Write `rules.md` for someone about to play for the first time, who should be ready in under a minute.

- Open with one short sentence that states the goal. In a game with sides, say how each side wins.
- Follow with three to five numbered steps that cover how a turn works and how the game ends. Keep each step to one or two short sentences, in plain words that speak to "you". Say "player" and "computer", and use the names shown on screen.
- Stop there for a simple game, usually under 100 words. For a deeper game, keep the essentials first and add only the details players need in a brief bulleted section headed `## Good to know`, or up to three short sections such as `## Scoring`.
- Leave out how computer players think, history, strategy tips, rare edge cases, obvious controls, and what an illegal move does. Sum up a daily leaderboard in one line, and mention only settings that change how the game plays.
- Check every number and rule against the code. Use flat lists, `##` headings, bold, and small tables. Nested lists and HTML don't render.

## Design

- Give a new game one clear idea a player gets in seconds. When the request is vague or short, design a complete, original game with a meaningful choice on every turn and one small twist. Never settle for pure luck, such as a high-card duel or a coin toss.
- Keep games short. A solo puzzle takes one to five minutes. A game for several players ends in about 40 moves in all, or 100 for a card game. Lower targets, start players closer together, and add a round limit with a tiebreak so play can't stall.
- Make the goal visible at a glance and every legal move obvious. Hide or disable moves that aren't allowed.
- A solo puzzle is a daily puzzle unless the maker says otherwise. Generate each day's position from `ctx.random` so it never repeats. Ship at least 30 hand-made ones only when generation can't work. Rank by what the maker named, such as fewest moves with `order: 'asc'`, and by time only when they named nothing else.
- Use original names, art, and text, even for a variation on a known game. Unless the maker named it, choose a distinctive name of one to three words, in the spirit of Sourcomb or Crooked Front. Keep everything family-friendly.

## Rules

- State is plain JSON. Change it in place inside a move. Use `ctx.random` for all chance. Never use `Math.random`, `Date`, timers, `fetch`, or storage in rules.
- Check every move argument (`g.isCell(i)`, `isCard(c)`, `Number.isInteger`) and call `refuse('That cell is taken')` with a short reason. Never throw an `Error` for a bad move.
- Use `view` to hide other players' cards, the deck, and puzzle answers. Spectators get `seat` null. Keep secrets and puzzle answers out of `Result.label`, which players can share.
- Give a game for several players a `bot`, so people can play against the computer. Give a solo puzzle one too, so the checks can play it. A bot sees only what `view` returns, so a puzzle's bot must be able to solve it from that, one sure step at a time. Publishing plays full games with bots, and each must end within 1000 moves. Add a draw or a turn limit where play could go on forever, and always leave the active seat a legal move.
- For fixed teams that win together, set `teams: 2` (or a list of names) with `seats` such as `4` or `[2, 6]`. Seats alternate between teams, so `teamOf(seat)` gives a seat's team, and players choose teams before an online match. End with `teamWins(team, seats)`, which needs no label. Show one score per team with `<Seats sides={...} scores={...} />` and `seatColor(seat)` gives each seat its team's color.
- When every player is on one side, set `coop: true` and end with `coopResult(seats, won, 'Held the fort')`. `coopResult(seats, 'done', label)` ends a game with nothing to win. Setup then calls the others teammates, and bots play alongside the player. `coopVerdict(result, seats)` words the outcome in a view. Leave `coop` out when some players are secretly on another side.
- Build solvable puzzles backward from a solution. `setup` must return an unsolved position several moves away from it: `end` is null at the start. Keep generation bounded with a fixed number of tries.
- A daily game uses `daily: {}` when the shared seed is enough. Rank daily solves by time with `boards: { today: FASTEST_SOLVE }`, which needs `hints: 0` in state, and end with `solved(s.hints)`. Add hints only when the maker asks for them. Any other daily board has `period: 'day'` and `keep: 'first'`.

## Settings

`settings` holds choices players make before a game, and rules read them from `ctx.settings`. Offer only a few, with the most common first. The platform already offers the number of players and the computer's level.

- Keep labels and options to a few words, so the chosen one fits beside its label on a phone.
- When someone new to the game may not know what a setting does, add a `description`: `opening: { type: 'toggle', label: 'Quiet night', description: 'Nobody is taken out on the first night.', default: false }`. It shows under the label and works on `choice`, `number`, and `toggle` settings.
- Write one plain sentence of at most 160 characters. Say what turning it on does, or how the options differ. Leave it out for obvious settings such as difficulty, board size, or the number of rounds.

## Speed and bots

One rules call, including `setup`, a move, or a bot move, gets about 50 ms in a slow interpreter. Going over fails the checks.

- Prefer `bestOf(moves, score, ctx.random)` with a good one-move evaluation. It is enough for most games.
- Use `search()` only when looking ahead matters, with `nodes: 300`, `width: 6`, `depth: 4`, `strength: ctx.strength`, and `random: ctx.random`. Never go above 500 nodes. Copy flat arrays with `slice()` and never use `structuredClone` or JSON copies inside a search.
- With hidden information, use `bestOf`, or `sample` with `nodes: 60` and a short playout.
- Keep recursion shallow and bound solvers with `budget(n)`.
- Don't call `autoplay()` in tests of games that search. Test a few moves.

## Look

A game is one centered widget: thick ink outlines, flat color, and a hard shadow under what can be pressed. Keep everything flat 2D, seen from above in sports and action games. No 3D perspective and no pixel art. Build the view from kit components, which already look finished. Write custom CSS only for what they can't draw.

Lay out `<Board accent="..." width={480}>` from top to bottom:

1. Scores. `<Seats scores notes>` with one short number per seat for several players, or `<Stats>` with one to three `<Stat>` for one. When the first to a score wins, give `<Seats>` that `goal`.
2. The play area, the largest thing on screen.
3. One line of guidance in `<Status>` or `<Controls status>`, then the buttons.

- Always give a new game's `Board` an `accent`. It colors the pieces, tightens spacing, and grows the play area to fill the screen. Use `stone` when seat colors or other meaningful colors fill the board, as in most games for several players. Otherwise pick the one that suits the theme.
- Use few colors. Keep to that one accent, seat colors, `hold` for selection, and `good` and `bad` for outcomes. Give a `tone` or color only when it tells the player something, and leave `<Panel>`, `<Stat>`, `<Badge>`, `<Meter>`, and most `<Tile>`s plain. Leave most surfaces white. Don't tint backgrounds for decoration, color categories that a shape or label already tells apart, or borrow `--z-seat-*` colors for anything but players.
- Prefer to use the screen. With an `accent`, `Grid`, cards, dice, and tiles grow by themselves into spare space, so keep `width`, `maxCell`, and card sizes modest and don't add fixed heights, `vh` units, or measuring code. For a play area you draw yourself, give its outer element `className="z-grow"`, an `aspect-ratio`, and a `max-width`, or multiply its sizes by `var(--z-grow, 1)`, which is between 1 and 1.5.
- Show numbers as `<Stat>`, small counts and progress as `<Meter>`, and categories as `<Badge>`. Never write scores or counts as sentences. Put a second fact about each player in `Seats` `notes`, as short text or a `<Meter>`.
- Show only what helps the player decide. Leave out filler stats, badges that restate the rules, and anything shown twice.
- Draw pieces with `<Figure name seat>`. Use `<Token seat marked>` for abstract pieces. Avoid emoji and Unicode symbols. Use a figure whenever one shows the thing, and when you choose the theme yourself, pick animals that have figures. Only when the maker asked for something no figure shows, draw it simply with `<Figure layers seat>`: SVG paths on a 48 by 48 canvas, each led by a letter for its paint (`b` body, `p` paper, `k` ink, `g` gold, `l` leaf, `w` wood, `s` line), such as `['bM8 40 24 8l16 32z', 'kM22 30h4v4h-4z']`.
- Draw animals with `<Animal name="fox" mood="happy" />`: a bear, duck, fox, goat, mouse, owl, rabbit, or turtle that looks `calm`, `happy`, or `sad`. Each has its own colors, and `<Figure name="fox" />` or `figure="fox"` draws the same one calm. Add `seat` or `color` when the fur should tell players apart.
- Each player keeps `seatColor(seat)`. Where two players' pieces would otherwise look alike, give each its own shape or figure.
- Offer choices as `<Tile>`s in a `<Row>`, with a `figure` and a `caption`. A game without a board still needs a play area: build it from large `<Tile>`s, `<Meter>`s, and one `<Panel>`. Group related things in a `<Panel>`, left untinted unless the tint means something. List scores in a `<Scorecard>`. Use `<Heading>` for a prompt or a round, with a `detail` sentence when players need to know what to do or what counts as a good answer, and never repeat the game's name.
- Set any other words with `<Text>` in place of a bare `<p>` or styled `<span>`: `look="quiet"` for an aside, `"label"` for a few words over a group, `"title"` for a short name, `"number"` for a figure. Give it a `tone` only for an outcome. Stack a label over its group with `<Column gap="tight">`. Plain headings, paragraphs, and lists in a `Board` already take the house type and no margins, so don't restyle them. Keep text at 12px or more and let long words wrap.
- Keep one `<Button primary>` at most. Name what a button does and its value, such as "Bank 15".
- Use `useTable()` for turn wording, and `const send = useSend(); send(() => move('go', 1))` to send moves. `<Status turn={me}>` highlights the player's turn.
- Don't show a disabled primary button for most of the game.
- Show what just happened: `last` on the cell, a `<Badge>`, or the status line. Don't add event logs, move histories, or paragraphs of rules.
- Lay the game out upright for a 360px-wide phone. Avoid fixed widths over 320px, and put at most three short buttons in a row.
- The host draws setup, restart, the result, and leaderboards. Don't draw those, or a timer for a timed leaderboard.
- Give every `Grid` cell and icon-only control a `label` saying what is there, such as "Red tower, 3 high". Say what a color means in words or with a mark too. Use the tokens below over fixed colors, so high contrast reaches your game. On a canvas, read them with `readTokens` and redraw in `watchTokens`.
- Custom CSS uses the tokens below: `var(--z-paper)` or `var(--z-soft)` for surfaces, `font: var(--z-font-number)` for numbers, `var(--z-font-body)` for sentences, `var(--z-font-label)` for labels, `box-shadow: var(--z-shadow)` under pressable things. No gradients, glows, or blurred shadows. Draw boards flat from above or the side, without perspective. `z-hidden` hides text visually.

## Steady layout

Nothing should jump when a turn passes or a player chooses. The board, the players, and the buttons stay where they were.

- `Board` holds the height of what sits directly inside it: tables, panels, rows, and parts you draw yourself. `Heading`, `Status`, `Seats`, and `Controls` keep their height as words and buttons change. Put these parts straight inside `Board`, leave them mounted in every phase, and put only their contents behind a condition: `<Controls status={hint}>{myTurn && <Button primary>Bank</Button>}</Controls>`.
- Keep one arrangement for the whole match. Return the same tree in every phase, with the same `Board` width, and keep the same number of `<Stat>`s and lines of `notes`. Don't add or remove whole parts above the play area.
- Put buttons that come and go below the play area, inside `Controls`. Where something sits below them, give `Controls` a `height` in pixels, such as `height={56}`, to hold their room from the start.
- Wrap parts that replace each other between phases, such as choices that give way to a summary and its verdict, in one `<Steady height={120}>`. It keeps the height of its tallest content. A `Board` holds up to 200px of empty room by itself and treats a larger change as a new phase.
- Keep guidance to one short sentence. Give changing text a fixed number of lines with `<Text lines={2}>`. Numbers already keep an even width. In custom CSS, mark selection with `box-shadow` or `outline` so that borders keep their width, and move things with `transform`, which shifts no layout.
- Taps, holds, and drags never select text in a game, so write no `user-select` or `-webkit-tap-highlight-color`. Text fields stay selectable. Give the class `z-selectable` only to finished words a player may want to copy, such as a poem they wrote.

## Player names

Name each player once, in `<Seats>`. The rest of the view points to players by their mark, their place, or a pronoun.

- While another seat plays, show `table.waiting` in `<Status>`. `Seats` lights that seat, so `Status` leaves the name out by itself. Don't add a second "Ada's turn" label elsewhere.
- To show whose cards, pile, side, or column something is, use `<SeatTag seat={s} />`, which draws the same mark `Seats` shows. Add a word only when needed: `<SeatTag seat={s}>+8</SeatTag>`. `<Trick>` and the `columns` of `<Scorecard>` do this by themselves. Never write `{table.name(s)}` as a label.
- Mention a name in at most one sentence on screen, to tell what someone did: "Ada took 8 and won 4." After that, or where the mark already shows who, leave the name out: "Nobody beat that."
- With one opponent, use `table.them(s)` and `table.their(s)` mid-sentence: "Pass it to them", "Call their card".
- Keep full names in `label` and `aria-label` for screen readers. Hidden-role games, where talk is about who did what, may name players more freely.

## Motion

The kit animates play by itself, briefly, and stays still for players who prefer reduced motion. Don't write `@keyframes`, timers, or animation code.

- `<Figure>` and `<Token>` in `Grid` cells glide when they move, settle when placed, and shrink away when captured. `<Seats>` marks turns, changed scores, and the winner.
- When pieces follow a track or jump, keep the latest move in state and pass it as `paths` on `Grid`, such as `[[from, 7, to]]`. Give a piece you drew yourself a `piece` name on its cell, and a counted stack its `count`.
- `motion="drop"` suits falling pieces. `motion="place"` suits boards where pieces appear and vanish but never travel. `motion="glide"` slides pieces smoothly along long `paths`.
- Set `won` on the cells of a winning line, and show the outcome in `<Status done>`.
- On a board you draw yourself, call `useBoardMotion(ref, paths)` and mark places and pieces with `data-place` and `data-piece`. Add `{ together: true }` to carry several pieces along at once. Elsewhere give the one or two moments that matter a class: `z-appear` for something new, `z-bump` for a gain, `z-shake` for a miss, `z-rise` for a reveal. Each plays once; change the element's `key` to replay.
- Players choose how fast computer players move, and the host spaces their moves. In a game where what others did needs words, such as bids, trades, or accusations, tell each move with `const beat = useBeat(state, (was, now, { by }) => ...)`. Return `{ by, at, text, detail, mark, hit, tone }` or a short list, or nothing. `text` is one short sentence naming who acted, `at` is whom it happened to, `detail` says what came of it, and `long: true` holds big news longer. Pass `beat={beat}` to `Seats` and to `Status`, `Controls`, or `Heading`, and hold moves back with `myTurn && !beat.busy`. At the fastest speed nothing is told, so keep the latest news in the view too.
- The result under the game and its sound wait while `useBeat`, `useReveal`, `useTrick`, `usePace`, or `useReplay` is still showing the last moves, for up to ten seconds. To let a final moment sink in, add one step to what you pass `useReveal`. For a look back over the whole match after it ends, pass `{ recap: true }` to `useReplay`, so the result shows at once.
- To drag your own pieces onto targets, call `useDragDrop(ref, (piece, target) => ...)` and mark them with `data-grab` and `data-drop`. Keep an `onClick` so tapping and keyboards work too.

## Sound

The kit plays sounds by itself for pieces in a `Grid`, cards, dice, presses, refusals, and the end of a match. Don't repeat those. Add sounds for the rest.

- Give a new game's `Board` the `material` its pieces would be made of: `glass` for gems, `stone`, `metal` for coins, `paper`, `soft`, or `wood`.
- `Status` and beats with `tone="good"` or `tone="bad"` sound on their own, and a beat may name another `sound`.
- For each key moment the kit can't see, such as scoring, a reveal, or a move on a board you drew, call `useSound(state.score, (was, now) => (now > was ? 'good' : null))` in the view, or `playSound('nope')` from a press. `force` from 0 to 1 softens a sound and `pitch` shifts it in semitones.
- Use two or three. The app has one sound switch for every game, so never add a sound setting, a mute button, or audio of your own, and always show on screen what a sound means.

## Recipes

### Board games and puzzles

- Create `const g = grid(rows, cols)` once at the top of the file. Store the board as a flat array.
- `<Grid look="framed">` suits board games and `<Grid look="raised">` suits tap puzzles. Use `checkered` or `plain` for chess-like and sudoku-like boards. Set `maxCell` near 80 for boards of five or fewer columns.
- Put targets, sums, and clues beside rows and columns in `clues`, with `tone: 'good'` when met and `'bad'` when broken. Keep each short: the target as `content` and, if useful, the running total as `note`. Never put them in extra cells.
- Cells take `tone`, `seat` (a tint), `last`, `dim`, `struck` (crosses out the content, which stays visible), `empty` (a dashed outline for a missing piece), `mark`, and `disabled`. Plain numbers and letters in a cell are already styled. Pass `onCell` only when `myTurn`.
- To move a piece, use `const sel = useMove(myTurn ? moves : [], (m) => move('go', m))`, then `onCell={sel.pick}` and `{ ...sel.cell(i), content }`. On a crowded board, `useConfirm(play)` lets a finger preview with one tap and play with a second: pass presses to `press` and draw `held`.
- On any board, `flood(g, from, (i) => open(i))` finds the cells reached by spreading from one cell or a whole area. `routes(g, from, { open, most })` measures shortest paths: `reached` for how far a piece can walk, `path(i)` for the way, and `toward(i)` for pieces that head for the nearest goal. Add `cost: (i) => (mud[i] ? 3 : 1)` when some cells are slower to cross.
- For typed puzzles use `cursor`, `onCursor`, and `onKey` on `Grid` with a `<Keypad>`. In a one-player game `<Controls>` is a toolbar. Put its tools there as `<ToolButton tool="undo" />` (also `notes`, `skip`, `clear`, `reset`), and a hint, if asked for, in a `<HintButton>` there with `hints`, using `tool="check"` or `tool="reveal"` to match. `Controls` arranges and weighs them, so don't restyle them. Give `Controls` `tone="good"` or `tone="bad"` when `status` reports a check, and put an `<AutoSwitch>` inside it.
- `regions` on `Grid` outlines and tints areas of a board. `onPaint` handles dragging across cells and `onAlt` a right click. `trail` draws paths and arrows through cells, as `[{ cells: [0, 1, 2], arrow: true }]`.

### Hexagons, lines, jumps, and stacks

- For hexagons, create `const h = hexGrid(4)` (or `hexGrid(4, 'star')`, `hexGrid(11, 11)`) and draw it with `<Grid hex={h} cell={...}>`. It has the same helpers as `grid`. `look="pegs"` draws holes joined by lines and `turn` rotates the board in sixths. `onAim` on any `Grid` tells which cell is pointed at. `hexMap(['...', '.C..', '.#.'], '#')` reads a shaped map from text, and `find('C')` lists the cells marked `C`.
- For games played where lines cross, such as Gomoku or Nine Men's Morris, give `Grid` the `points` prop: `true` for a full lattice, or a list of `[from, to]` pairs, and hide the cells left unused. Add `look="pegs"` to mark each point as a hole where the connections matter. For movement along those lines, create `const b = lineBoard(5, 5, 'crossed')` once. It works like `grid`, with `'straight'`, `'all'`, `'crossed'` (diagonals through every other point), or your own list of pairs, and `<Grid points={b.links}>` draws it.
- For a track or any board that isn't rows and columns, create `const track: Places = { width: 6, height: 4, at: [[1, 1], [2.2, 1.5]] }` once, one unit per cell width, and draw it with `<Grid places={track} points={[[0, 1]]} cell={...}>`. `ground` takes SVG in the same units for curves and marks beneath the cells. Add `bends: [[1.5, 0.8]]` for points that are no cells, numbered on from the last cell, so `trail` and `paths` can follow a curve.
- For games played on the lines between cells, such as Dots and Boxes, placing walls, or loop puzzles, create `const g = edgeGrid(5)` once. `g.sides(cell)`, `g.beside(edge)`, `g.closes(lines, edge)`, and `g.groups(lines)` relate lines and cells. Draw it with `<EdgeBoard grid={g} edge={(e) => ({ on: !!lines[e] })} cell={(i) => ({ seat, content })} onEdge={(e) => move('draw', e)} aim={turn} />`.
- For a map of towns and roads or any other network played on its lines, create `const net = edgeNet([[0, 0], [1, 0.2], [0.5, 1]], [[0, 1], [1, 2], [0, 2]])` with points about 1 apart. `net.path(a, b, cost)` finds the cheapest way, `net.distances` measures to every point, and `net.groups` gathers joined points. `<EdgeBoard grid={net}>` draws it, with `cell` describing each point. An edge takes `hint` to mark a suggested way and `content` for a small mark at its middle.
- For games where pieces step or jump over others in chains, create `const j = jumps(g)` once and use `j.moves(board, i)`, `j.path(board, from, to)` to check a move, and `j.reach(board, i)` in bots. For moves along a `path` of several cells, such as chained jumps, `useChain(moves, onMove)` works like `useMove`, and `chosen` holds the path so far. Draw piles of pieces with `<Tower layers={[1, 0, 0]} />`, bottom first. Add `ground` for raised terrain that stays put, with a piece standing on top as its child.

### Generated terrain

- For a new map of tiles each match, call `const { tiles, starts } = terrain(random, g, { starts: seats })` in `setup` and keep both in state. It works on a `grid` or a `hexGrid` and gives every cell `'water'`, `'plain'`, `'forest'`, or `'mountain'`. `shape` is `'continent'`, `'islands'`, or `'lakes'`, and `sea` sets the share of water.
- `starts` are far apart with similar surroundings, and joined by land unless the map is islands. `home: ['forest', 'plain']` promises every start those neighbors. Pass `dirs: ALL_DIRS` when pieces move diagonally.
- For your own kinds of land, give `water: 'sea'` and `biomes: [{ id: 'peak', share: 0.1, on: 'high', blocked: true }, { id: 'snow', share: 0.2, on: 'cold' }, { id: 'grass' }]`. The last fills what is left and holds the starts. `worth` says how valuable a kind is near a start.
- To build a map yourself, `noiseField(random, g, { scale: 5 })` gives smooth values from 0 to 1, `landmasses(g, isLand)` lists separate islands, and `fairStarts(random, g, seats, { fits, worth, open })` picks balanced starts.
- For fog of war, keep `fogOver(g)` per seat in state and update it with `explore(fog, sightFrom(g, cell, 1, ALL_DIRS))`. In `view`, send `hideInFog(fog, tiles, '?')`, only the pieces on cells where `isExplored(fog, cell)`, and trim rival moves with `pathInFog`. Let units walk only onto explored cells, and have bots head for unexplored ones. Show the whole map when the match ends.
- Draw ground with a pale `color` on each cell and keep seat colors for pieces. `routes(g, from, { most, open, halt })` finds where a unit can walk, and `halt` stops it on rough ground. Keep maps near 10 by 10 so they fit a phone, and let bots join small steps into one move.

### Landforms on small boards

- To scatter lakes, woods, rocks, and ridges over a `grid` or `hexGrid` each match, call `makeLandforms` from the `make` of `generate` and keep its `tiles` in state: `makeLandforms(random, g, { ground: 'grass', forms: [{ kind: 'lake', size: [3, 5] }, { kind: 'hill', shape: 'ridge', size: 5, gaps: 1 }, { kind: 'wood', size: 3, count: 2, passable: true }] })`. Forms stay apart and all open ground stays joined. It returns null when a form finds no room. `fits` keeps homes clear, `inset` keeps forms off the edge, `edge: 0.5` lets some reach in from it, `cover` asks for a total of cells, and `room: 2` rules out dead ends.
- For a duel, add `symmetry: 'half-turn'`, `'up-down'`, or `'left-right'`. Counts are then per half, and `middle: true` puts one form astride the middle. `const s = symmetry(g)` pairs cells yourself: `s.half` lists one side, `s.twin(i)` finds the match, and `s.both([flag])` places both.
- `makeBarrier(random, g, { lay: 'across', crossings: 2, at: 0.5 })` draws a river, wall, or range from edge to edge. `cells` block, `crossings` lead through, and `side` says which side each cell is on. Pass its `cells` as `taken` to `makeLandforms`. `growPatch(random, g, from, size)` and `makeRidge(random, g, { length, gaps })` make one shape each.
- `makeIsland(random, hexGrid(5), { size: 25, shape: ['neck', 'cape', 'bay', 'round'], keep })` returns exactly that many joined cells. Build a board of just those with `hexGrid(cells.map((i) => [h.row(i), h.col(i)]))`. `chokepoints(g, isLand, { least: 3 })` lists cells whose loss cuts others off, and `isJoined(g, open)` checks that open cells connect.
- `heightMap(random, g, { low: 1, high: 5, peaks: 2 })` gives whole-number heights. `shape: 'slope'` falls one way, `cliff: 1` limits steps, and `drains: true` fills hollows. Pass the result as `height` to `makeStream`. `spreadKinds(random, g, [10, 8, 6], { clump: 0.7 })` deals exact numbers of kinds in patches.
- For towns and roads, `linkCells(random, g, cells, { loops: 2, most: 3 })` joins neighboring cells into one network. `divideNet(random, net, { crossings: 2 })` runs a river or ridge through an `edgeNet`: drop the `closed` edges and draw `line`. `placeNames(random, 12, { kind: 'coast', longest: 8 })` invents names.
- Use two or three kinds of ground, each with one plain effect. Keep a hand-made `fallback` and check in `playable` that the way between goals is neither too short nor too long.

### Chess games and puzzles

- `chessPosition(fen)` reads a position with every rule of movement. Keep only the FEN in state: `const pos = chessPosition(s.fen)`, refuse when `!pos.move(name)`, then `pos.play(name)` and `s.fen = pos.fen()`. `CHESS_START` is the opening. Check a FEN from outside with `readChessFen`.
- `pos.mated()`, `pos.stalemated()`, and `pos.bare()` tell how a game ends. `pos.mates()` lists moves that mate at once and `pos.forcing(2, { limit: 1 })` finds a forced mate in two. Give it few `nodes` inside a bot.
- Draw it with `<Chessboard fen={s.fen} last={s.last} flip={side === 1} onMove={myTurn ? (m) => send(() => move('go', m.name)) : undefined} />`. It handles picking, promotion, and check. Pass `moves` to allow only some, and `marks` to tint single squares by cell. `chessCell('e4')` and `chessSquare(cell)` convert.
- `<ChessPiece kind="knight" side={1} />` draws one piece anywhere. For a bot, prefer `bestOf(pos.moves(), score, random)` over a deep search.

### Blocks that cover several cells

- Describe shapes with `blockShape(1, 3)` for a bar or `blockShape('#./##')` for any shape. `turnBlock`, `flipBlock`, and `blockTurns` turn them and keep each cell in its place in the list, so a domino's halves stay apart.
- Create `const layout = blockLayout(g, { slide: 'along' })` once at the top of a file. Each block is `{ shape, at }`, where `at` is the cell under its top left corner and -1 is off the board. A move is `[block, to]`. Check it with `layout.legal(blocks, move)` and apply it with `layout.apply(blocks, move)`.
- `slide` is `along` (end to end), `straight`, `around` (bending corners), `lift` (to any spot it fits), or `none`. `gates: [{ cell: 2, dir: [-1, 0], only: [0] }]` opens the top edge, and a block that slides up to an open gate leaves in the same move. `walls` blocks cells.
- Draw it with `<BlockBoard layout={layout} blocks={blocks} onMove={(m) => ...} look={(i) => ({ label: 'Crate', color: 'var(--z-wood)' })} />`. Players drag, tap a block and then a spot, or use the keys. `look` also takes `text` per cell, `seams`, and `art` in SVG. `hint` outlines a suggested move.
- For fitting pieces into a frame, use `slide: 'lift', liftOff: true` and start every block at -1. They wait in a tray beneath the board. Pass `onTurn={(i, shape, at) => ...}` and `flips` to add Turn and Flip, also on the T and F keys. `walls="open"` cuts the board to any outline.
- For a sliding puzzle, use `stepPuzzle` with `fewest` and store each step as one number, such as `block * 64 + to + 1`. `joinBlockMoves` merges several nudges of one block into one move. Keep boards near 5 by 6 and ship a few hand-checked layouts, since searching for a solution in the rules is slow.

### Logic puzzles

- For a logic puzzle where the player fills cells to reach one solution, write `export const game = defineGame(sheetPuzzle({ name, description, make, solve, most }))`. It supplies the daily puzzle, difficulty, hints, bot, and leaderboard. Count solutions with `solutions({ choices, play, undo, answer }, 2, 500)` and return `onlySolution(...)` from `solve`. In the view call `const sheet = useSheet(move)` and render `<SheetHeader sheet={sheet} />`, a `<Grid motion="place">` whose `onCell` calls `sheet.fill([[i, value]])`, and `<SheetControls sheet={sheet} status="..." />`.
- For a puzzle solved by a sequence of moves, such as drawing a path, use `stepPuzzle({ name, description, make, solve, problem, done })` and `useSteps(move)` with the same header and controls. Add `fewest: 'Fewest moves'` to rank by the number of steps; a solve longer than the shortest then waits for `finish()`. To rank by any other score, give `ranked: { title: 'Most points', score: (s) => points(s) }`, with `order: 'asc'` when lower wins and `reveal: true` to show the best solution as `answer` at the end.
- When the player walks one piece around a board, give the `Grid` `onSteer={(dir) => ...}` and `motion="step"`, add `<SteerPad onSteer={...} />`, and pass `reset` to `SheetControls`. If answers are stored in a bank as `<puzzle>=<answer>`, `storedAnswers` supplies `read` and `solve`.
- To draw across cells, such as joined walls or a road, give the `Grid` a `ground` of SVG, one unit per cell. `cellOutline(rows, cols, (i) => solid[i], { round: 0.25, inset: 0.07 })` traces touching cells as one rounded path.
- These suit puzzles with one exact solution. For a looser puzzle, such as flipping lights or a tap game, write your own `defineGame`.

### Block pushing puzzles

- For a puzzle where one walker pushes blocks, call `const board = pushBoard({ won })` once at the top of the file and export `defineGame(board.game({ name, description, bank }))`. A board is rows split by `/`, like `"#..../.@b.o/#...."`, where `#` is a wall, `.` floor, `@` the walker, `b` a block, and `o` a target. The bank holds one board per line, with blank lines between easy, medium, and hard. Add the answer after `=` as `urdl` steps for boards too large to solve during play.
- Give it one twist. Name your own `blocks`, `floors`, and `solid` characters, read a goal after the board with `extra`, and decide the win in `won(room, pos)`. `push` replaces a push, as for merging or sliding, `enter` and `walk` close cells, and `after` adjusts the position after each step. Return new positions and never change one in place.
- In the view, call `const play = usePush(board, move)` and put `<SheetHeader sheet={play} label="Pushes" value={play.pushed} max={10} />`, `<PushGrid play={play} walker={...} block={...} floor={...} cell={...} />`, and `<SheetControls sheet={play} reset />` straight inside `Board`. It handles swipes, taps, arrow keys, and arrow buttons. Label cells through `cell`.
- To make boards in `setup`, keep them small. `pushFloor(random, rows, cols, { walls })` scatters walls, `board.write` spells a board, and `board.rules().solve` finds an answer. Pass `make`, `...board.rules()`, and the rest to `stepPuzzle`.
- `solvePuzzle(start, space, { nodes: 400 })` finds the fewest moves in any puzzle described by `{ moves, apply, key, solved }`. `explorePuzzle` lists every reachable position, `beamSearch` handles larger ones, and `trialWins` measures how often random or greedy play wins, so dull puzzles can be dropped.

### Word games

- Use the built-in dictionary: `const words = sharedWords()` at the top of the file. It holds about 10,000 English words of 3 to 7 letters. Check guesses with `words.has(guess)`, choose answers with `words.pick(5, ctx.random)`, and find what a rack spells with `words.spelled(rack)`. Bots choose from `words.common` or `spelled`. Don't call `all()` in a move or a bot.
- Only for a theme or for longer words, write 100 to 200 family-friendly words into `words.txt`, read it with `import list from './words.txt'` (no `?raw`), and look them up with `wordList(list)`.
- Show letters as tiles with `<Keypad>`, `<Grid>`, or `<LetterRack>`, and avoid a bare text field. For typed guesses use `<Keypad enter listen onKey={...} />`, which sends lowercase letters, `'Enter'`, and `'Backspace'`, and put no extra Submit or Delete buttons beside it. Keep other buttons to one short row.
- To spell words from letter tiles, check that a rack holds a word's letters with `tilesFor(rack, word)`. In the view, `const s = useSpelling(rack, { onEnter: (w) => send(() => move('play', w)) })` handles typing, and `<LetterRack spelling={s} />` draws the tiles. `s.shuffle()` and `s.clear()` suit buttons.

### Crossword tile games

- Make the board once at the top of a file: `const cw = crossword(10, 9)`, or `crossword(['#...#', '.....'])` for another shape. Keep to about 11 columns. The board in state is one string that starts as `cw.blank`.
- Deal from `letterBag({ a: 9, e: 12, t: 6 }, random)` with `dealLetters(bag, seats, 8, { fewest: 3, most: 4, copies: 2 })`, top up with `refillRack`, and trade with `swapLetters`. Hide other players' racks and the bag in `view`.
- Use `const words = sharedWords()`. Leave rare letters out of the bag so that most racks can make something.
- A play is a list of `[cell, letter]`. In the move, `const p = cw.play(s.board, tiles, words, { rack })` checks it. Refuse with `p.problem`, then score `p.words` and keep `p.board`. Where each player builds freely, judge the whole board with `cw.check(board, words)`.
- Bots take the first of `findPlays(cw, board, rack, words.common, { accept: words, nodes: 3000, score: (p) => points(p), random })`. Give weaker bots fewer `nodes` or a play further down, and swap when none is found.
- In the view, `const d = useCrossword(cw, board, rack, { words, key: turns, listen: active, onEnter: play })` handles tapping, dragging, and typing. Draw `<CrosswordBoard draft={d} cell={(i, letter) => ...} />` and `<LetterRack spelling={d} />`, add `<CrosswordTool draft={d} tool="shuffle" />` and `tool="clear"`, and show `d.problem` or the score of `d.play` in the status line. `line: false` lets tiles go anywhere.
- Invent your own name, board, bonuses, and scoring. Don't copy a commercial game's board, letter values, or multipliers.

### Card games

- A card is a string such as `'TH'` or `'AS'`. Use `deck('standard', random)`, `deal`, `draw`, and `sortHand`.
- End after one hand or a few, within about 100 moves. Deal 5 to 7 cards, draw at most once a turn, and when the stock runs out end the hand and let the fewest cards or points win.
- For cards on the table that players pick, as in fishing games, use `<CardField groups onPick>` inside the table, and find combinations with `sumsTo` and `splitSums`.
- Order: `<Seats scores notes compact>`, an optional `<TableBar>` for facts such as the round or the suit in play, a `<CardTable>`, `<Status turn>`, then `<Hand cards onPlay playable group={suitOf}>`.
- Fill the table with cards. Show piles, lanes, and scores on the table as cards, such as `<Spread>` or `<Pile>` with a `note`, and keep `<Tile>`s and `<Panel>`s off it.
- Inside the table, put the stock and discard in `<Piles>`: `<Pile count={n} label="Draw pile" note={n + ' left'} onPick={draw} />` and `<Pile cards={[top]} label="Discard" />`. Tapping the stock draws, so it needs no extra button. Keep the table itself for cards, and use `<CardTable>` for them, never a `<Panel>`.
- For tricks, keep the latest finished trick in the view as `{ plays, winner }`, call `const t = useTrick(plays, last, id, { rules: {} })`, render `<Trick {...t.trick} />` in `<CardTable steady>`, and hold input back while `t.busy`. `<Trick>` seats up to eight. Where suits don't count, use `rankRules({ power, ties })` or `matchRules(['7'])` and find the winner with `judgeTrick`. A tied trick has a null `winner`, and `deep` on `<Trick>` makes room for several cards from one seat.
- Show suits with `<SuitMark suit>` and a card in text with `<CardChip card>`. Choose several cards with `usePick`. Cards animate by themselves.
- Lay melds and discards out with `<Spread cards>`. For tiles or your own cards, pass `faces={{ draw, name }}` to `<Hand>` and `<Spread>`, use `layout="rack"` for tiles, and `confirm` where a stray press is costly. `usePace(plays, key)` shows a growing list of plays one by one. Pass `true` as its fourth argument when a `useBeat` tells those plays.
- For games where each turn draws and discards, extend `DrawTable` in state and run turns with `drawTurns({ first, take, most, auto, hold, reshuffles, check, onDiscard })`. Start from its `deal`, call `draw`, `discard`, `play`, or `swap` in moves, and return its `see` from `view`. `lastRound` gives everyone one more turn after a knock.
- For bids, put `<BidPicker bids={bidRange(0, 13)} onBid={myTurn ? (n) => move('bid', n) : undefined} />` in the table above the hand and check the move with `readBid`. Add `suits` to bid a suit too. For an auction, keep `openAuction(seats, bids)` in state, call `raiseBid` and `passBid`, and pass `open={(n) => openBids(a).includes(n)}` with `onPass`.
- After each hand, show `<HandRecap title columns rows onNext />` in the table, one row per player or side with `values`, `change`, and `total`.
- For games of attack and defense, keep each attack as a `Bout` (`{ attack, defense }`) and show them with `<Bouts bouts most={6} />`. `beatsAttack(card, attack, { trump })` decides what beats what, and `coverAttacks` helps bots. `useBoutPick(bouts, can, play)` answers from the hand, and `useBoutRound(bouts, last, id)` holds a finished round before sweeping it away. Put the status and buttons such as taking cards in `<BoutActions status={<Status>…</Status>}>`. Where players go out, keep the seats that left in an `out` list with `markOut`, pass turns with `nextInPlay`, end with `shedResult`, and show it with `<Seats {...shedSeats(left, out)} />`, `<ShedRecap>`, and the `hint` from `useShedEnd`.

### Dominoes and tiles

- Dominoes are strings such as `'36'`. Use `dominoSet(random)`, `emptyLine()`, `linePlays`, and `layDomino`, then `<DominoBoard line ends onEnd>` in a `<CardTable>` and `<Hand faces={DOMINO_FACES} layout="rack" size={44}>`.
- Mahjong uses `mahjongSet(random)`, `MAHJONG` (or `setsAndPair` for other tiles), and `faces={MAHJONG_FACES}`.

### Dice games

- `<Dice>` tumbles on each throw. `sticks` draws throwing sticks that show 0 or 1, `kernels` draws kernels, `cowries` draws shells, `long` draws long dice, and `total` can be a function that scores the throw, such as `countLots`, which counts a blank throw as one more than the dice.
- Put `<Dice values count>` or `<Die>`s inside a `<Panel>`, with the turn total as `<Stat big>` and progress in a `<Meter>`.
- Keep the last throw in state so players see what a computer player rolled.
- Give each `<Die>` a `roll` that changes with every throw, such as `roll={state.rolls}`, and leave it out for kept dice. Give `<Dice values>` a `roll` too.
- Players choose whether rolls happen by themselves or by hand. For a race, extend `Race` in state, start from `raceStart()`, and run turns with `raceTurns({ roll, canMove, auto: true })`: `start` in `setup`, `ready` and `done` in the move, and a `roll` move that calls its `roll`. In the view call `const r = useRoll(state, () => send(() => move('roll')))`. Read `r.race.dice` and `r.race.passed` in place of the state's, and render `<Dice {...r.dice} />`, which adds the Roll button and the switch.
- For any other step that needs no decision, such as the first roll of a turn, call `useAuto(myTurn && !rolled && roll)` and put `<AutoSwitch />` under the buttons. Never automate a real choice, such as whether to roll again.
- Where players keep some dice and roll the rest, create `const r = rerollTurn({ dice: 5, rolls: 3 })` once, keep `r.start()` in state, and call `r.roll(s.turn, keep, random)`, `r.keep(s.turn, keep)`, and `r.reset(s.turn)`. Add `lock: true` when kept dice stay kept. Bots weigh `r.choices(s.turn)` and `rerollOdds`. In the view call `const k = useReroll(s.turn, (keep) => move('roll', keep))` and render `<RerollDice {...k.dice} />`, `<RollButton {...k.button} />`, and `<DiceFoot auto={false} />`. `<DiceRanking>` folds the order of rolls away. `miniReroll` and `miniKeep` do the same for a mini view.
- Run a short match of rounds with `startRounds(seats, { rounds: 5, scoring: 'penalties' })`, or `scoring: 'lives'` or `'points'`. Call `penalize`, `reward`, or `handOver`, then `endTurn` after each seat or `closeRound` after a round, and return `roundsResult(t)` from `end`. Nobody is knocked out: `stop` ends the match after the round in which a score reaches it. Show `<RoundBar tally>`, `<RivalChoice>`, and `<RoundSheet tally>`, and use `roundsSummary`, `ROUND_WINS`, and `miniRival`.
- Hide dice under `<DiceCup dice open roll seat onPress />`.

### Race games

- For a race around a shared track, describe it once with `raceCourse({ routes, each, lane, safe, enter, stack, capture, block })`. Each route lists the squares one player visits, and routes meet wherever they share a square. `courseRing` and `courseLap` build routes, and `courseFor` keeps one course for each table size.
- Run turns, extra throws, and bots with `const race = courseRace({ course, roll, played, bot: { odds: diceTotals(2) } })`. Extend `CourseState`, return `race.start(seats, rest, random)` from `setup`, and spread `...race.game` into `defineGame`. Return true from `played` to earn another throw. `split` plays dice one by one.
- Place the squares, bases, and homes with `courseLayout(squares, { bases, homes })` and draw everything with `<CourseBoard race={race} state={state} move={move} layout={layout} turn="face"><Seats compact scores={race.scores(state)} goal={each} /></CourseBoard>`. `spot` marks squares and `piece` draws your own pieces.
- `courseCountSetting` and `courseCount` let players choose how many pieces each has. For a race with rules of its own, use `raceCourse` alone and `chooseRaceMove` for bots.

### Aiming games

- For balls or pucks that roll and collide, such as billiards, putting, or curling, create `const a = arena({ width, height, radius, walls, posts, holes, zones })` once at the top of the file. Keep resting places in state as `spots`.
- A move takes a `Shot`. Check it with `checkShot(args)`, call `a.roll(s.spots, body, shot)`, and judge the result from `first`, `hits`, and `drops`. Start `s.replays` with `replays()` and keep each shot with `remember(s.replays, { seat, from, shot, body })`.
- In the view call `const shots = useShots(state.replays, a)` and render `<ShotTable {...shots.table} arena={a} spots={state.spots} onShoot={myTurn && !shots.busy ? shoot : undefined} />` inside `<Board width={900}>`. Pass `turn={shots.lit}` to `<Seats>`. Use `gesture="pull"` and `guide="path"` for putting, `gesture="push"` with `arc` and `range` for sliding pucks down a lane, and `gesture="flick"` with `place` for discs placed along a line and aimed with care. Add `freehand` to aim without snapping to targets and `guide="half"` to leave distance to the player's judgment. `turn={n}` turns the table `n` quarters counterclockwise to bring a player's side to the bottom. A wide table stands upright on portrait screens and sizes itself to fit, so make `width` larger than `height` and leave out `tall`. SVG children draw the ground in table units, `pins` stay upright over a point, and `ghosts` show other players' balls faintly. `linger` in `useShots` holds the view after a shot that ends a round. For thrown balls, draw your own aim with `preview`, your own ball with `art`, and hear taps on the table with `onTap`.
- For a throwing surface `ShotTable` doesn't suit, spread `useThrow({ live, onSkip, onPress, onMove, onRelease, onKey }).bind` on your own `<svg>` and call its `fired()` when a throw leaves. For an unsteady aim, on any surface, keep `const drift = useDrift()`, draw the mark inside `<Drifting drift={drift}>{(at) => ...}</Drifting>`, and read `drift.now()` on release.
- Bots aim with `toShot`, `a.cast`, `a.clear`, and `a.powerFor`, try a few shots, bound the work by adding up `cost`, and add error with `wobble`.
- For any other play that unfolds over time, `useReplay(replays, make)` shows each one in turn. Give its clip `sounds: [{ t: 0, sound: 'throw' }, { t: 0.4, sound: 'thunk' }]`.
- `useShots` sounds launches, hits, and drops. Change them with `sounds: { launch: 'slide', out: 'splash' }` and add one for the result with `outcome: (play) => (play.sunk ? 'good' : null)`.

### Slopes and terrain for rolling

- For ground that bends rolling balls, make `const field = slopeField([{ shape: 'ramp', from, to, r: 80, fall: [0, 1], steep: 1.5 }])` and roll on `const a = field.over(arena({ ... }))`, or pass `field.zones` to `arena()`. A `'ramp'` falls the way `fall` points, a `'hill'` falls outward, and a `'bowl'` inward. Give `to` to stretch one into a bank, ridge, or valley.
- `steep` is the pull as a share of friction. Below 1 a ball drifts and can rest there. From 1.4 to 2 nothing rests there and a ball can curve around an obstacle. Soft shots bend more than hard ones. Keep starting places and the ground just before a goal flat.
- Bots aim across slopes with `field.aim(a, from, to, { carry })` and look for a curve around obstacles with `field.bank(a, from, to)`. Both return `{ shot, miss, cost }`. `field.at(x, y)`, `field.pull(x, y)`, and `field.crosses(a, b)` tell where the ground slopes.
- Draw slopes inside `<ShotTable freehand>` with `<SlopeGround field={field} width={w} height={h} />`, which shows bands and downhill arrows. `paints` recolors them. `guide="path"` follows the curve, or draw your own in `preview` from `field.path(a, spots, body, shot)`.
- To roll among the obstacles of an arena map, spread `rollTerrain(map, { bounce })` into `arena()`. `bounce` can differ by kind, as in `{ hedge: 0.3, wall: 0.7 }`. Mud slows balls. Bots find the way round with `map.route` and `map.path`.

### Hidden-role games

- Give each side an opposing goal and say in one short sentence how it wins. Balance both sides at every table size: a lone saboteur needs cover, such as honest failures, noise, or a second chance, and the others need real clues. The hidden side works against the others. Avoid cooperative secret helpers. Show both sides' progress toward winning.
- Give a social deduction game a `view` that keeps roles secret. Zolvery decides where online matches run, the same way for every game. In a secret phase let every seat act, since whose turn it is stays public. Keep talk to fixed choices and use no free text or timers.
- Declare roles once with `const cast = hiddenRoles({ sides: { spy: 'bad', guard: 'good' }, sees: (viewer, other, side) => ... })`. Deal with `cast.deal(seats, ['spy'], 'guard', random)`, fill `view` from `cast.see(roles, seat, over)`, and end with `cast.win(roles, side, label)`. Size sides with `forTable({ 5: 1, 7: 2 }, seats)`. Use `boards: { wins: SIDE_WINS }`.
- Collect simultaneous secret choices as `Ballot`s with `castVote`, return `awaitingVotes` from `turn`, and show `privateVotes` in `view`. Reveal them with `votesBySeat`, or with `anonymousVotes(ballots, random)` when nobody should learn who chose what. Decide with `hasMajority` or `mostVotes`.
- For discussion, add `settings: { talk: discussionSetting() }`, let each player make one statement, and check it with `readStatement`, `readStance`, and `readClaim`. Keep the latest outcome in state, since at the fastest speed computer players online move without pauses.
- Bots weigh who is on the hidden side with `deduce({ known, count, lean, pairs, groups })`, which gives `odds` per seat and `risk(seats)`. `whim(...)` keeps a bot's mind steady through a game.
- In the view, call `const cover = useCover()` and render `<Council head={<RoleHeader title prompt error news secret goal role art cover={cover} beat={beat} active={active} />}>`. Give `RoleHeader` `tone="bad"` for the hidden side only. `prompt` is the one sentence saying what to do now or what the table waits for, `title` is the round, and `news` is one brief line on the latest event. The role, `goal`, and `secret` appear in a plain panel with a dashed outline, marked "Only you see this". Frame other private content, such as a hand, in `<Private>`, and draw private marks on a map as dashed lines in `--z-hush` over `--z-hush-tint`. Keep these games mostly neutral, with color for the hidden side, the team under discussion, and outcomes.
- Inside `Council`, render `<Roster seat={(i) => ({ note, secret, value, team, vote })} onPick canPick picked beat={beat} />` with about one short line per player (add `seatColors` only if players' pieces appear in `seatColor` elsewhere), then `<Controls>` without a status, holding `<Talk>`, `<VoteButtons>`, or buttons. Show private marks only while `cover.open`, and give `useDraft` a key for the phase. Fold reference such as the roles in play into `<Reference title>`.
- Always tell moves with `useBeat`, so players can follow computer players. Compare `was` and `now` to find each public move and each revealed outcome. For statements, `const stanceBeat = useStanceBeat()` gives `stanceBeat(seat, stance)`. Skip the player's own statements and single secret votes. Use `mark` and `hit` for a word on each tile, such as "Accuses" and "Accused", and `long: true` for verdicts and eliminations. Never tell what only one player knows.
- Let the last move land before the reveal: `const over = !!result && !beat.busy`, `const active = myTurn && !result && !beat.busy`. Show roles and the record only when `over`.
- `RoleHeader`, `Roster`, and `Controls` keep their size. Keep `prompt` and `news` to two lines each. Put the controls of every phase in one `Controls` with a `height` near their usual size, and wrap other changing content in `Steady`.
- Turn secret cards face up with `<Reveal cards id sealed waiting />`. Players remember past rounds themselves: `<VoteHistory rounds>` (give a round `cells` for other evidence, such as claims) and anything in `<GameRecord>` show only at the end. Put it in `side` when `useRecord()` is true and widen the `Board` to about 1040. Only where past rounds are central, offer `settings: { record: recordSetting() }`.

### In-person party games

- These are played by people in one room sharing one device, with spoken clues. Declare who may play with `group: { players: [3, 8], scoring: ['players', 'teams'] }` and leave out `seats`. The platform asks for players, names, and teams on its setup screen and shows that count wherever the game is listed, so never build your own setup screen. Add a simple `bot` so the checks can finish a match.
- `scoring` lists `'players'`, `'teams'`, and `'together'`. `teams` in `group` is a count or one name per team, as for any game with teams, or a range to choose from. Teams take the usual names and colors, and list no players unless the group adds names, so count turns per team and call `takerName(roster)` for who is up. In `group`, `open: true` keeps no list of players when everyone plays together. Put every other choice in `settings`. `choiceSetting('Turn length', [30, 60, 90], 60)` makes one from numbers, read back with `Number(settings.id)`.
- Keep prompts in `prompts.txt`, one a line under `== id|name|hint|figure`, and create `const bank = promptBank(text)` once at the top of the file. Write at least 60 family-friendly prompts per deck. `Kayak|Canoe` is a pair, read with `bank.pair(p, random)`, and a line `--- 2` sets the level of the prompts below. Store prompt numbers in state and deal with `bank.draw(deck, count, random, { seen })`, where `deck` may be `'mix'`.
- For a game of timed turns, write `const party = partyGame({ name, description, bank, group: { players: [2, 10], scoring: ['teams', 'players'] }, rounds: [2, 3], plan: { limit: 1 } })`, `export const game = defineGame(party.rules)`, and a view that returns `<PartyView party={party} move={move} accent="clay" intro="..." how="..." />`. It supplies decks, settings, the clock, recap, scores, and changes of players between turns. Add `options` and a `plan` function to offer one prompt or many per turn, `levels` with `worth` for a private choice of difficulty, and `peek` to show the prompt privately first.
- For any other flow, build it from the pieces. Make a roster in `setup` with `partyRoster(ctx.group)`, find whose turn it is with `turnTaker(roster)`, name them with `takerName(roster)`, move on with `passTurn(roster)`, score with `addPoints(roster, who, 1)`, show `<PartyScores roster turn strip />` or `<PartyScores roster goal />`, and end with `partyResult(roster, { goal })`.
- Let players join and leave during a match with `change: (s, { group }) => regroup(s.roster, group)` inside `group`, and write `group` after `setup`. Return a reason from `hold: (s) => s.phase === 'play' && 'Finish this turn first'` while a turn is under way, and list settings that may change in `anytime`. Keep `roster.ids[who]` in any record of past turns and read it with `placeOf` and `nameOf`. In tests, start with `play(game, { group: { players: 5 } })`, or `{ players: [] }` for teams alone, and call `await m.regroup({ players: 6 })`.
- Show a secret to one player with `<Handoff names={roster.names} who={i} id={turn} onDone={...}>...</Handoff>`. Leave out `who` and pass a function child to go around the whole table. Keep secrets out of everything else on screen. When the same board is shown privately and then to everyone, pass `shared={{ label, content, actions }}` so it keeps its place. Pass `actions` for your own buttons below the frame.
- `<Handoff>` and `<TimedTurn>` have a Hide button that covers the secret while play goes on. Elsewhere, write `const cover = useCover(true, round)`, `<HideButton cover={cover} />`, and `<Covered cover={cover}>...</Covered>`. Give `<TimedTurn hideable={false} />` when everyone should see the prompt.
- Every timed party game shows the same clock. Run one with `<Countdown seconds={60} />`, or drive it with `useCountdown(seconds, { ready: 3, onEnd })` and show it with `<Countdown clock={clock}>...</Countdown>`, whose children sit beside the time. `<TimedTurn prompts text seconds plan onDone />` plays one turn, and `<TurnRecap turn text plan onFix />` reviews it. Record turns with `readMarks`, `closeTurn`, `fixMark`, and `scoreTurn`, and pick decks with `<DeckPicker bank seen onPick />`. `<BigText text />` fills a box with one large prompt.

### Answers written together

- For online games where each player submits on their own device and all entries are revealed at once. Give the game a `view`.
- Keep the round's entries in state as `Ballot<string>[]`. Return `awaitingVotes(s.entries, from)` from `turn`. In the move, check the phase and call `if (submitEntry(s.entries, seat, readText(arg, LIMITS), from))` to advance once everyone is in. Share one `LIMITS` object, such as `{ words: 1, noun: 'clue' }`, between rules and view.
- Build `view` with `entriesSeen(s.entries, seats, me, { open })`. It keeps written text from spectators. Keep player text out of `result.label` and `summary.ts`, and give such games no leaderboard.
- Compare entries with `groupEntries(entries)`, which gathers matches. `sameWord` ignores case and plurals, `nearWord` forgives small typos in a guess, and `sharesRoot` catches a clue built from the answer. End a cooperative game with `togetherResult(seats, score, goal)` and set `coop: true`.
- Take text with `<EntryField label="Your clue" id={round} limits={LIMITS} check={(t) => problem} onSend={(t) => move('clue', t)} onError={setError} />` and show entries with `<EntryList id={round} entries={[{ seat, text, sealed, struck }]} />`. Reserve room for both with `Steady`.
- So one absent player can't hold up a game with a `view`, add `carryOn: { play: (s, absent, ctx) => { ... } }`. After a minute without a move (`after` sets the seconds), a waiting player may carry on, and `play` skips or fills in for the `absent` seats and moves on. `fillEntries(s.entries, from, (seat) => entry)` fills in for them. Let absent players act again next round. Test it with `await m.carryOn()`.
- `<EntryField>` keeps unsent text across a reload. Give `useDraft(empty, round, 'name')` a name to keep other unsent choices too.
- Let the rules start the next round at once and keep the finished one in `view`. `const recap = useRecap(finished)` holds it on each screen until `recap.next()`, so no extra round of moves is needed.

### Abilities and card effects

- Write cards and powers as data and build them once with `const powers = abilities(DEFS, { effects, purse, pay, currency, reach })`. A definition is `{ name: 'Heal', cost: 2, range: 1, effects: [{ do: 'heal', n: 3 }] }`. Leave out `range` for an ability without a target.
- Each kind of effect has `apply`, which changes state in place, `useful`, `text` as a command such as `heal 3`, and `brief` for a word or two. The first effect chooses the targets. Add `to` to say whom an effect touches and `when` for a later moment.
- In a move call `powers.use(ctx, id, at)`. Bots and previews call `powers.targets(ctx, id)` and `powers.apply(copy, id, at)` on a cheap copy of the state. `powers.text(id)` explains it.

### Card battles and deck building

- Keep cards as data in one object by id, such as `{ imp: { name: 'Imp', cost: 1, power: 2, group: 'wood', aims: true, effects: [{ do: 'draw' }] } }`. Around 20 to 40 cards, one strength number per card, and three lanes stay readable on a phone. Invent your own world, names, and terms.
- Use `abilities` with `aims: true` on cards that take a lane. `pieces` puts creatures in play, and an effect with `when` waits for `powers.trigger(ctx, id, 'gone', at)`.
- For lanes, keep `sides[seat][lane]`. `laneTargets(sides, seat, lane, 'across')` picks pieces, `openLanes` lists free lanes, `isLane` checks a move, and `clash(a, b)` settles a fight.
- Share one `deckRules({ cards, size: 16, copies: 2, groups: 1 })` between rules and view. Open the match with a phase where both seats send a deck in a move and the rules call `rules.read(arg)`. Write ready-made decks with `deckOf({ imp: 2 })` and offer them with `<DeckBuilder rules decks face art words onPlay waiting />` inside `<Board fill={false}>`.
- Describe each card as a `BattleFace` and draw hands with `<Hand faces={battleFaces(face, words)} layout="rack" size={92} holds={5} selected onPlay drop={{ onDrop, accepts, onDrag }} />`. Let players press a card and then a place, or drag it there. `readLaneDrop(target)` names the place dropped on.
- Draw the board with `<Lanes count={3} place={(seat, lane) => ({ card, face, target, onClick })} note push top={<LaneSide />} foot={<LaneSide />} />`. `note` previews what each lane will do, `push` animates an attack, and `<Purse value label />` counts what a side can spend. Put `<CardNote face>`, the hand, and the end-turn button in `<BattleControls note action>` on a board about 740 wide.
- Plan a bot's turn with `planTurn(state, { moves, apply, score, key, nodes: 150 })` and play its first move. Score a plan by playing out the end of the turn and the reply on the board. Hide cards still to be drawn from the plan.

### Real-time games

- Declare `realtime` with one seat, or two to six seats and `realtime.bot`, `moves: {}`, and no view, bot, or turn. With several seats, `inputs[seat]` is what that seat holds, state stays under 4,000 characters, and there are no boards or daily matches.
- Keep everything `tick()` needs in state. Avoid `Intl`, locale methods, and browser globals in rules, and keep view-only code in functions the rules don't call.
- The view calls `useRealtime<typeof game>()`. Draw with `<Playfield onInput={run.input}>`, read inputs with `readPad`, answer from `realtime.bot` with `toPad`, move bodies with `arena().fly()`, and smooth motion with `useRealtime({ glide })`.
- Draw the field flat and from above. It is neutral grey, so draw players in `seatColor(seat)`. `hud` lays a menu or readout over it. Show any time limit counting down with `<Meter bar label="Seconds left" value={left} max={limit} />`.
- For a second action, such as passing beside shooting, give `Playfield` an `altButton` and `readPad` a list of `alts`. `controls="steer"` suits team sports. `swapButton` and `picks` switch whom a player controls, heard through `swaps`, and `showKeys` labels the buttons with their keys.
- For gestures of your own, such as pulling back a sling, pass `grab={{ label, down, move, up }}`, hear keys through `onInput={(input, pad) => ...}`, and pace what you send to `run.input` with `padSender()`.
- Since nobody takes turns, give `<Seats>` `turn={[]}` while play goes on, and name a role such as the server in `notes`.
- Give `useRealtime` `sounds` that compare the state before and after each step, such as `sounds: { collect: (was, now) => now.score > was.score, bump: (was, now) => jolt(was.ball, now.ball, 800) }`. Return true, a force from 0 to 1, or `{ force, pitch }`. `loops: { rolling: (s) => s.speed / 500 }` keeps a sound going while something moves. Never play sounds inside `tick()`.

### Team sports

- Build a real-time game where each player steers one member of a team on `teamSport({ court, size, net })`, created once at the top of the file. Times in its options are seconds. Return `sport.start({ goal, seconds }, random)` from `setup`, set `realtime: { rate: sport.rate, maxSteps: sport.maxSteps, tick, bot }`, and `end: sport.end`. `tick` calls `sport.tick(s, inputs, random, hooks)`, and `bot` calls a function made once with `sport.bot({ canShoot, worth })`. Players without the ball switch only by hand, so always offer `swapButton` and `picks`.
- `net` gives plain goals. For your own shooting, add `hooks.shoot`, which calls `sport.send()`, and `hooks.meet` with `hooks.met`, which call `sport.score()`. Keep extra fields in an interface extending `SportState`.
- In the view, `useRealtime({ glide: sport.glide() })` and `lookAtSport(sport, s, me)` give `flip`, `picks`, and whether to show Shoot and Pass or Check and Switch on a `<Playfield controls="steer">`. Draw `<RunnerFigure>` inside `<RunnerLayer>`, `<SportBallMark>`, and `<SportTimer>` in `overlay`, and `<TargetMark>` and `<SportTrail>` inside the field.
- `sportPlay({ ... })` works like `teamSport` and adds extras that stay off until named: `meter` for hold-and-release shots, `dribble` for sharp cuts, `tackle` for a steal that can miss, `air` for lofted balls and jumps, `hold` for a possession clock, `keepers` for goalkeepers (give the court a `line`), `balls` for several balls, and `freeze` for timed freezes. Its hooks add `fire`, `act`, `touch`, `arrive`, `land`, `goal`, `saved`, and `after`. `sport.loft()` and `sport.lob()` send a ball through the air, `sport.award()` scores without stopping, and `sport.freeze()` holds a runner in place. In the view, `lookAtPlay(sport, s, me)` gives `second` and `swap` for the buttons. Draw `<ShotMeterBar>`, `<ReleaseNote>`, and `<PlayTimers>` in `overlay` and `<LandingMark>` inside the field.
- `shotMeter`, `holdClock`, `goalkeepers`, `scoreOn`, and `innings` also work alone. For innings or alternating drives, leave out `goal` and call `innings({ count, outs }).out()` as each out is made. `<SportCountdown>` shows any timer with its seconds and a shrinking line.
- To let several people share a side, set `seats: [2, 6]` and `teams: 2`, keep `size` at least half the most seats, and pass `sides: seats` to `sport.start`. Label the second button Call while `look.supporting`, and Dash while `look.crowded` and defending. `useSportNames(sport, s, me)` gives each side's `name`, callouts with `say(side, 'score', 'scores')`, and a `tag(i)` for `RunnerFigure`. A game with its own `tick` handles that button with `sport.askOrDash(s, seat, push)`.
- With `teams`, also set `squad: sport.squad` and pass `squad` from `setup` to `sport.start`. Setup then says how many play a side and lets players choose whether to switch into computer teammates or keep them permanent. Permanent teammates add seats to `s.seats`, so a game with its own `tick` calls `sport.read` once a step, acts for every seat, and uses `squadSeats(s)` for its own `end`.
- For games with another flow, take single pieces: `sportClock`, `court`, `arcs` for flights with height or curve, and the movement, control, and possession methods of `teamSport`, which accept extra balls from `sport.newBall()`.
- `useRealtime({ glide: sport.glide(), ...sportSounds(sport, me) })` sounds passes, shots, catches, steals, dashes, bumps, goals, and the clock. Swap single sounds with options such as `{ pass: 'throw', shot: 'throw', bump: 'bounce', dash: false }`, add a `move` loop such as `'gliding'`, and put the game's own extra sounds in its `sounds` option.

### Free-for-all arenas

- For a real-time game where everyone plays for themselves in rounds, create `freeForAll({ court, radius, speed, dash })` once at the top of the file. Spread `start({ goal, seconds, seats }, random)` into state and place everyone with `lineUp(s, spots)`. In `tick`, call `read` and `tick`, and line up again on `restart`. `move`, `dash`, `dashing`, `separate`, and `tidy` work as in `teamSport`.
- `knock(s, i, from)` takes a runner out and scores without stopping play. `settle(s)` ends the round once one side is left, and the match when that wins it. `aim(s, i, { push, was, far, ok })` picks a rival to throw at. Bots answer with `freePad(seat, x, y, 'main')`.
- `returnFlight({ speed, range, hang })` flies a throw out and back to its owner, and `recall` turns it early. `pickupField({ kinds, every })` lays power-ups on the field. Draw players with `<FreeRunner>`, which marks each with a shape of its own, and put `<SeatKey seat>` in the `notes` of `<Seats>` to show the same shape there.

### Mallets and pucks

- For air hockey and other games where a dragged mallet strikes a puck, create `malletTable({ width, height, corner, mouth, puck, mallet })` once at the top of the file. Keep `table.place()` mallets and a `table.rest()` puck in state, run the match with `sportClock`, and call `table.step(puck, mallets, pads)` in `tick` with each seat's `readPad`.
- `step` reports `by` and `force` for a strike, `rail` and `post` for bounces, and `into` for the side whose goal the puck entered. Keep `force` and `rail` in state for one step so `sounds` can voice them. `idle` moves the mallets alone during pauses.
- Bots move with `table.toward(m, x, y, speed)`, read shots with `crossing()`, aim bank shots with `bank()`, and check `canStrike()` before lining up.
- Use the default `Playfield` controls. Pass over or nudge a puck that sits still, so play never stalls.

### Arena terrain

- For obstacles in a real-time arena, create `const maps = arenaMaps({ court, radius: 20, keep: [{ x, y, r }] })` once at the top of the file. `keep` holds bases and starting places open. Keep only `maps.draw(random)` in state and read `maps.of(s.map)` in `tick`, bots, and the view. Each number gives the same map on every device.
- Maps are the same for both sides and every open place can be reached. `symmetry` is `'half-turn'`, `'left-right'`, `'four-way'`, or `'none'`. `styles` picks among `'lanes'`, `'gates'`, `'river'`, `'island'`, `'grove'`, and `'fort'`, `cover` sets how full a map is, and `gap` the narrowest way through. `fixed` adds hand-made maps, and `maps.draw(random, name)` chooses one of those or a style.
- After moving runners, call `map.push(p)` on each. Multiply speed by `map.pace(p.x, p.y)`: mud slows and tracks speed up. `map.under(x, y)?.kind === 'spring'` marks a spot where your game refreshes something, such as a dash. Place runners and pickups with `map.stand(x, y)` or `map.spread(count, random)`.
- Hedges and water stop only runners. Walls, rocks, and trees also stop throws and shots: check `map.sight(a, b)` and stop a shot with `map.cast(a, b)`. `traits` changes how a kind behaves.
- Bots head for `map.route(p, goal)` and check `map.clear(ax, ay, bx, by)`. Work out routes a few times a second and keep the next turn in state. `map.openings(x)` lists the ways across the field, and `map.shelter(p, threat)` finds cover.
- Draw it inside `<Playfield>` with `<ArenaTerrain map={map} />`, under the runners. `layer="ground"` and `layer="solids"` let markings sit between the two.

### Generated layouts

- To make a new table, course, track, or board for each match, call `generate(random, { make, playable, fallback })` in `setup` and keep the result in state as plain data. `make(random)` returns one candidate or null, `playable` rejects bad ones, and `fallback` is a hand-made layout that always works. Add `score` to keep the best of all `tries`. A daily game then gives everyone the same layout. Keep what must feel the same every time, such as flippers or goals, fixed and generate the rest.
- `scatter(random, count, { from, gap, fits, taken })` places things apart. For points use `from: (r) => randomPoint(r, [left, top, right, bottom])`. For cells use `from: g.cells, apart: g.distance`. It may return fewer, so check the length in `playable`.
- Shape outlines with `splitEdge(a, b, count)`, `mirrorHalf(half, x)`, and `roundCorners(path, cut)`. `randomLoop(random, bounds, count, wobble)` gives corners for an island or an arena. `distanceToPath(p, path)` keeps things clear of an edge, and `loopGap(path, 300)` measures how close a loop comes to itself.
- For a new race track each match, call `generateTrack(random, { bounds, gap, radius, winding })` in `setup` and keep the corners in state. `gap` is the least distance between the middles of two stretches, a little more than the track's width. `radius` sets the tightest bend, `winding` from 0 to 1 how many bends there are, and `cross: 0.2` makes some tracks figure eights. Add `playable` to reject tracks that are too short or too slow for your cars. Build the track once per layout with `raceTrack(corners)` and draw a bridge where `track.crossings()` says.
- For a golf hole, road, or river, draw its middle line and widen it with `corridor(path, width)`, where `width` may vary per point. `alongPath(path, 0.5, aside)` finds a spot partway along for a hazard, and `pathLength(path)` measures it. `roundCorners(randomLoop(...), cut)` makes a pond or bunker.
- Check that a layout can be played. On a grid use `flood`. On open ground, `const got = reachFrom({ outline, blocks, walls, posts, radius }, start)` tells whether every goal is reachable with `got.has(p)` and how much ground is joined with `got.share`. List water under `blocks` and sand under `slow`. `got.distance(p)` measures the way around obstacles and `got.route(p)` returns it as a few straight stretches, which helps set par or difficulty. Start from the goal to guide a bot.

### Mazes

- Call `const maze = generateMaze(random, { rows: 10, cols: 8 })` in `setup` and keep the result in state. Every cell can be reached, `start` is the bottom left corner, and `exit` is the cell farthest away. Set `start` and `exit` to choose them. Keep to about 12 columns so cells stay easy to tap on a phone, and make the board taller than wide.
- Shape it with `winding` (0 for many short branches, 1 for long passages), `grain` (toward 1 for passages running across, -1 for up and down), `loops` (0.3 to 1 for several ways through, good for chases), `rooms` and `roomSize` for a dungeon, and `keep` for a shape other than a rectangle. `least` asks for a long way out, and `playable` and `score` choose among a few tries as `generate` does.
- Read it with `const m = readMaze(maze)` wherever you need it. Check moves with `m.canStep(from, to)`. `m.path(from, to)` gives the shortest way, both ends included, so one tap can carry a piece across the maze and a bot can find its way. `m.follow(from, dir)` runs along a passage to the next junction, and `m.ahead(from, dir)` slides straight to a wall. `m.routes(goal).toward(i)` leads chasers to a goal. `m.scatter(random, 3, { from: m.deadEnds(), gap: 5, taken: [maze.start] })` places keys or treasure apart.
- `walls` holds one value per edge of `m.grid`, an `edgeGrid`. Open a door with `maze.walls[m.grid.between(a, b)] = 0` and read the maze again.
- Draw it with `<Grid walls={maze} cell={...} cursor={at} onCursor={(i) => move('go', i)} onCell={(i) => move('go', i)} />`. It needs no `columns` or `look`. Arrow keys step through openings, and pieces glide along the passages. `trail` shows the way walked. `walls={{ ...maze, marked: [edge] }}` draws doors or breakable walls dashed. Set `--z-walls` in CSS to color the walls. With `keep`, hide the cells that have no neighbors.
- Finding the way out of a plain maze is thin on its own. Add one twist, such as keys, a limited number of walls to break, or a guard to avoid. For a puzzle ranked by fewest steps, use `stepPuzzle` with `fewest`, and return `m.path(start, exit).slice(1)` from `solve`.

### Strategy games with abilities

- `loadout(ids)` is a fixed hand: `spendCard`, `unspent`, and `recoverCards(hand, n)`. `offerSome(pool, 2, random, taken)` and `readChoice` make a draft. `claimOne`, `nextClaim`, and `unclaimed` give each seat its own character. `roundAt(turns, seats)` says whose turn it is.
- In the view, `const aim = useTarget(powers, ctx, { use, live, keys })`. Render `<Hand cards faces={abilityFaces(powers, { art, currency, resting, idle })} layout="row" {...aim.hand} />` and give `Grid` `onAim={aim.onAim}` and `onCell={aim.target}`. Call `abilityFaces` inside the view. Keep each cell's `piece` on the real state so a preview doesn't animate.
- Put the map in `<Beside side={hand}>` inside a `Board` about 1040 wide, and a `Meter` directly in `Stats` for the main goal. Give `Controls` `toolbar={false}` so a solo game keeps its usual buttons.
- Teach as people play: `const coach = useCoach(LESSONS, now)` with lessons `{ id, when, done, text }`, then `<Status coach={coach}>{hint}</Status>`. Keep each tip under 70 characters and let a toggle setting turn tips off.
- Keep to about three characters and twenty cards. Take turns one seat at a time. Let bots join small steps, such as ending the turn, to another action in one move.

### Territory maps

- For a game of holding and taking land on an invented map, call `territoryMap(random, { count: 20 })` in `setup` and keep the result in state. `shape` is `'mainland'`, `'isthmus'`, `'islands'`, `'ring'`, or a list to choose among. `regions`, `mountains`, `rivers`, `crossings`, `harbors`, and `names` for regions tune the rest. About 16 to 28 territories fit a phone.
- Each territory has a `name`, `region`, `terrain` (`'plain'` or `'mountain'`), and whether it is on the `coast`, a narrow `pass`, or a `harbor`. Give each feature one plain effect, such as costing one more to take or paying one more each turn.
- `const g = territoryGraph(state.map)` works with `flood` and `routes`. `g.neighbors(i)` lists joined territories, `g.border(a, b)` is `'open'`, `'river'`, `'sea'`, or null, and `g.holder(region, (i) => owner[i])` says who holds a whole region, or null. Keep owners and troops in flat arrays beside the map.
- `dealTerritories(map, seats, random, { each: 3 })` gives each seat a joined area far from the others. It returns the seat of each territory or -1. Leave out `each` to deal equal shares of the whole map, or add `together: false` to mix them. `gap: 3` keeps areas at least three steps apart, or `gap: [2, 3]` aims for a range. `fits: (i) => !map.territories[i].pass` limits which territories are dealt, and `starts: [4, 11]` chooses where each seat's area begins. `dealTerritoryGroups` takes the same and returns `{ owner, starts }`.
- For a fair duel, add `symmetry: 'half-turn'` to `territoryMap`. The map then has two matching halves, and `dealTerritories(map, 2, random, { each: 3 })` gives both players matching starts. `const s = g.symmetry!` works like `symmetry()` on a grid: `s.half` lists one half, `s.twin(i)` finds the match, `s.both([home])` places a site in both halves, and `s.copy(values)` repeats per-territory values. `s.front` lists the borders between the halves and `s.twinBorder(border)` finds a border's match. `front: 4` asks for at least four borders between the halves, adding sea crossings if needed, and `landFront: 4` asks for four by land. Regions, rivers, and harbors come in pairs, so odd counts round up, and `regions: 1` makes one region of the whole map. `passes: false` leaves out passes on any map.
- Draw it with `<Grid map={state.map} cell={(i) => ({ seat, content: <Token seat={seat} count={n} />, count: n })} onCell={...} />`. It paints coasts, regions, mountains, rivers, passes, harbors, and sea crossings, and turns to suit the screen. On a symmetric map `s.half` stays at the bottom, so give it to the first seat and pass `flip={table.bottom === 1}`. `mark: 'ring'` outlines a target, `note` shows a short cost, and `trail` and `paths` show the latest move. `<Board accent="stone" width={640}>` suits it.
- Keep turns to a few steps and end with a goal well short of the whole map, plus a round limit. Show the goal with `<Seats goal>` and keep one short prompt under the map. Leave terrain rules to `rules.md` or to that prompt when a player taps a territory. Let a bot join placing, moving, and ending its turn in one move.

### Map games

- `distanceKm(a, b)` measures between `{ lat, lon }` places, `isLatLon` checks one from a move, and `withCommas` writes 12,345.
- `<RegionMap chart label pins lines />` draws a flat map from a `MapChart` of SVG paths. Add `zoom={4}` for zooming and `onPick` with `cursor` to let players tap a place or move there with the arrow keys.

### Rivers and streams

- `const river = makeRiver(ctx.random, { length: 6, width: 3, mouths: 2 })` in `setup` makes channels that fork and rejoin on their way down a valley without crossing. Keep `river` in state. `length` counts steps downstream, `width` the most points side by side, and `springs` and `mouths` the ends. `branching` and `rejoining` run from 0 to 1, `forks` aims for a number of forks, `toward` turns the flow, and `bounds` fits it to an area. To insist on a shape, wrap it in `generate`.
- Read it with `const net = riverNet(river)`. `net.springs`, `mouths`, `forks`, and `joins` list points, and `net.below(p)` lists the channels leaving one, from left to right facing downstream. `net.flow(gates)` follows one way down, where `gates[p]` picks among `net.below(p)`. `net.odds(from)` gives the share of water reaching each point and channel, `net.courses(from, to)` lists ways down, and `net.path(a, b, cost)` finds the cheapest. `net.spots({ aside, gap, taken })` finds clear places on the banks.
- For a journey where every route holds the same number of choices, as when a raft heads for one of two harbors, use `makeRiver(random, { even: true, length: 5, mouths: 2 })`. Compare `net.odds(net.beside(e)[1]).points[harbor]` across the channels at a fork to see how much each choice matters. Keep early forks close to even with `generate`.
- For a trip to one of two harbors where every choice counts, use `makeRiver(random, { length: 7, journey: { shortest: 4 } })`. Every fork has two ways that lead apart, and both mouths stay in reach from each. `river.bends[e]` holds points to draw along a channel. `net.reckon((m) => (m === home ? 1 : 0), (d) => 0.7 * Math.max(...d) + 0.3 * Math.min(...d))` works a value back up from the mouths.
- Draw a river with `<EdgeBoard grid={net}>`, or on `<Grid places ground>` with the channels as SVG paths and cells at the forks and spots. `alongPath([a, b], 0.5)` places a boat partway down a channel.
- For one stream winding across a `grid`, `makeStream(random, g, { from, to, through, length: [12, 18], wander })` returns its cells from spring to mouth, or null. Water never climbs `height`, which by default slopes down the board. For livelier ground pass `heightMap(random, g, { shape: 'slope', high: 3, cliff: 1, drains: true })`. `downhill(g, cell, ground)` lists the legal next cells, to check a path the player draws with `stepPuzzle`.
- Build a village around a stream with `streamStraights(g, stream)` for bridges, `streamSides(g, stream)` for mills that face the water, and `streamBanks(g, stream)`, where opposite signs mean opposite banks. `findStreams(g, { ...ground, allow, fits })` counts the streams that fit the clues, and `onlySolution` confirms there is one. Keep such grids near 7 by 7, or make them ahead of time. `streamRiver(g, stream)` turns a stream into a river for `riverNet`.

### Drawing games

- In the view, call `const pad = useSketchPad({ key: state.round })` and render `<SketchPad pad={pad} hint="Draw here" locked={!myTurn} />`. It brings a thin and a thick pen, undo, and clear, and works by touch, pen, mouse, and keyboard. The drawing lasts until `key` changes, so other players' moves don't wipe it, and in online matches it survives a reload.
- Send `pad.take()` in a move and check it there with `readDrawing(args)`. A `Drawing` is one short string of at most 4000 characters. Show a finished one with `<DrawingView drawing label />`, adding `crop` for thumbnails.
- Match state holds about 250,000 characters in all. When a match keeps many drawings, declare `const LIMITS = { size: 2500 }` and pass it to both `useSketchPad` and `readDrawing`. `strokes: 1` allows a single line. For a game with its own controls, `<SketchPad tools={false} />` drops the toolbar, and `onStroke` hears the stroke while it is drawn. Keep unrevealed drawings out of other seats' views.
- `drawingBudget(count)` works out limits that fit `count` drawings in one match. To pass drawings around the table, keep `newRelay(seats)` in state and add each seat's entry with `addToRelay`, which moves every page on once all are in. Its `entries` work with `awaitingVotes` and `entriesSeen`. Show a seat only `passedTo`, and use `pageAuthor` to say who made each entry. In `carryOn.play`, `fillRelay(relay, () => '')` ends the round without absent seats, and `passedTo(relay, seat, (e) => e === '')` looks past what they missed.
- Paper is square. `aspect` changes its shape, and `aspect: 'fill'` fills a sized parent when drawings stay on one device. Bots and tests make drawings with `encodeDrawing({ width: 320, height: 320, strokes: [{ points: [80, 80, 240, 240] }] })`.

### Community voting

- A board with `entry` and `votes` collects what each player made and lets others judge it. The host draws the ballot, results, and sharing, so the game only makes the entry. Use one seat, `daily`, `period: 'day'` or `'week'`, and `when: (_, f) => f.daily`. With `'week'` the host gives each player one match for the week, started on its Monday, and words the page to match.
- Choose `votes.style`: `pick` for a favorite of two or three (`batch`), `rate` with three `labels`, `split` for two `choices` where the most even split wins, or `play` to judge inside the match. Add `ask` for the question over the ballot and `showcase: 10` to show the best past entries after a player's turn.
- `entry` returns text, lines, or an `Entry` with `title`, `text`, `lines`, `caption`, `drawing`, `scene`, `choices`, `reveal`, or `preview`. Give a playable entry a `preview` when showing all of it would spoil it, since shared links and their pictures show that. `prompt` returns what everyone answered. Give six to ten `examples`, enough for three votes, which players judge unmarked.
- Check text with `readText`, setting `longest`, `words`, `fewest`, and `lines`. Take it with `<EntryField />` or `<EntryForm parts={[{ label: 'First' }, { label: 'Second' }]} onSend={(t) => move('submit', t)} />` in place of your own editor. `rows={2}` wraps, `meter` counts words, `advice={(t, at) => ({ text, tone })}` guides while typing, `ideas` offers prompts, `review` shows the entry before sending, `skip` asks before leaving, and `enter="done"` keeps Enter from sending. `columns={2}` sets two boxes side by side, a part's `extra` adds your own tools, and `below` sits above the buttons. For poems give each part an `ending` and `badge`, add `marks`, and build lines with `endLine(text, ending).text`.
- Build pictures as a `Scene` of shapes in the named paints and show the same scene with `<SceneView scene />`. `placeShapes` puts parts together. `arena().drop(from)` lets a body fall, and `sceneTrack(drop.track)` turns its path into a shape's `move`. `trace: [0, 2]` on a path or drawing in a scene with `time` draws the line as a pen would.
- For riddles, bluffs, and puzzles, add `deal: { count: 3, secret, judge }` with style `play`. `setup` reads `ctx.dealt` and keeps it in state. Hide secrets in `view`. `judge` returns one number per dealt entry. `examples` are `{ entry, secret }`. When `ctx.challenge` is true, someone opened a shared entry: end after the one dealt entry and read what it needs from its secret. A weekly board with `deal` keeps a match each day and one entry a week: when `ctx.entered` is true, end after the dealt entries. `ctx.personal` gives each player their own chance.
- Test with `play(game, { dealt: [{ entry, secret }], player: 'b' })`, and with `challenge: true` or `entered: true`.
- The editor's Creative game template is a working start. Finishing a match in its preview shows the ballot, filled with your `examples`, or lets you play your own dealt entry.

### Sideways play and tilt

- Every game plays on a phone held upright. To also play with the phone held sideways, add `orientation: 'any'` to `defineGame`. There is no sideways-only choice. With `partyGame`, write `defineGame({ ...party.rules, orientation: 'any' })`, and `<PartyView>` adapts by itself. Leave it out unless the game gains from a wide screen.
- While the phone is sideways, the page moves its bar to the side and gives the game the whole height, about 300 to 400px. `useRoom().landscape` is then true, and CSS can target `[data-landscape] .mine`. Media queries on `orientation` inside a game measure the game itself, so don't use them.
- Keep the upright layout as the default. Sideways, widen the `Board` to about 800 and put scores and buttons beside the play area. Keep the same tree in both, so turning the phone loses nothing.
- For a play area that must fit the screen exactly, such as one large card, use `<Board fill={false}>` and size it from `useRoom().height`.
- `useTilt((tilt) => ...)` hears a phone tipped `down` or `up` from upright, held either way. Show a button that calls `ask()` while `status` is `ask`, and always offer buttons that do the same.
- The editor's preview has a Phone choice for trying both ways.

### More sounds

- Every sound is a general tabletop sound named for what it is. Pick by weight and feel: `knockLight`, `knock`, and `knockHeavy`; `bounce`, `pop`, and `boing`; `slide`, `skid`, and `whoosh`. Sports games use the same playful sounds, such as `smack` for a hit, `tok` for a pass, and `score` with `cheer` for a goal.
- Vary repeats with `force` and `pitch`: `{ sound: 'note', pitch: 7 }`. Return a list from `useSound` and set `delay` in milliseconds to play several in a row.
- `useSoundLoop('rolling', moving ? 0.5 : 0)` keeps one loop going while something moves.

### Link previews

- Zolvery adds scores to link previews by itself. Write `summary.ts` only when asked. It adds scores and a simple board to the picture shown when someone shares a table. Export `defineSummary((view, ctx) => ({ scores: view.scores, unit: 'points', note: 'Round ' + view.round }))` as its default. `view` is what `view(state, null)` returns, and `ctx` holds `seats`, `settings`, `turn`, `result`, and `seq`. Zolvery adds names, whose turn it is, and who won.
- `board: { rows, cols, look, cells }` sketches a board of up to 20 cells each way, one cell per place from the top left. A cell is `null` or `{ piece: { seat, shape, label, crowned }, tint, last, won, off }`. Boards are neutral, so give a `tint` only where it means something, such as a seat's territory or `'accent'` for special squares. Leave the board out to show the scores large.
- Test it with `await m.summary(summary)`. The publish checks run it at the start, during, and at the end of a match.

### Mini mode

- Write `mini.ts` only when the maker asks for mini mode or a widget version. It suits turn-based games with a `bot`, and solo games. Export `defineMini({ view })` as its default.
- `view` gets what seat `ctx.me` sees and returns parts to draw and every legal move, and only legal ones. Put helpers both files need in `rules.ts`, or export them from `game.tsx` and import them with `import { free } from './game'`. Keep React out of `mini.ts`.
- Example, for the game below: `export default defineMini({ accent: 'leaf', view: (v, { myTurn }) => ({ prompt: myTurn ? 'Pick a tree' : '', a11y: v.apples + ' of 6 apples picked', score: v.apples + '/6', parts: [{ ...miniGrid(5, 5, (i) => ({ piece: { art: v.picked.includes(i) ? 'fruit' : 'tree', a11y: v.picked.includes(i) ? 'Apple' : 'Tree' } }), { look: 'framed' }), a11y: 'Orchard' }], moves: Array.from({ length: 25 }, (_, i) => i).filter((i) => !v.over && !v.picked.includes(i)).map((i) => ({ to: i, move: ['pick', i], a11y: 'Pick from tree ' + (i + 1) })) }) });`
- The room is 320 by 340 points. Use two or three parts, at most 8 tappable columns, and one tap per turn where you can. Give hands, tables, dice, and choices a `most`, and mark extras `optional`. Choose a smaller board in `settings` if needed.
- Any seat can be `me`. Use `flip` to bring that side to the bottom. With `ctx.watching`, return the public parts and no moves.
- `{ from, to, move }` picks up and places. Several moves on one target, each with a `label`, open a menu. `{ auto: ['roll'] }` plays a step without a choice. For `pick`, `enter`, and `range`, put `MINI_INPUT` in the move: `['guess', MINI_INPUT]`.
- For pictures use the same figures and animals as the full game in `art`. Put an animal's mood in front of its name, as in `'happy-fox'`.
- Describe everything for screen readers with `a11y`: the position in a sentence on the view, a name on each part, what each piece and shaded cell is, and what each move does, starting with a verb and unique to that move. Add effects in `about`. Cards, dice, rows, and columns describe themselves.
- `miniTrick` builds a trick-taking view. `miniSheet` and `miniSteps` add a puzzle's controls: pass their `puzzle` on.
- The checks play a few moves through it. Tell the maker to try it under View in the preview, and that for now only they can play it there.
