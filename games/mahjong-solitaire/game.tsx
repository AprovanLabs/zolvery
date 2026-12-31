import { type CSSProperties, type KeyboardEvent, useLayoutEffect, useRef } from 'react';
import {
  Board,
  Button,
  CardTable,
  Controls,
  DIFFICULTY,
  defineGame,
  FASTEST_SOLVE,
  HintButton,
  MahjongFace,
  Meter,
  mahjongName,
  type Strength,
  TableBar,
  ToolButton,
  useDraft,
  useKeepFocus,
  useKeys,
  useSend,
  type ViewProps,
} from 'zolvery';
import {
  advise,
  covered,
  free,
  hint,
  KINDS,
  layoutOf,
  levelOfDay,
  match,
  outcome,
  type Pair,
  pairs,
  remaining,
  restart,
  see,
  shuffle,
  start,
  undo,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Mahjong Solitaire',
  description: 'Clear a stack of mahjong tiles by matching free pairs.',
  settings: { level: DIFFICULTY },
  daily: { optional: true, attempts: 1, distinct: 365 },
  setup: ({ settings, random, daily, day }) => {
    const level = settings.level as Strength;
    return daily ? start(levelOfDay(day), null, random) : start(level, level, random);
  },
  moves: {
    match: (s, pair: Pair) => match(s, pair),
    undo: (s) => undo(s),
    restart: (s) => restart(s),
    hint: (s) => hint(s),
    shuffle: (s, _, { random }) => shuffle(s, random),
    quit: (s) => {
      s.over = true;
    },
  },
  view: see,
  end: outcome,
  bot: (v) => {
    const p = advise(layoutOf(v), v.tiles);
    return p ? ['match', p] : ['quit'];
  },
  boards: { today: { ...FASTEST_SOLVE, title: 'Fastest clear' } },
});

const LEVELS = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

export default function View({
  state: v,
  move,
  myTurn,
  result,
  seq,
  daily,
}: ViewProps<typeof game>) {
  const send = useSend();
  const [held, setHeld] = useDraft<number | null>(null);
  const [error, setError] = useDraft<string | null>(null);
  const [asking, setAsking] = useDraft<'restart' | 'shuffle' | null>(null);
  const board = useRef<HTMLDivElement>(null);
  const live = myTurn && !result;
  useKeepFocus(live && seq);

  const l = layoutOf(v);
  const t = v.tiles;
  const total = t.length;
  const left = remaining(t);
  const open = pairs(l, t).length;
  const blocked = live && !open;

  const hold = (i: number | null) => {
    setError(null);
    setAsking(null);
    setHeld(i);
  };
  const tap = (i: number) => {
    if (!free(l, t, i)) {
      setAsking(null);
      return setError(
        covered(l, t, i) ? 'That tile is covered.' : 'That tile is blocked on both sides.',
      );
    }
    if (held === i) return hold(null);
    if (held !== null && t[held] === t[i]) {
      hold(null);
      return send(() => move('match', [held, i]));
    }
    hold(i);
  };
  const back = () => {
    if (live && v.taken.length) send(() => move('undo'));
  };
  useKeys((k, e) => {
    if (!live || e.repeat) return;
    if (k === 'u' || k === 'z' || k === 'Backspace') back();
    else if (k === 'Escape' && (held !== null || asking)) hold(null);
    else return;
    return true;
  });

  const arrows = (e: KeyboardEvent) => {
    const d = ARROWS[e.key];
    if (!d || !board.current) return;
    const here = e.target as HTMLElement;
    const mid = (el: Element) => {
      const r = el.getBoundingClientRect();
      return [r.left + r.width / 2, r.top + r.height / 2];
    };
    const [x, y] = mid(here);
    let best: HTMLElement | null = null;
    let low = Infinity;
    for (const b of board.current.querySelectorAll<HTMLElement>('[data-free] button')) {
      if (b === here) continue;
      const [bx, by] = mid(b);
      const along = (bx - x) * d[0] + (by - y) * d[1];
      if (along < 4) continue;
      const score = along + (Math.abs((bx - x) * d[1]) + Math.abs((by - y) * d[0])) * 2.5;
      if (score < low) [best, low] = [b, score];
    }
    e.preventDefault();
    best?.focus();
  };

  // Only free tiles take a turn in the tab order.
  useLayoutEffect(() => {
    for (const b of board.current?.querySelectorAll('button') ?? [])
      b.tabIndex = b.parentElement!.hasAttribute('data-free') ? 0 : -1;
  });

  const name = (i: number) => mahjongName(KINDS[t[i]]).toLowerCase();
  let status = '';
  let tone: 'good' | 'bad' | 'hold' | undefined;
  if (!left) {
    status = 'Every tile is cleared.';
    tone = 'good';
  } else if (!live) status = '';
  else if (asking === 'restart') {
    status = 'Put every tile back?';
    tone = 'hold';
  } else if (asking === 'shuffle') {
    status = "Shuffling takes this game off today's leaderboard.";
    tone = 'hold';
  } else if (blocked) {
    status = 'No pairs left. Undo or shuffle.';
    tone = 'bad';
  } else if (held !== null) status = `Find the match for the ${name(held)}.`;
  else if (v.hint) status = 'Try the marked pair.';
  else status = 'Match two free tiles that look the same.';

  const mix = () => send(() => move('shuffle'));

  return (
    <Board accent="stone" width={560} className="mahjong-solitaire">
      <TableBar className="ms-bar">
        <b>{v.level ? LEVELS[v.level] : 'Today'}</b>
        <span>
          {open} {open === 1 ? 'pair' : 'pairs'} open
        </span>
        <Meter label="Cleared" value={total - left} max={total} bar />
      </TableBar>
      <CardTable className="ms-table" label={`${l.name} layout`}>
        <div
          className="ms-fit"
          style={
            {
              '--ms-cols': l.width / 2,
              '--ms-rows': l.height / 2,
              '--ms-depth': l.depth - 1,
            } as CSSProperties
          }
        >
          {/* biome-ignore lint/a11y/noStaticElementInteractions: arrow keys move between the tiles inside */}
          <div ref={board} className="ms-board" onKeyDown={arrows}>
            {l.spots.map((s, i) => {
              if (t[i] < 0) return null;
              const ok = free(l, t, i);
              const hidden = l.above[i].some(
                (j) => t[j] >= 0 && l.spots[j].x === s.x && l.spots[j].y === s.y,
              );
              const hinted = live && !!v.hint?.includes(i);
              return (
                <div
                  key={i}
                  className="ms-spot"
                  data-free={ok || undefined}
                  data-held={held === i || hinted || undefined}
                  style={{ '--x': s.x, '--y': s.y, '--z': s.z } as CSSProperties}
                >
                  <MahjongFace
                    tile={KINDS[t[i]]}
                    small
                    selected={live && ok ? held === i : undefined}
                    mark={hinted ? 'hint' : undefined}
                    label={ok ? undefined : `${mahjongName(KINDS[t[i]])}, blocked`}
                    onClick={live && !hidden ? () => tap(i) : undefined}
                  />
                </div>
              );
            })}
          </div>
        </div>
      </CardTable>
      <Controls status={status} tone={tone} error={error} hints={v.hints}>
        {live && asking && (
          <>
            <ToolButton onClick={() => setAsking(null)}>Cancel</ToolButton>
            <Button
              primary
              onClick={() => (asking === 'shuffle' ? mix() : send(() => move('restart')))}
            >
              {asking === 'shuffle' ? 'Shuffle' : 'Start over'}
            </Button>
          </>
        )}
        {live && !asking && (
          <>
            <ToolButton tool="undo" disabled={!v.taken.length} onClick={back} />
            <ToolButton
              tool="reset"
              disabled={!v.taken.length}
              onClick={() => {
                hold(null);
                setAsking('restart');
              }}
            />
            {blocked ? (
              <>
                <ToolButton onClick={() => send(() => move('quit'))}>End game</ToolButton>
                <Button primary onClick={() => (daily && !v.hints ? setAsking('shuffle') : mix())}>
                  Shuffle
                </Button>
              </>
            ) : (
              <HintButton
                disabled={!!v.hint}
                onClick={() => {
                  hold(null);
                  send(() => move('hint'));
                }}
              >
                Hint
              </HintButton>
            )}
          </>
        )}
      </Controls>
    </Board>
  );
}
