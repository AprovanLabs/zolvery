import type { Move } from '../api';
import {
  type PushBoard,
  type PushPos,
  type PushPuzzle,
  type PushRoom,
  type PushSpot,
  type PushWay,
  pushSpot,
} from '../play/push';
import type { Steps } from '../play/sheet';
import { miniGrid, miniSteps } from './helpers';
import type { MiniCell, MiniContext, MiniMove, MiniPiece, MiniView } from './types';

const WAYS = ['up', 'right', 'down', 'left'] as const;

export interface MiniPushOptions<E> {
  prompt?: string | ((room: PushRoom<E>, pos: PushPos) => string);
  /** Sums up the position for screen readers. */
  a11y?: (room: PushRoom<E>, pos: PushPos) => string;
  /** Shown in the bar, such as "2/3". */
  score?: (room: PushRoom<E>, pos: PushPos) => number | string;
  /** Name of the board. */
  label?: string;
  walker?: MiniPiece | ((facing: PushWay) => MiniPiece);
  block?: (spot: PushSpot, pos: PushPos, room: PushRoom<E>) => MiniPiece;
  /** What a block is called, such as "crate". */
  name?: (spot: PushSpot) => string;
  /** The floor of a cell. Its `a11y` names it, and a piece over it keeps its tint. */
  floor?: (spot: PushSpot, pos: PushPos, room: PushRoom<E>) => MiniCell | null | undefined;
  /** Facts about what a push causes. */
  about?: (room: PushRoom<E>, before: PushPos, after: PushPos) => (string | false)[];
}

/**
 * The mini view of a game made with `pushBoard(...).game(...)`:
 * `defineMini({ view: miniPush(board, { prompt, block, floor }) })`.
 * One tap steps, pushes, or walks to any open cell.
 */
export function miniPush<E>(board: PushBoard<E>, o: MiniPushOptions<E> = {}) {
  return (s: PushPuzzle & Steps<PushWay>, ctx: MiniContext): MiniView => {
    const room = board.room(s);
    const all = board.replay(s, s.steps);
    const n = all.length - 1;
    const pos = all[n];
    const won = board.won(room, pos);
    const live = ctx.myTurn && !ctx.result && !ctx.watching && !won;
    const where = (c: number) => `row ${room.grid.row(c) + 1}, column ${room.grid.col(c) + 1}`;
    const name = (spot: PushSpot) => o.name?.(spot) ?? 'block';
    const edit = (more: PushWay[]): Move => ['step', [[n, more]]];
    const facing = n ? s.steps[n - 1] : 2;

    const cell = (c: number): MiniCell | null => {
      const spot = pushSpot(room, pos, c);
      const goal = spot.floor === 'o';
      const under: MiniCell | null | undefined =
        o.floor?.(spot, pos, room) ??
        (spot.floor === '#'
          ? { tint: 'gray', a11y: 'wall' }
          : goal && !o.floor
            ? { tint: 'good', piece: { mark: 'ring' }, a11y: 'target' }
            : null);
      if (!spot.walker && spot.block < 0) return under ?? null;
      const piece: MiniPiece = spot.walker
        ? ((typeof o.walker === 'function' ? o.walker(facing) : o.walker) ?? {
            seat: 0,
            shape: 'disc',
          })
        : (o.block?.(spot, pos, room) ?? { shape: 'square', tone: goal ? 'green' : 'orange' });
      const said = under?.piece?.a11y ?? under?.a11y;
      const below = typeof said === 'string' ? said : said?.label;
      const who = spot.walker ? 'you' : name(spot);
      return {
        ...(under?.tint !== undefined && { tint: under.tint }),
        ...(under?.art !== undefined && { art: under.art }),
        ...(won && spot.block >= 0 && { won: true }),
        piece: {
          ...piece,
          a11y: piece.a11y ?? (below ? `${who} on ${below}` : who),
        },
      };
    };

    const moves: MiniMove[] = [];
    const left = board.most - n;
    if (live && left > 0) {
      for (let d = 0; d < 4; d++) {
        const q = board.step(room, pos, d);
        if (!q) continue;
        const to = room.next(pos.at, d);
        const spot = pushSpot(room, pos, to);
        const way = WAYS[d];
        const facts = o.about?.(room, pos, q) ?? [];
        moves.push({
          to,
          move: edit([d]),
          a11y: {
            label: spot.block >= 0 ? `Push ${name(spot)} ${way}` : `Walk ${way}`,
            icon: way,
            aliases: [way, `go ${way}`, `move ${way}`],
            about: [board.won(room, q) && 'solves the puzzle', ...facts]
              .filter(Boolean)
              .slice(0, 5),
          },
        });
      }
      for (const c of board.reach(room, pos).slice(1)) {
        if (moves.some((m) => 'to' in m && m.to === c)) continue;
        const way = board.walkTo(room, pos, c)!;
        if (way.length > Math.min(left, 40)) continue;
        moves.push({
          to: c,
          move: edit(way),
          unmarked: true,
          a11y: {
            label: `Walk to ${where(c)}`,
            icon: 'move',
            value: way.length,
            about: [`${way.length} steps`],
          },
        });
      }
    }
    const prompt = typeof o.prompt === 'function' ? o.prompt(room, pos) : o.prompt;
    return {
      prompt: won ? 'Solved' : (prompt ?? 'Push every block onto a target'),
      a11y: o.a11y?.(room, pos) ?? `You stand at ${where(pos.at)}.`,
      ...(o.score && { score: o.score(room, pos) }),
      parts: [
        {
          a11y: o.label ?? 'Board',
          ...miniGrid(room.rows, room.cols, cell, { look: 'framed', marks: true }),
        },
      ],
      moves,
      ...miniSteps(s, { reset: true }),
    };
  };
}
