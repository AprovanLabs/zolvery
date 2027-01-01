// Whole phone screens of the real app, opened the way the Android app opens it.
import { app, open, sim, inApp, makes, sleep, type Cap, type Capture } from 'kit';
import * as A from 'repo/games/afterletter/words';
import * as C from 'repo/games/cabbage-watch/garden';
import { bank } from 'repo/games/above-your-eyes/session';

const { person, ready, shot, table, resume, staged } = app;
// Fits the space under a headline on a 1080×1920 screenshot.
const SCREEN = { w: 400, h: 650, dpr: 2.5, touch: true, android: true, left: 505, hide: ['mafia', 'reversi', 'lettered', 'hop'] };

const player = (name: string, o = {}) => person(name, { ...SCREEN, ...o });
const snap = async (p: any, name: string, ms = 1200) => { await p.mouse.move(1, 1); await sleep(ms); await shot(p, `play-${name}`); };
const game = (p: any) => p.frameLocator('iframe');

const DEAL = 248;
const WORDS = ['horse', 'planet'];
const GARDEN = 24;
const HOCKEY = { seed: 9, autopilot: 'hard', level: 'medium', seek: { lead: 2.5, min: 20 } };

async function skate(c: Cap) {
  const { lead } = await c.ev(() => (window as any).cap.found);
  await c.freeze();
  await c.click(c.btn('Start'), { mark: false });
  await c.until(() => c.loc('.z-arena[data-live]').count());
  await c.skip(lead * 1000 - 500, 33);
}

const screens: Record<string, () => Promise<void>> = {
  async catalog() {
    // The whole list, which counts every game. Nothing is hidden here, so that count is the app's own.
    const p = await player('Maya', { hide: [], first: ['royal-game-of-ur', 'afterletter', 'hockey', 'klondike-solitaire', 'above-your-eyes', 'sudoku', 'mancala'] });
    await p.goto('/?all=1');
    await p.locator('a[href^="/play/"]').first().waitFor();
    await snap(p, 'catalog', 2000);
  },

  async ur() {
    const a = await player('Maya'), b = await player('Theo');
    const on = (side: number[]) => side.slice(1, 15).reduce((x, y) => x + y, 0);
    // Dice are rolled on the server, so play until a busy board turns up.
    for (let tries = 0; tries < 8; tries++) {
      const t = await table(a, b, 'royal-game-of-ur');
      for (let i = 0; i < 300; i++) {
        const { observation: o } = await t.now();
        if (o.result) break;
        const [x, y] = o.state.sides, roll = o.state.dice.reduce((q: number, r: number) => q + r, 0);
        if (o.turn[0] === 0 && on(x) >= 3 && on(y) >= 3 && on(x) + on(y) >= 7 && x[15] >= 1 && y[15] >= 1 && Math.abs(x[15] - y[15]) <= 1 && roll >= 2) {
          await t.pages[0].goto(`/table/${t.id}`);
          await ready(t.pages[0]);
          return snap(t.pages[0], 'ur', 2000);
        }
        await t.move();
      }
    }
    throw new Error('No busy Royal Game of Ur board turned up');
  },

  async afterletter() {
    const S = sim('afterletter'), want = A.deal(DEAL).start;
    let seed = 1;
    while ((await S.start({ seed })).state.start !== want) if (++seed > 20000) throw new Error('No seed gives that deal');
    const first = A.tilesFor(want, WORDS[0])!;
    const p = await player('Maya');
    await resume(p, 'afterletter', { seed }, [{ seat: 0, move: ['play', first] }]);
    for (const j of A.tilesFor(A.advance(want, first), WORDS[1])!) {
      await game(p).locator('.a-tile').nth(j).evaluate((e: any) => e.click());
      await sleep(150);
    }
    await snap(p, 'afterletter');
  },

  async hockey() {
    await staged(await player('Maya'), 'hockey', 'play-hockey', HOCKEY, skate);
  },

  async cabbage() {
    const st = (await sim('cabbage-watch').start({ seed: GARDEN })).state;
    const [who, dest, goat] = C.acts(st.solution)[0];
    const p = await player('Maya');
    await resume(p, 'cabbage-watch', { seed: GARDEN }, []);
    const tap = async (i: number) => { await game(p).locator('[data-cell]').nth(i).click(); await sleep(400); };
    const s = C.stand(st, []);
    await tap(s.gardeners[who]);
    if (dest !== s.gardeners[who]) await tap(dest);
    if (goat >= 0) await tap(s.goats[goat]);
    await game(p).locator('[data-cell]').first().evaluate(() => {
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      (document.activeElement as any)?.blur?.();
    });
    await snap(p, 'cabbage');
  },

  async party() {
    const ids = ['Flamingo', 'Roller coaster', 'Volcano'].map((w) => { const i = bank().cards.indexOf(w); if (i < 0) throw new Error(w); return i; });
    await staged(await player('Maya'), 'above-your-eyes', 'play-party', { tilt: 'ready', after: { deal: { stack: [...ids, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10] } } }, async (c) => {
      await c.click(c.btn(/^Mix of everything/), { mark: false });
      await sleep(400);
      await c.freeze();
      await c.click(c.btn('Start round'), { mark: false });
      await c.skip(3300, 100);
      for (let i = 0; i < 2; i++) { await c.click('.a-yes', { mark: false }); await c.skip(1500, 100); }
      await c.skip(4000, 100);
    });
  },

  async shared() {
    const S = sim('bagh-chal'), o = { seed: 3, shared: true };
    const r = await S.play(await S.start(o), undefined, 24);
    const p = await player('Maya');
    await resume(p, 'bagh-chal', o, r.log);
    await snap(p, 'shared');
  },

  async turns() {
    // A player of her own, so tables from other captures stay out of the list.
    const me = await player('Nina');
    const list: [string, string, boolean][] = [
      ['nine-mens-morris', 'Lena', false], ['color-claim', 'Sam', false], ['mancala', 'Theo', true],
      ['four-in-a-row', 'Priya', true], ['checkers', 'June', true], ['gomoku', 'Omar', true],
    ];
    for (const [k, [slug, name, mine]] of list.entries()) {
      const other = await person(name);
      const t = await table(me, other, slug);
      for (let i = 0; i < 20; i++) {
        const { observation: o } = await t.now();
        if (o.result || (i >= 6 + k && (t.pages[o.turn[0]] === me) === mine)) break;
        await t.move();
      }
      await other.context().close();
    }
    await me.goto('/');
    await me.locator('a[href^="/table/"]').first().waitFor();
    await snap(me, 'turns', 1500);
  },
};

/** Boards on their own, for the feature graphic. */
const boards: Record<string, () => Promise<Cap>> = {
  async ur() {
    const S = sim('royal-game-of-ur'), o = { seed: 9, level: 'easy' };
    const r = await S.play(await S.start(o), undefined, 73);
    const c = await open('royal-game-of-ur', { ...o, replay: r.log, w: 560, h: 640, dpr: 2, botDelay: 60000, css: '.z-auto{visibility:hidden}' });
    await c.freeze(); await c.skip(1500);
    await c.around(['.u-board', '.z-dice-row'], 22);
    return c;
  },
  async afterletter() {
    const d = A.deal(DEAL);
    const c = await open('afterletter', { patch: { ...d, rack: d.start }, w: 440, h: 700, dpr: 2 });
    for (const j of A.tilesFor(d.start, WORDS[0])!) { await c.click(c.loc('.a-tile').nth(j), { mark: false, dom: true }); await sleep(100); }
    await sleep(800);
    await c.around(['.a-word', '.a-rack'], 16);
    return c;
  },
  async hockey() {
    const c = await open('hockey', { w: 480, h: 860, dpr: 2, ...HOCKEY });
    await skate(c);
    await c.fit('.z-arena-svg', 12);
    return c;
  },
};

export const takes: Record<string, Capture> = {
  ...Object.fromEntries(Object.entries(screens).map(([k, f]) => [`play-${k}`, inApp([`play-${k}`], f)])),
  'play-boards': makes(Object.keys(boards).map((k) => `play-board-${k}`), async () => {
    for (const [k, make] of Object.entries(boards)) {
      const c = await make();
      await c.still(`play-board-${k}`);
      await c.close();
    }
  }),
};
