// Shorthands for games built on the kit's own rules.
import type { Move, Seat } from '../api';
import {
  beats,
  cardName,
  followSuit,
  type Play,
  type PlayingCard,
  rankValue,
  type Suit,
  suitName,
  suitOf,
  type TrickRules,
} from '../play/cards';
import { BINARY, type Faces, type Race, sumDice } from '../play/dice';
import type { Sheet, Steps } from '../play/sheet';
import { judgeTrick } from '../play/tricks';
import type { Link, Places } from '../ui/points';
import { fitFacts, type MiniRaceMove, miniRaceFacts } from './racefacts';
import type {
  MiniA11y,
  MiniCell,
  MiniContext,
  MiniFace,
  MiniGrid,
  MiniIcon,
  MiniMark,
  MiniMove,
  MiniPart,
  MiniPuzzle,
  MiniPuzzleOptions,
  MiniStat,
  MiniTap,
  MiniTarget,
  MiniView,
} from './types';

/** Stands in a move's arguments for what the player picked, entered, or chose. */
export const MINI_INPUT = '$mini';

export const MINI_SUITS: Record<Suit, MiniMark> = {
  S: 'spade',
  H: 'heart',
  D: 'diamond',
  C: 'club',
};

/** A grid part whose cells come from `cell`. */
export function miniGrid(
  rows: number,
  cols: number,
  cell: (i: number, row: number, col: number) => MiniCell | null | undefined,
  more: Omit<MiniGrid, 'rows' | 'cols' | 'cells'> = {},
): { grid: MiniGrid } {
  const cells = Array.from(
    { length: rows * cols },
    (_, i) => cell(i, Math.floor(i / cols), i % cols) ?? null,
  );
  return { grid: { rows, cols, cells, ...more } };
}

/** Places on a lattice, for a track. `at` lists column and row of each place. */
export function miniPlaces(
  cols: number,
  rows: number,
  at: readonly (readonly [col: number, row: number])[],
): Places {
  return { width: cols, height: rows, at: at.map(([c, r]) => [c + 0.5, r + 0.5] as const) };
}

/** Links that join places in order. */
export const miniChain = (order: readonly number[], loop = false): Link[] =>
  order.flatMap((a, i): Link[] =>
    i + 1 < order.length ? [[a, order[i + 1]]] : loop ? [[a, order[0]]] : [],
  );

/** One button that makes a move. */
export function miniButton(
  label: string,
  move: Move,
  id = 'go',
  a11y?: string | MiniA11y,
): { part: MiniPart; moves: MiniMove[] } {
  return {
    part: { id, choices: { items: [{ id, label, main: true, ...(a11y ? { a11y } : {}) }] } },
    moves: [{ to: `${id}:${id}`, move }],
  };
}

/**
 * The dice, prompt, and moves of a race run by `raceTurns`. Each entry of
 * `moves` is where to tap and the move it makes. Throwing is
 * played for the player.
 */
export function miniRace(
  race: Race,
  ctx: Pick<MiniContext, 'me' | 'myTurn' | 'result' | 'voice'>,
  o: {
    faces?: Faces;
    most?: number;
    /**
     * `step` is how far along its path the moving piece is, so the leading
     * and rearmost can be told apart. `hits` marks a move that captures and
     * `enters` one that brings a waiting piece onto the board. `by` is the
     * count a move plays where dice are played one by one, and `both` the dice
     * it spends together. Voice control reads `ends`, where the piece starts
     * and stops on the board, in place of `to`.
     */
    moves: (MiniRaceMove & {
      to: MiniTarget;
      move: Move;
      from?: MiniTarget;
      ends?: [from: MiniTarget, to: MiniTarget];
      a11y?: string | MiniA11y;
      hits?: boolean;
    })[];
    /** What a piece is called and how a count reads. */
    names?: { one?: string; face?(by: number): string };
    total?: (dice: readonly number[]) => number;
    /** The move that throws. Defaults to `['roll']`. Null leaves throwing out. */
    roll?: Move | null;
    /** Said before the prompt, such as "Another throw." */
    lead?: string;
    /** The lead in fewer words, for a watch. */
    brief?: string;
  },
): MiniView & { parts: MiniPart[]; moves: MiniMove[] } {
  const count = o.total ?? sumDice;
  const n = count(race.dice);
  const live = race.dice.length > 0;
  const moves: MiniMove[] = [];
  let prompt = '';
  if (ctx.myTurn && !ctx.result) {
    if (live) {
      const steps = o.moves.flatMap((m) => (m.step === undefined ? [] : [m.step]));
      const [front, back] = [Math.max(...steps), Math.min(...steps)];
      const spoken = ctx.voice ? miniRaceFacts(o.moves, o.names) : [];
      for (const [i, { step, hits, enters, by, both, ends, ...m }] of o.moves.entries()) {
        const a = typeof m.a11y === 'string' ? { label: m.a11y } : (m.a11y ?? {});
        if (ctx.voice) {
          const told = fitFacts([
            ...spoken[i],
            ...(a.about ?? []),
            hits && !a.thing && 'captures a piece',
          ]);
          const path = ends && ends[0] !== ends[1] ? { ...m, from: ends[0], to: ends[1] } : m;
          moves.push({
            ...path,
            a11y: { icon: hits ? 'attack' : 'move', ...a, ...(told.length ? { about: told } : {}) },
          });
          continue;
        }
        const about = [
          ...(a.about ?? []),
          hits && !a.thing && 'captures a piece',
          step !== undefined &&
            front > back &&
            (step === front ? 'your leading piece' : step === back && 'your rearmost piece'),
        ].filter(Boolean);
        moves.push({
          ...m,
          a11y: { icon: hits ? 'attack' : 'move', ...a, ...(about.length ? { about } : {}) },
        });
      }
      prompt = `${o.lead ? `${o.lead} ` : ''}Move a piece ${n}`;
    } else if (o.roll !== null)
      moves.push({ auto: o.roll ?? ['roll'], label: 'Roll', a11y: { icon: 'roll' } });
  }
  const passed = race.passed.filter((t) => t.seat === ctx.me).pop();
  if (prompt && passed && !o.lead) prompt = `No move for ${count(passed.dice)}. Now move ${n}`;
  const lead = o.brief ?? o.lead;
  const brief = !prompt
    ? undefined
    : lead
      ? `${lead} Move ${n}`
      : passed
        ? `Stuck on ${count(passed.dice)}. Move ${n}`
        : undefined;
  return {
    prompt,
    ...(brief && brief.length <= 40 ? { brief } : {}),
    parts: [
      {
        dice: {
          race: { turn: race.turn, dice: race.dice, thrown: race.thrown, passed: [], throws: 0 },
          faces: o.faces,
          look: o.faces === BINARY ? 'lots' : undefined,
          most: o.most ?? (race.dice.length || race.thrown?.dice.length || 2),
          total: o.total ? count(live ? race.dice : (race.thrown?.dice ?? [])) : true,
        },
      },
    ],
    moves,
  };
}

/**
 * The trick, hand, prompt, and moves of a trick-taking game. While the trick
 * is empty, `last` shows the one just taken. With a `judge` in `rules`, any
 * card may be played unless `legal` says otherwise.
 */
export function miniTrick(
  ctx: Pick<MiniContext, 'me' | 'myTurn' | 'result'> & { seats?: number },
  o: {
    hand: readonly PlayingCard[];
    trick: readonly Play[];
    play: (card: PlayingCard) => Move;
    rules?: TrickRules;
    legal?: readonly PlayingCard[];
    most?: number;
    last?: { plays: readonly Play[]; winner: Seat | null } | null;
    center?: MiniStat;
    /** More facts about playing `card`, given whether it would win the trick so far. */
    about?: (card: PlayingCard, wins: boolean) => MiniA11y['about'];
  },
): MiniView & { parts: MiniPart[]; moves: MiniMove[] } {
  const rules = o.rules ?? {};
  const judged = !!rules.judge;
  const legal = o.legal ?? (judged ? o.hand : followSuit(o.hand, o.trick, rules));
  const past = !o.trick.length && o.last ? o.last : null;
  const trick = past ? past.plays : o.trick;
  const mine = ctx.myTurn && !ctx.result;
  const suit = rules.suit ?? suitOf;
  let prompt = '';
  if (mine && o.hand.length) {
    const led = o.trick[0] && suit(o.trick[0].card);
    prompt = !led
      ? past
        ? past.winner === null
          ? 'A tie. Lead a card'
          : `{${past.winner}} took it. Lead a card`
        : 'Lead a card'
      : judged
        ? 'Play a card'
        : legal.length && suit(legal[0]) === led
          ? `Follow ${suitName(led)}`
          : rules.trump
            ? `No ${suitName(led)}. Play any card`
            : `No ${suitName(led)}. Throw one away`;
  } else if (past)
    prompt = past.winner === null ? 'The trick was tied' : `{${past.winner}} took the trick`;
  const power = rules.power ?? rankValue;
  const led = o.trick[0] && suit(o.trick[0].card);
  const best = judgeTrick(o.trick, rules);
  const face = (card: PlayingCard): PlayingCard | MiniFace =>
    rules.power || rules.suit ? { card, a11y: { value: power(card) } } : card;
  const told = (card: PlayingCard): MiniA11y => {
    const tried = judged && led ? judgeTrick([...o.trick, { seat: ctx.me, card }], rules) : null;
    const wins = judged ? tried?.seat === ctx.me : !!best && beats(card, best.card, led, rules);
    const trump = !judged && !!rules.trump && suit(card) === rules.trump;
    return {
      label: `${led ? 'Play' : 'Lead'} the ${cardName(card).toLowerCase()}`,
      icon: 'card',
      about: [
        trump && 'trump',
        led &&
          (wins
            ? o.trick.length + 1 === ctx.seats
              ? 'wins the trick'
              : 'would win the trick so far'
            : judged && !tried
              ? 'would tie the trick'
              : 'would not win the trick'),
        led && !judged && suit(card) !== led && !trump && 'off suit',
        ...(o.about?.(card, wins) ?? []),
      ],
    };
  };
  return {
    prompt,
    a11y: best
      ? `{${best.seat}} {${best.seat}:are|is} winning the trick with the ${cardName(best.card).toLowerCase()}`
      : past
        ? past.winner === null
          ? 'The last trick was tied'
          : `{${past.winner}} took the last trick`
        : o.trick.length > 1
          ? 'The trick is tied so far'
          : undefined,
    parts: [
      {
        a11y: past ? 'Last trick' : 'Trick',
        table: {
          trick: trick.map((p) => ({ seat: p.seat, card: face(p.card) })),
          winner: past?.winner ?? undefined,
          center: o.center,
        },
      },
      { hand: { cards: o.hand.map(face), most: o.most } },
    ],
    moves: mine
      ? o.hand.flatMap((c, i) =>
          legal.includes(c) ? [{ to: `hand:${i}`, move: o.play(c), a11y: told(c) }] : [],
        )
      : [],
  };
}

/**
 * Tools and moves for a `sheetPuzzle`. Each tool fills a cell with its value,
 * and tapping a cell that holds it empties the cell. With one tool, or none,
 * taps step through the values up to `most`. Pass `puzzle` on in the view for
 * Undo, Clear, Check, and Hint.
 */
export function miniSheet(
  s: Sheet,
  o: MiniPuzzleOptions & {
    most: number;
    /** What a check counts, as `useSheet` names it. */
    unit?: { one: string; many: string; cells?: number };
    /** How many things the last check found wrong, when that isn't a count of cells. */
    wrong?: number;
    /** `does` says what the tool does to a cell, such as "Cross out". */
    tools?: { value: number; label: string; mark?: MiniMark; does?: string; icon?: MiniIcon }[];
    /** Cells in a row. With it, each move says what it does and where. */
    cols?: number;
    /** Whether a cell takes input. Fixed cells never do. */
    open?: (i: number) => boolean;
    /** The value a tap on `i` fills, given the tool's value. */
    next?: (i: number, value: number) => number;
  },
): { parts: MiniPart[]; moves: MiniMove[]; puzzle: MiniPuzzle } {
  const fixed = new Set(s.fixed ?? []);
  const puzzle: MiniPuzzle = {
    ...puzzleOptions(o),
    cells: s.cells,
    ...(s.fixed?.length && { fixed: s.fixed }),
    wrong: o.wrong ?? Math.ceil((s.wrong?.length ?? 0) / (o.unit?.cells ?? 1)),
    hints: s.hints ?? 0,
    ...(o.unit && { unit: { one: o.unit.one, many: o.unit.many } }),
  };
  const cells = s.cells.flatMap((_, i) => (fixed.has(i) || o.open?.(i) === false ? [] : [i]));
  const fill = (i: number, v: number): Move => ['fill', [[i, v]]];
  const tools = o.tools ?? [];
  if (tools.length < 2) {
    const moves = cells.map((i) => ({
      to: i,
      move: fill(i, o.next ? o.next(i, tools[0]?.value ?? 0) : (s.cells[i] + 1) % (o.most + 1)),
    }));
    return { parts: [], moves, puzzle };
  }
  return {
    parts: [
      {
        id: 'tools',
        a11y: 'Tools',
        choices: {
          tool: true,
          items: tools.map((t) => ({ id: `t${t.value}`, label: t.label, mark: t.mark })),
        },
      },
    ],
    moves: tools.flatMap((t) =>
      cells.map((i) => {
        const v = o.next ? o.next(i, t.value) : s.cells[i] === t.value ? 0 : t.value;
        const m: MiniTap = { to: i, tool: `t${t.value}`, move: fill(i, v) };
        if (o.cols) {
          const put = tools.find((x) => x.value === v);
          const does = !v ? 'Clear' : (put?.does ?? `Put ${put?.label.toLowerCase() ?? v} in`);
          m.a11y = {
            label: `${does} row ${Math.floor(i / o.cols) + 1}, column ${(i % o.cols) + 1}`,
            icon: v ? (put?.icon ?? 'place') : 'undo',
          };
        }
        return m;
      }),
    ),
    puzzle,
  };
}

function puzzleOptions({ reset, without, at, says }: MiniPuzzleOptions): MiniPuzzleOptions {
  return {
    ...(reset && { reset }),
    ...(without && { without }),
    ...(at && { at }),
    ...(says && { says }),
  };
}

/**
 * Undo, Clear, and Hint for a `stepPuzzle`. Spread the result into the view.
 * `from` keeps the steps before it, as in a puzzle of several rounds.
 */
export function miniSteps(
  s: Pick<Steps, 'steps' | 'hints'>,
  o: MiniPuzzleOptions & { from?: number } = {},
): { puzzle: MiniPuzzle } {
  return {
    puzzle: {
      ...puzzleOptions(o),
      steps: s.steps.length,
      ...(o.from && { from: o.from }),
      hints: s.hints ?? 0,
    },
  };
}
