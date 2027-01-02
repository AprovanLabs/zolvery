// Films dice games built on the shared reroll and rounds kit, pressing their real buttons.
import type { Cap } from 'kit';
import { best, ev, film, press, type Ev, type Shot } from './cards';

export { ev, press, span, type Ev, type Shot } from './cards';

/** A button under the board by its words. */
export const button = (c: Cap, words: string | RegExp) => c.loc('.z-actions button').filter({ hasText: words });
/** One die of a reroll tray. */
export const die = (c: Cap, i: number) => c.loc('.z-reroll .z-die').nth(i);

/** How many moves the filmed match has made. */
export const moved = (c: Cap) => c.ev(() => (window as any).cap.moved);

/** Records until `t` is there and enabled, as after the news of a move has passed. */
export async function ready(c: Cap, t: any) {
  const l = (typeof t === 'string' ? c.loc(t) : t).first();
  await c.recUntil(async () => (await l.count()) > 0 && (await l.isEnabled()), 4);
  return l;
}

/** Presses the button that makes move `e` after `pause` seconds, and checks that the game made that move. */
export async function send(c: Cap, t: any, e: Ev, k: number, pause = 0) {
  const l = await ready(c, t);
  if (pause) await c.rec(pause);
  const was = await moved(c);
  c.mark('m' + k);
  await press(c, l, 0);
  await landed(c, was, e);
  return true;
}

/** Waits for a move made through the view and checks it against the planned one. */
export async function landed(c: Cap, was: number, e: Ev) {
  if (!(await c.recUntil(async () => (await moved(c)) > was, 2))) throw new Error('no move after pressing for ' + JSON.stringify(e.mv));
  if (JSON.stringify(await c.state()) !== JSON.stringify(e.b)) throw new Error('the press made another move than ' + JSON.stringify(e.mv));
}

/** The moves of the turn that `e` belongs to, from `e` on, while `same` holds. */
export function onward(e: Ev, same: (f: Ev) => boolean): Ev[] {
  const out: Ev[] = [];
  for (let i = e.i; i < e.r.log.length; i++) {
    const f = ev(e.r, i);
    if (!same(f)) break;
    out.push(f);
  }
  return out;
}

/** Takes for a dice table with manual rolling, cropped from the seats to the buttons. */
export function table(cfg: any, shots: Record<string, Shot>, tell: (e: Ev) => any = () => '') {
  const C = {
    lead: 0.35, tail: 0.5, len: 4.3, settle: 3000, ...cfg,
    open: { auto: false, speed: 'fast', w: 440, h: 900, room: 560, ...cfg.open },
    css: '.z-reroll-foot,.z-auto,.z-rounds{display:none!important}' + (cfg.css ?? ''),
    crop: cfg.crop ?? ['.z-seats', '.z-actions'],
  };
  const shot = film(C);
  return {
    takes: Object.fromEntries(Object.entries(shots).map(([k, o]) => [k, shot(o)])),
    find: {
      moments: async (s: any) => {
        for (const [k, o] of Object.entries(shots)) {
          const M = await best(s, o, C).catch((err) => console.log(k, 'NONE', err.message));
          if (!M) continue;
          console.log(`${k}: seed ${M.seed}, moves ${M.at}+${M.n} of ${M.r.log.length}, score ${M.sc}`);
          for (let i = M.at; i < M.at + M.n; i++) {
            const e = ev(M.r, i);
            console.log(`  ${e.seat} ${JSON.stringify(e.mv)}  ${JSON.stringify(tell(e))}`);
          }
        }
      },
    },
  };
}
