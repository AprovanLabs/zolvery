import { defineMini, type MiniCell, type MiniMove, miniGrid } from 'zolvery';
import {
  BED,
  BED_WORTH,
  BEDS,
  COLS,
  choices,
  GRASS,
  g,
  LOST,
  POND,
  pave,
  ROWS,
  replay,
  STONE,
  type Stored,
  seeded,
  tally,
  waitOf,
} from './garden';

type Seen = Omit<Stored, 'best'> & { best: number[] | null; steps: number[]; done: boolean };
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const where = (i: number) => `row ${g.row(i) + 1}, column ${g.col(i) + 1}`;
// A tenth column beside the garden holds the controls.
const at = (i: number) => g.row(i) * (COLS + 1) + g.col(i);
const side = (r: number) => r * (COLS + 1) + COLS;

export default defineMini<Seen>({
  accent: 'leaf',
  lines: 0,
  art: {
    pond: [
      { d: 'M16 40Q27 28 39 40Q50 52 61 40Q73 28 84 40', stroke: 9 },
      { d: 'M16 64Q27 52 39 64Q50 76 61 64Q73 52 84 64', stroke: 9 },
    ],
    undoArt: [{ d: 'M40 22L18 42L40 62M20 42L60 42C88 42 88 80 60 80L36 80', stroke: 11 }],
    resetArt: [
      {
        d: 'M50 22C68 22 80 36 80 52C80 68 66 82 50 82C34 82 20 68 20 52M62 10L50 22L62 34',
        stroke: 11,
      },
    ],
  },
  things: {
    grass: { label: 'grass', about: ['worth 1 point'] },
    pond: { label: 'pond', about: ['stops brambles'], aliases: ['water'] },
    bed: { label: 'flower bed', about: [`worth ${BED_WORTH} points`], aliases: ['flowers'] },
    lost: { label: 'overgrown flower bed', about: ['taken by the brambles'] },
    brambles: { label: 'brambles', about: ['overgrown'], aliases: ['thorns', 'weeds'] },
    stone: { label: 'paving stone', aliases: ['paver', 'block'] },
    seed: { label: 'bramble seed', aliases: ['countdown'] },
    pave: { icon: 'build', aliases: ['block', 'lay a stone', 'place a stone'] },
    reset: { about: ['lifts every stone'], aliases: ['reset'], icon: 'undo' },
    finish: { about: ['ends the game with this score'], aliases: ['done'], icon: 'score' },
  },
  view(s, { result }) {
    const { steps, target } = s;
    const n = steps.length;
    const before = replay(s.cells, steps.slice(0, -1));
    const now = n ? pave(before, steps[n - 1]) : before;
    const { cells } = now;
    const over = !now.reach.length;
    const reach = new Set(now.reach);
    const next = new Set(now.next);
    const { beds } = tally(cells);
    const last = steps[n - 1] ?? -1;
    const live = !result && !s.done;

    const cell = (i: number): MiniCell => {
      const v = cells[i];
      const when = next.has(i)
        ? 'brambles take it next turn'
        : reach.has(i)
          ? `brambles reach it in ${plural(now.when[i], 'turn')}`
          : over
            ? 'saved'
            : 'safe';
      const base: MiniCell = next.has(i) ? { tint: 'bad' } : reach.has(i) ? {} : { tint: 'accent' };
      if (v === GRASS)
        return {
          ...base,
          art: next.has(i) ? 'shoot' : undefined,
          a11y: { thing: 'grass', about: [when] },
        };
      if (v === BED)
        return {
          ...base,
          piece: {
            art: { name: 'flower', tone: '#ff9ec4' },
            a11y: { thing: 'bed', about: [when] },
          },
        };
      if (v === POND) return { piece: { art: 'pond', seat: 0, a11y: { label: 'pond' } } };
      if (v === LOST)
        return {
          tint: 'gray',
          piece: { art: { name: 'flower', tone: 'quiet' }, a11y: { thing: 'lost' } },
        };
      if (v === STONE)
        return {
          art: i === last ? { name: 'stone-plain', tone: 'hold' } : 'stone-plain',
          text: String(steps.indexOf(i) + 1),
          a11y: { thing: 'stone', about: ['stops brambles', i === last && 'the latest'] },
        };
      if (seeded(v))
        return {
          art: waitOf(v) === 1 ? 'seed-soon' : 'seed',
          text: String(waitOf(v)),
          a11y: {
            label: 'bramble seed',
            thing: 'seed',
            value: waitOf(v),
            about: [
              `sprouts in ${plural(waitOf(v), 'turn')}`,
              now.when[i] < waitOf(v) && `brambles reach it in ${plural(now.when[i], 'turn')}`,
            ],
          },
        };
      return { tint: 'gray', art: i % 2 ? 'bramble-2' : 'bramble', a11y: { thing: 'brambles' } };
    };

    const moves: MiniMove[] = [];
    const controls: Record<number, MiniCell> = {};
    if (live) {
      for (const i of choices(now)) {
        const after = pave(now, i);
        const gain = after.safe - now.safe;
        const near = g.neighbors(i);
        moves.push({
          to: at(i),
          move: ['pave', [i]],
          a11y: {
            label: `Pave ${where(i)}`,
            thing: 'pave',
            value: gain,
            about: [
              gain > 0 ? `saves ${plural(gain, 'point')}` : 'saves nothing yet',
              !after.reach.length && `stops the brambles with ${plural(after.safe, 'point')}`,
              near.some((j) => cells[j] === BED) && 'beside a flower bed',
              near.some((j) => seeded(cells[j])) && 'beside a seed',
              near.some((j) => cells[j] === POND)
                ? 'beside a pond'
                : near.some((j) => cells[j] === STONE) && 'beside a stone',
            ],
          },
        });
      }
      controls[5] = {
        tint: 'quiet',
        piece: {
          art: 'undoArt',
          a11y: { label: 'undo', about: [n ? 'lifts the latest stone' : 'nothing to undo'] },
        },
      };
      controls[7] = {
        tint: 'quiet',
        piece: {
          art: 'resetArt',
          a11y: { label: 'restart', about: [n ? 'lifts every stone' : 'nothing to restart'] },
        },
      };
      controls[9] = {
        tint: over ? 'good' : 'quiet',
        piece: {
          mark: 'check',
          a11y: { label: 'finish', about: [over ? 'ready' : 'stop the brambles first'] },
        },
      };
      if (n) {
        moves.push({
          to: at(last),
          move: ['pave', [-1]],
          a11y: { label: 'Lift the latest stone', icon: 'undo' },
        });
        moves.push({ to: side(5), move: ['pave', [-1]], a11y: 'Undo the last stone' });
        moves.push({
          to: side(7),
          move: ['pave', [-2]],
          a11y: { label: 'Start over', thing: 'reset' },
        });
      }
      if (over)
        moves.push({
          to: side(9),
          move: ['finish'],
          a11y: {
            label: `Finish with ${plural(now.safe, 'point')}`,
            thing: 'finish',
            about: [
              now.safe >= target
                ? 'reaches the target'
                : `${plural(target - now.safe, 'point')} short of the target`,
            ],
          },
        });
    }

    const gained = now.safe - before.safe;
    const lost = now.grown.filter((i) => cells[i] === LOST).length;
    const top = s.best ? replay(s.cells, s.best).safe : 0;
    const news = !n
      ? ''
      : gained > 0
        ? `That stone saved ${plural(gained, 'point')}`
        : lost
          ? `The brambles took ${plural(lost, 'flower bed')}`
          : now.grown.some((i) => seeded(before.cells[i]))
            ? 'A bramble seed sprouted'
            : '';
    const prompt = !live
      ? ''
      : over
        ? now.safe >= target
          ? 'Target reached'
          : 'Stopped. Finish or undo'
        : !n
          ? 'Pave to guard flowers'
          : gained > 0
            ? `Saved ${plural(gained, 'point')}`
            : lost
              ? 'A flower bed is lost'
              : next.size
                ? 'Pave one more square'
                : 'Ready for the next seed';
    return {
      score: `${now.safe}/${target}`,
      prompt,
      a11y: {
        label: `${plural(now.safe, 'point')} saved, target ${target}. ${beds} of ${BEDS} flower beds left. ${!live ? `A strong defense scored ${top}` : over ? 'The brambles have stopped' : 'Lay one paving stone'}`,
        about: live
          ? [
              news,
              !over && 'brambles spread one square up, down, left, and right each turn',
              !over && 'seeds sprout when their count ends',
              !over && 'ponds and paving stop brambles',
              !over && `flower beds score ${BED_WORTH}, grass scores 1`,
            ]
          : [],
      },
      parts: [
        {
          a11y: 'Garden',
          ...(live
            ? miniGrid(
                ROWS,
                COLS + 1,
                (_, r, c) => (c < COLS ? cell(g.at(r, c)) : (controls[r] ?? { off: true })),
                { look: 'framed' },
              )
            : miniGrid(ROWS, COLS, cell, { look: 'framed' })),
        },
      ],
      moves,
    };
  },
});
