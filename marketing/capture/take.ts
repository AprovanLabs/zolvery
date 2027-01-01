// Plays one take of a single-game video (spec.ts), on its own or inside a whole app screen.
import { FPS, open, drag, type Cap } from './lib';
import type { Phone, Scene } from './phone';
import { sim } from './sim';
import type { Take, Step } from './spec';
import { watch } from './watch';

const target = (c: Cap, t: string | number, nth = 0) => (typeof t === 'number' ? c.loc('[data-cell]').nth(t) : c.loc(t).nth(nth));

async function run(c: Cap, steps: Step[]) {
  for (const s of steps as any[]) {
    if ('wait' in s) await c.rec(s.wait);
    else if ('mark' in s) c.mark(s.mark);
    else if ('click' in s) await c.click(target(c, s.click, s.nth));
    else if ('button' in s) await c.click(c.btn(new RegExp(s.button)).first());
    else if ('cell' in s) await c.click(target(c, s.cell));
    else if ('key' in s) await c.key(s.key);
    else if ('type' in s) for (const ch of s.type) { await c.key(ch === ' ' ? 'Space' : ch); await c.rec(s.pace ?? 0.1); }
    else if ('move' in s) {
      if (s.at !== undefined) { const p = await c.mid(target(c, s.at)); c.tap(p.x, p.y); }
      await c.move(s.move);
    } else if ('auto' in s) {
      for (let i = 0; i < s.auto && !(await c.over()); i++) {
        await c.recUntil(c.myTurn, 6);
        if (await c.over()) break;
        if (!(await c.auto())) break;
        await c.rec(s.gap ?? 0.9);
      }
    } else if ('drag' in s) await drag(c, await Promise.all(s.drag.map((t: any) => c.mid(target(c, t)))), s.sec ?? 0.8);
    else if ('until' in s) await c.recUntil(s.until === 'turn' ? c.myTurn : s.until === 'over' ? c.over : () => c.loc(s.until).count(), s.max ?? 8);
    else if ('cue' in s) c.cue(s.cue, s.force, 0, s.delay);
    else throw new Error('unknown step ' + JSON.stringify(s));
  }
}

/**
 * Opens a take's game and brings it to where filming starts. `act` gets the recorder and a
 * function that films the take under a name.
 */
export async function staged(slug: string, t: Take, act: (c: Cap, film: (name: string, extra?: any) => Promise<any>) => Promise<any>) {
  const o = { ...(t.open ?? {}) };
  Object.assign(o, (await t.prepare?.(sim(slug), o)) ?? {});
  const c = await open(slug, o);
  const w = watch(c);
  try {
    await c.freeze();
    await c.skip(300);
    await t.setup?.(c);
    if (t.crop) await c.around([t.crop].flat(), t.pad ?? 10);
    else if (!c.cropped) await c.autoFit(t.pad ?? 10);
    await act(c, async (name, extra) => {
      await c.start(name);
      await w.look();
      if (t.steps) await run(c, t.steps);
      await t.play?.(c);
      await w.look();
      return c.stop({ ...extra, seen: w.seen() });
    });
  } finally { w.stop(); await c.close(); }
}

const ENOUGH = Symbol('enough');

/** Plays a take off camera up to `to`: seconds in, or a mark with an offset such as 's1+0.5'. */
async function playTo(c: Cap, t: Take, to: number | string) {
  const rec = c.rec, [, mark, off] = typeof to === 'string' ? /^(.+?)([+-]\d*\.?\d+)?$/.exec(to)! : [];
  c.dry = true;
  c.rec = async (sec, each) => {
    const end = mark ? (mark in c.marks ? c.marks[mark] + Math.round(+(off ?? 0) * FPS) : Infinity) : Math.round((to as number) * FPS);
    const left = end - c.n, total = Math.max(1, Math.round(sec * FPS));
    if (left <= 0) throw ENOUGH;
    await rec(Math.min(left, total) / FPS, each && ((i) => each(i, total)));
    if (left < total) throw ENOUGH;
  };
  try {
    if (t.steps) await run(c, t.steps);
    await t.play?.(c);
  } catch (e) { if (e !== ENOUGH) throw e; }
  if (mark && !(mark in c.marks)) throw new Error(`${c.slug} has no mark "${mark}"`);
  c.rec = rec; c.dry = false;
  await c.settle();
}

/**
 * A scene for a whole app screen, played from a take of a single-game video. The still shows the
 * take `at` seconds into its play or at a mark such as 's1+0.5', or its opening by default.
 */
export function takeScene(slug: string, t: Take, { at = 0, film = true, still = true }: { at?: number | string; film?: boolean; still?: boolean } = {}): Scene {
  const run = (act: Parameters<typeof staged>[2]) => (p: Phone) => p.inside(() => staged(slug, t, act));
  const scene: Scene = {};
  if (film) scene.film = run((_, go) => go(''));
  if (still) scene.still = run(async (c) => {
    if (at) await playTo(c, t, at);
    await c.still('');
  });
  return scene;
}
