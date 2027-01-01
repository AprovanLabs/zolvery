import { type CSSProperties, useRef, useState } from 'react';
import {
  Board,
  type Cell,
  defineGame,
  Grid,
  ORTHO,
  puzzleBank,
  SheetControls,
  SheetHeader,
  type SoundCue,
  stepPuzzle,
  useSound,
  useSteps,
  type ViewProps,
} from 'zolvery';
import { Cottage, Field, Spring } from './art';
import {
  cantDig,
  cantFill,
  finished,
  flow,
  g,
  type Hill,
  heightsAfter,
  help,
  problem,
  type Scoop,
  SIZE,
  solver,
  troubles,
  wetness,
} from './hill';
import bank from './puzzles.txt';
import './style.css';

// `pnpm puzzles scoop-and-spill` generates these and stores an answer with each.
const puzzles = puzzleBank(bank);
const { read, solve } = solver(bank);

export const game = defineGame(
  stepPuzzle<Hill, Scoop>({
    name: 'Scoop and Spill',
    description: 'Move scoops of earth to lead the stream to every field.',
    make: (level, random, day) => puzzles.pick(level, random, day),
    read,
    distinct: puzzles.count('medium'),
    solve,
    problem,
    done: finished,
    help,
  }),
);

const SIDES = ['M0 0H100', 'M100 0V100', 'M0 100H100', 'M0 0V100'];
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const signed = (n: number) => (n > 0 ? `+${n}` : `−${-n}`);

/** What still stands between the player and a solve. */
function left(h: Hill, wet: Uint8Array): string {
  const dry = h.fields.filter((i) => !wet[i]).length;
  const flooded = h.cottages.filter((i) => wet[i]).length;
  const parts: string[] = [];
  if (dry) parts.push(`${many(dry, 'field')} ${dry === 1 ? 'is' : 'are'} dry`);
  if (flooded) parts.push(`${many(flooded, 'cottage')} ${flooded === 1 ? 'is' : 'are'} flooded`);
  const text = parts.join(' and ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export default function View({ move, result }: ViewProps<typeof game>) {
  const play = useSteps<ViewProps<typeof game>['state']>(move);
  const { state: s, live } = play;
  const { steps } = s;
  const heights = heightsAfter(s, steps);
  const order = flow(heights, s.spring);
  const wet = wetness(heights, s.spring);
  const spare = s.scoops - steps.length;
  const key = `${s.heights.join('')}|${JSON.stringify(steps)}`;

  const [held, hold] = useState<{ at: number; key: string } | null>(null);
  const [aim, setAim] = useState<Scoop | null>(null);
  const picked = live && held?.key === key ? held.at : -1;
  const preview = live && aim && !problem(s, aim) ? aim : null;

  // Newly wet squares fill in the order the water reaches them.
  const seen = useRef({ key, wet, fresh: new Map<number, number>() });
  if (seen.current.key !== key) {
    const fresh = new Map<number, number>();
    if (seen.current.key.startsWith(s.heights.join(''))) {
      for (const i of order) if (!seen.current.wet[i]) fresh.set(i, fresh.size);
    }
    seen.current = { key, wet, fresh };
  }
  const { fresh } = seen.current;

  const tally = troubles(s, wet);
  useSound(`${steps.length}:${tally}:${order.length}`, (was, now) => {
    const [n0, t0, w0] = was.split(':').map(Number);
    const [n1, t1, w1] = now.split(':').map(Number);
    if (n1 < n0) return { sound: 'swish', force: 0.5 };
    const cues: SoundCue[] = [{ sound: 'place', material: 'soft' }];
    if (w1 !== w0 || t1 !== t0)
      cues.push({ sound: w1 > w0 ? 'splash' : 'drip', force: 0.5, delay: 90 });
    if (t1 < t0 && t1 > 0) cues.push({ sound: 'good', force: 0.6, delay: 260 });
    return cues;
  });

  const scoop = (step: Scoop) => {
    hold(null);
    const why = problem(s, step);
    if (why) play.say(why);
    else play.add(step);
  };
  const grab = (i: number): boolean => {
    const why = spare <= 0 ? 'No scoops left. Undo one to try again.' : cantDig(s, heights, i);
    if (why) {
      play.say(why);
      return false;
    }
    play.say(null);
    hold({ at: i, key });
    return true;
  };
  const press = (i: number) => {
    if (picked < 0) grab(i);
    else if (i === picked) {
      hold(null);
      play.say(null);
    } else {
      const why = cantFill(s, heights, i);
      if (why) play.say(why);
      else scoop([picked, i]);
    }
  };
  const drag = (from: number, to: number, done: boolean) => {
    if (!done) {
      if (picked !== from && !grab(from)) return;
      setAim(from === to ? null : [from, to]);
      return;
    }
    setAim(null);
    if (spare <= 0 || cantDig(s, heights, from)) {
      grab(from);
      return;
    }
    hold(null);
    if (from !== to) scoop([from, to]);
  };

  const cell = (i: number): Cell => {
    const h = heights[i];
    const isWet = !!wet[i];
    const kind =
      i === s.spring
        ? 'spring'
        : s.fields.includes(i)
          ? 'field'
          : s.cottages.includes(i)
            ? 'cottage'
            : 'ground';
    const shown = preview ? (i === preview[0] ? h - 1 : i === preview[1] ? h + 1 : h) : h;
    const moved = shown - s.heights[i];
    const state =
      kind === 'spring'
        ? ''
        : kind === 'field'
          ? isWet
            ? ', watered'
            : ', dry'
          : kind === 'cottage'
            ? isWet
              ? ', flooded'
              : ', dry'
            : isWet
              ? ', wet'
              : '';
    const change = moved ? `, ${moved > 0 ? 'raised' : 'lowered'} ${Math.abs(moved)}` : '';

    // Ledges where the ground drops away, and arrows where water falls.
    const edges: string[] = [];
    const shore: string[] = [];
    const falls: number[] = [];
    let ledge = 0;
    ORTHO.forEach(([dr, dc], d) => {
      const j = g.step(i, [dr, dc]);
      if (j < 0) return;
      const drop = h - heights[j];
      if (isWet && !wet[j] && drop <= 0) shore.push(SIDES[d]);
      if (drop > 0) {
        edges.push(SIDES[d]);
        if (dr === 1) ledge = Math.min(drop, 3);
        if (isWet && wet[j]) falls.push(d);
      }
    });
    const k = fresh.get(i);
    const target = preview?.[1] === i;

    return {
      label: `Row ${g.row(i) + 1}, column ${g.col(i) + 1}, ${kind}, height ${h}${state}${change}`,
      color: `var(--s-h${h})`,
      className: ['s-cell', isWet && 's-wet', i === picked && 's-held', target && 's-target']
        .filter(Boolean)
        .join(' '),
      piece: result && kind === 'field' ? 'field' : false,
      won: !!result && kind === 'field',
      content: (
        <span className="s-in" data-kind={kind}>
          {isWet && (
            <span
              className={k === undefined ? 's-water' : 's-water s-fresh'}
              style={
                {
                  '--s-water': `var(--s-w${h})`,
                  animationDelay: k === undefined ? undefined : `${Math.min(k, 10) * 45}ms`,
                } as CSSProperties
              }
            />
          )}
          <svg
            className="s-edges"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {ledge > 0 && (
              <rect
                className="s-ledge"
                x="0"
                y={100 - 4 - ledge * 4}
                width="100"
                height={4 + ledge * 4}
              />
            )}
            {shore.length > 0 && <path className="s-shore" d={shore.join('')} />}
            {edges.length > 0 && <path className="s-edge" d={edges.join('')} />}
            {falls.map((d) => (
              <path
                key={d}
                className="s-fall"
                d="M42 16l8-8 8 8"
                transform={`rotate(${d * 90} 50 50)`}
              />
            ))}
          </svg>
          {kind !== 'ground' && (
            <span key={`${isWet}`} className={k === undefined ? 's-thing' : 's-thing z-bump'}>
              {kind === 'spring' ? (
                <Spring />
              ) : kind === 'field' ? (
                <Field wet={isWet} />
              ) : (
                <Cottage wet={isWet} />
              )}
            </span>
          )}
          <b key={shown} className={moved ? 's-height z-bump' : 's-height'}>
            {shown}
          </b>
          {moved !== 0 && <i className="s-moved">{signed(moved)}</i>}
          {kind === 'field' && isWet && (
            <i className="s-badge" data-tone="good">
              <svg viewBox="0 0 12 12" aria-hidden="true">
                <path d="M3 6.2l2 2 4-4.4" />
              </svg>
            </i>
          )}
          {kind === 'cottage' && isWet && (
            <i className="s-badge" data-tone="bad">
              <svg viewBox="0 0 12 12" aria-hidden="true">
                <path d="M6 3v3.4M6 9h.01" />
              </svg>
            </i>
          )}
        </span>
      ),
    };
  };

  let status: string;
  if (picked >= 0) status = 'Now choose where to put the earth.';
  else if (spare <= 0) status = `${left(s, wet)}. Undo a scoop and try again.`;
  else if (!steps.length) status = 'Drag earth to steer the water.';
  else status = `${left(s, wet)}.`;

  return (
    <Board width={480} accent="sky" material="soft" className="scoop">
      <SheetHeader sheet={play} label="Scoops left" value={spare} max={s.scoops} pips />
      <Grid
        columns={SIZE}
        label="Hillside"
        maxCell={80}
        cell={cell}
        {...(live ? { onCell: press, onDrag: drag } : {})}
      />
      <SheetControls sheet={play} status={status} />
    </Board>
  );
}
