import { type ReactNode, useRef } from 'react';
import type { Outcome } from '../api';
import { cellOutline } from '../play/celloutline';
import { type Dir, ORTHO } from '../play/grid';
import type { PushBoard, PushPos, PushPuzzle, PushRoom, PushWay } from '../play/push';
import type { Steps } from '../play/sheet';
import { cx } from './base';
import { type Cell, Grid, Token, type Trail } from './grid';
import { type StepsPlay, useSteps } from './sheet';
import { playSound, type SoundCue, useSound } from './sound';
import { SteerPad } from './steer';

type Pushed = PushPuzzle & Steps<PushWay>;

export interface PushPlay<E = any> extends StepsPlay<Pushed> {
  board: PushBoard<E>;
  room: PushRoom<E>;
  /** Where everything is now. */
  pos: PushPos;
  /** Where everything was before the latest step forward, or null after going back. */
  before: PushPos | null;
  /** The way the walker faces. */
  facing: PushWay;
  /** True once solved. */
  over: boolean;
  /** Pushes taken so far. */
  pushed: number;
  /** Cells the walker and blocks crossed in the latest steps forward. */
  paths?: number[][];
  /** Takes one step. */
  go(way: PushWay): void;
  /** Walks to a cell, or pushes or steps toward it. */
  press(cell: number): void;
}

export interface PushOptions<E = any> {
  /** Why a step was refused, shown to the player. */
  blocked?(room: PushRoom<E>, pos: PushPos, way: PushWay): string | null | undefined;
  /** The sound of a step forward. Defaults to a push when a block moves. */
  sound?(room: PushRoom<E>, before: PushPos, after: PushPos): SoundCue | null | undefined | false;
}

/**
 * Plays a game made with `pushBoard(...).game(...)`. Pass the view's `move`
 * and draw it with `<PushGrid play={play} />` and `<SheetControls sheet={play} reset />`.
 */
export function usePush<E>(
  board: PushBoard<E>,
  move: (name: any, ...args: any[]) => Promise<Outcome>,
  o: PushOptions<E> = {},
): PushPlay<E> {
  const play = useSteps<Pushed>(move);
  const s = play.state;
  const room = board.room(s);
  const all = board.replay(s, s.steps);
  const n = all.length - 1;
  const pos = all[n];
  const over = board.won(room, pos);

  const shown = useRef({ n, from: -1 });
  if (shown.current.n !== n)
    shown.current = { n, from: n > shown.current.n ? shown.current.n : -1 };
  const from = shown.current.from;
  let paths: number[][] | undefined;
  if (from >= 0 && from < n) {
    const was = all[from];
    paths = [all.slice(from).map((p) => p.at)];
    pos.blocks.forEach((c, i) => {
      const a = was.blocks[i];
      if (c >= 0 && a >= 0 && a !== undefined && a !== c)
        paths!.unshift(
          all
            .slice(from)
            .map((p) => p.blocks[i])
            .filter((x, k, l) => x >= 0 && x !== l[k - 1]),
        );
    });
  }
  let pushed = 0;
  for (let i = 1; i <= n; i++) if (board.shifted(room, all[i - 1], all[i])) pushed++;

  useSound(n, (was, is) => {
    if (is <= was || is > n) return null;
    const a = all[is - 1];
    const b = all[is];
    if (o.sound) return o.sound(room, a, b);
    return board.shifted(room, a, b) && { sound: 'push', force: 0.6 };
  });

  const latest = () => board.now(s, play.now());
  const go = (way: PushWay) => {
    const steps = play.now();
    const at = board.now(s, steps);
    if (board.won(room, at)) return;
    if (steps.length >= board.most) return play.say('Too many steps. Undo or start over.');
    if (board.step(room, at, way)) return play.add(way);
    playSound('knockLight', { force: 0.4 });
    play.say(o.blocked?.(room, at, way) ?? null);
  };
  const press = (c: number) => {
    const at = latest();
    if (board.won(room, at) || c === at.at) return;
    const d = room.toward(at.at, c);
    if (d >= 0) return go(d);
    const way = board.walkTo(room, at, c);
    if (way) {
      if (play.now().length + way.length > board.most)
        return play.say('Too many steps. Undo or start over.');
      return play.add(...way);
    }
    // Otherwise take one step that way.
    const dr = room.grid.row(c) - room.grid.row(at.at);
    const dc = room.grid.col(c) - room.grid.col(at.at);
    const v = dr < 0 ? 0 : 2;
    const h = dc < 0 ? 3 : 1;
    const ways = (Math.abs(dr) > Math.abs(dc) ? [v, h] : [h, v]).filter((w) =>
      w % 2 ? dc !== 0 : dr !== 0,
    );
    go(ways.find((w) => board.step(room, at, w)) ?? ways[0]);
  };
  return {
    ...play,
    board,
    room,
    pos,
    before: from >= 0 && n > 0 ? all[n - 1] : null,
    facing: n > 0 ? s.steps[n - 1] : 2,
    over,
    pushed,
    paths,
    go,
    press,
  };
}

/** What stands on one cell of a `PushGrid`. */
export interface PushSpot {
  cell: number;
  /** The floor character. */
  floor: string;
  /** Index of the block here, or -1. */
  block: number;
  /** The block's letter, or ''. */
  kind: string;
  walker: boolean;
}

const wayOf = (d: Dir) => ORTHO.findIndex((o) => o[0] === d[0] && o[1] === d[1]);

/**
 * Draws a pushing puzzle with joined walls and arrow buttons beneath it.
 * Players swipe, tap, or use the arrow keys. Put it straight inside `Board`.
 */
export function PushGrid<E>({
  play,
  walker,
  block,
  floor,
  cell,
  ground,
  walls = true,
  trail,
  label = 'Board',
  maxCell = 72,
  pad = true,
}: {
  play: PushPlay<E>;
  /** Draws the walker. */
  walker?: (facing: PushWay) => ReactNode;
  /** Draws a block. */
  block?: (spot: PushSpot) => ReactNode;
  /** Draws what lies on a cell beneath any piece. */
  floor?: (spot: PushSpot) => ReactNode;
  /** Labels and marks a cell. Give every cell that matters a `label`. */
  cell?: (spot: PushSpot) => Omit<Cell, 'content' | 'piece'>;
  /** SVG beneath the cells, one unit per cell. */
  ground?: ReactNode;
  /** Draws `#` cells as joined walls. Turn it off to draw them yourself. */
  walls?: boolean;
  trail?: readonly (readonly number[] | Trail)[];
  label?: string;
  maxCell?: number;
  /** Shows arrow buttons beneath the board. */
  pad?: boolean;
}) {
  const { room, pos, live, over } = play;
  const steer = (d: Dir) => play.go(wayOf(d));
  const edge = walls
    ? cellOutline(room.rows, room.cols, (c) => room.floor[c] === '#', {
        round: 0.24,
        inner: 0.12,
        inset: 0.06,
      })
    : '';
  const describe = (c: number): Cell => {
    const i = pos.blocks.indexOf(c);
    const spot: PushSpot = {
      cell: c,
      floor: room.floor[c],
      block: i,
      kind: i >= 0 ? pos.kinds[i] : '',
      walker: pos.at === c,
    };
    const goal = spot.floor === 'o';
    const under = floor ? floor(spot) : goal && <span className="z-push-goal" aria-hidden="true" />;
    const piece = spot.walker ? (
      walker ? (
        walker(play.facing)
      ) : (
        <Token color="dark" />
      )
    ) : i >= 0 ? (
      block ? (
        block(spot)
      ) : (
        <Token shape="square" color={goal ? 'var(--z-good)' : 'var(--z-accent)'} />
      )
    ) : null;
    const name = [
      spot.walker ? 'You' : i >= 0 ? 'Block' : '',
      spot.floor === '#' ? 'Wall' : goal ? 'Target' : '',
    ]
      .filter(Boolean)
      .join(' on ');
    const own = cell?.(spot);
    return {
      label: name ? `${name}, ${room.grid.name(c)}` : room.grid.name(c),
      won: over && i >= 0,
      ...own,
      className: cx(spot.floor === '#' ? 'z-push-cell z-push-wall' : 'z-push-cell', own?.className),
      piece: spot.walker ? 'walker' : i >= 0 ? `b${i}` : false,
      content: (
        <>
          {under ? <span className="z-push-floor">{under}</span> : null}
          {piece ? (
            <span className="z-push-piece" data-piece={spot.walker ? 'walker' : `b${i}`}>
              {piece}
            </span>
          ) : null}
        </>
      ),
    };
  };
  return (
    <>
      <Grid
        columns={room.cols}
        rows={room.rows}
        label={label}
        maxCell={maxCell}
        className="z-push"
        ground={
          <>
            {ground}
            {edge && <path d={edge} className="z-push-walls" />}
          </>
        }
        trail={trail}
        motion="step"
        paths={play.paths}
        cell={describe}
        {...(live && !over ? { cursor: pos.at, onSteer: steer, onCell: play.press } : {})}
      />
      {pad && live && <SteerPad onSteer={steer} />}
    </>
  );
}
