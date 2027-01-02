// Filming helpers for the January 1 puzzles, which all take a puzzle as text.
import { readFileSync } from 'node:fs';
import { REPO, type Cap, type Take } from 'kit';
import { readSteps, writeSteps, type PushBoard, type PushPos, type PushRoom } from 'zolvery';

/** Every stored puzzle of a game, as `<puzzle>=<answer>`. */
export const bank = (slug: string) => readFileSync(`${REPO}/games/${slug}/puzzles.txt`, 'utf8').trim().split(/\n+/);

/** Open options for one chosen puzzle, with `before` already played. */
export function staged(content: string, before: any[] = [], o: Record<string, any> = {}) {
  return {
    daily: true, content, w: 460, h: 820, room: 720, dpr: 2.4, speed: 'normal',
    replay: before.length ? [{ seat: 0, move: ['step', [[0, before]]] }] : undefined,
    ...o, css: `.z-board{justify-content:flex-start!important}${o.css ?? ''}`,
  };
}

/** Holds the solved board until the take is `total` seconds long. */
export async function finish(c: Cap, total = 3.2) {
  if (!(await c.recUntil(c.over, 1.5))) throw new Error('the puzzle was not solved: ' + JSON.stringify((await c.state()).steps));
  c.mark('solved');
  await c.rec(Math.max(1, total - c.n / 30));
}

export const cell = (c: Cap, i: number) => c.loc(`[data-cell="${i}"]`);

/** Walks up behind a block with one tap, then taps the block to push it. */
export function push<E>(board: PushBoard<E>, content: string, crop: string[], before = ''): Take {
  let st: any;
  return {
    open: staged(content, readSteps(before)),
    crop, pad: 10,
    async setup(c) { st = await c.state(); await c.skip(500); },
    async play(c) {
      const room = board.room(st), all = board.replay(st, st.solution);
      await c.rec(0.25);
      for (let k = st.steps.length; k < st.solution.length; k++) {
        let j = k;
        while (j < st.solution.length && !board.shifted(room, all[j], all[j + 1])) j++;
        if (j > k) { await c.click(cell(c, all[j].at)); await c.rec(0.25 + 0.15 * (j - k)); }
        if (j === st.solution.length) break;
        c.mark('push');
        await c.click(cell(c, all[j + 1].at));
        if (j < st.solution.length - 1) await c.rec(0.45);
        k = j;
      }
      await finish(c);
    },
  };
}

/** The last push of each stored answer, seen from where the walk to it begins. */
export function* lastPushes<E>(board: PushBoard<E>, slug: string) {
  for (const line of bank(slug)) {
    const [text, way] = line.split('='), room = board.room(text), steps = readSteps(way);
    const all = board.replay({ board: text }, steps);
    let k = steps.length - 1;
    while (k > 0 && !board.shifted(room, all[k - 1], all[k])) k--;
    const from = all[k], pushes = board.pushes(room, from);
    const wins = pushes.filter((s) => board.won(room, s.to));
    if (wins.length !== 1) continue;
    yield { room, from, win: wins[0], others: pushes.filter((s) => s !== wins[0]), before: writeSteps(steps.slice(0, k)) };
  }
}

/** Draws positions side by side for a search. */
export function draw(room: PushRoom, at: PushPos[], mark: (p: PushPos, i: number) => string) {
  return Array.from({ length: room.rows }, (_, r) => at.map((p) => Array.from({ length: room.cols }, (_, x) => {
    const i = r * room.cols + x, b = p.blocks.indexOf(i);
    return b >= 0 ? p.kinds[b].toUpperCase() : i === p.at ? '@' : mark(p, i);
  }).join(' ')).join('    ')).join('\n');
}
