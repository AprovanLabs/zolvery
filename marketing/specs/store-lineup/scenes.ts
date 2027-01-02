// The moments both stores show. Each is recorded on the phone of the store that uses it.
// lineup.mjs gives them their headlines and order.
import { promptBank } from 'zolvery';
import { app, sim, drag, scenes, gameScene, FOUR, column, type Cap, type Phone, type Scene } from 'kit';
import prompts from 'repo/games/charades/prompts.txt';
import * as C from 'repo/games/cabbage-watch/garden';
import * as S from 'repo/games/slybrook/rules';
import { cabbage, kickoff, sport, ur } from '../launch/takes';

/** Games that lead the list. */
const FIRST = ['royal-game-of-ur', 'spellfoot', 'hockey', 'klondike-solitaire', 'charades', 'sudoku', 'slybrook', 'chess', 'cabbage-watch', 'crossword', 'basketball', 'four-in-a-row', 'gullmarch', 'yacht-dice', 'hearts', 'mancala', 'crokinole', 'crowflight', 'backgammon', 'checkers', 'nine-mens-morris', 'mini-golf', 'color-claim', 'branch-line'];
export const HOCKEY = { seed: 9, autopilot: 'hard', level: 'medium', seek: { lead: 2.4, min: 20, close: 1 }, tail: 1.2 };
const HOOPS = { seed: 7, seek: { lead: 2.2, gain: 3, min: 10 }, tail: 1.4 };
const UR = { seed: 9, level: 'easy' }, UR_AT = 73;
const GARDEN = 24;
export const RIVER = { seed: 51, level: 'medium' }, RIVER_AT = 10;
const cell = (i: number) => `[data-cell="${i}"]`;

/** A match pre-played to move `at`, with opponents waiting to be released. */
export async function midgame(slug: string, o: any, at: number) {
  const s = sim(slug), r = await s.play(await s.start(o), undefined, at + 1);
  return { open: { ...o, replay: r.log.slice(0, at), hold: true, speed: 'normal' }, next: r.log[at].move, state: r.hist[at].state };
}
const riverGate = (state: any, move: any) => cell(S.netOf(state.valley).forks.indexOf(move[1]));

const hoopsStill = async (p: Phone) => p.inside(async () => {
  const { c, found } = await kickoff('basketball', HOOPS);
  await c.skip(found.lead * 1000 - 1300, 33);
  await c.still(p.name);
  await c.close();
});

// ---- Spellfoot: CRANE around a pond.
const VALLEY = { seed: 253, speed: 'normal' };
const crane = async (c: Cap) => Promise.all(((await c.state()).solution[0] as number[]).map((i) => c.mid(cell(i))));

// ---- Slybrook: one gate swings the river past three fields.
let river: Awaited<ReturnType<typeof midgame>>;
const riverOpen = async () => (river = await midgame('slybrook', RIVER, RIVER_AT)).open;

// ---- Charades
const bank = promptBank(prompts);
const promptId = (t: string) => { for (let i = 0; i < bank.size; i++) if (bank.text(i) === t) return i; throw new Error(`No Charades prompt "${t}"`); };
const ACTS = ['Juggling', 'Sleepwalking', 'Doing the robot', 'Moonwalking'].map(promptId);
const card = (c: Cap) => c.loc('.z-turn-card[data-tone="card"]').count();

const all: Record<string, Scene> = {
  hockey: { film: (p) => p.inside(() => sport(p.name, 'hockey', HOCKEY)) },

  ur: {
    // A rosette, then a capture.
    film: (p) => p.inside(() => ur(p.name, UR.seed, UR_AT, 3, 1.2)),
    ...gameScene('royal-game-of-ur', { open: async () => (await midgame('royal-game-of-ur', UR, UR_AT)).open, setup: (c) => c.skip(1200, 100), still: true }),
  },

  spellfoot: gameScene('spellfoot', {
    open: VALLEY,
    async film(c) {
      const pts = await crane(c);
      await c.rec(0.5);
      c.mark('trace');
      await drag(c, pts, 1.3, { hold: 0.1, end: 0.3 });
      c.mark('walk');
      await c.rec(1.8);
      if (!(await c.frame.getByText('✓ CRANE').count())) throw new Error('Spellfoot did not walk CRANE');
    },
    async still(c) {
      c.dry = true;
      await drag(c, await crane(c), 0.3, { release: false });
      await c.skip(400);
    },
  }),

  slybrook: gameScene('slybrook', {
    open: riverOpen,
    setup: (c) => c.skip(800, 100),
    async film(c) {
      await c.rec(1.1);
      c.mark('flip');
      // The game itself is silent here.
      c.cue('click', 0.9);
      c.cue('splash', 0.8, 0, 0.15);
      [0, 3, 5].forEach((pitch, i) => c.cue('plop', 0.7, pitch, 0.4 + i * 0.15));
      await c.click(riverGate(river.state, river.next));
      if ((await c.state()).played !== RIVER_AT + 1) await c.move(river.next);
      await c.rec(2.9);
    },
    async still(c) {
      await c.move(river.next);
      await c.skip(500, 50);
    },
  }),

  basketball: { film: (p) => p.inside(() => sport(p.name, 'basketball', HOOPS)), still: hoopsStill },

  cabbage: {
    film: (p) => p.inside(() => cabbage(p.name, GARDEN, { pre: 1, pace: 0.3, gap: 0.4, hold: 0.5, press: true })),
    ...gameScene('cabbage-watch', {
      open: { seed: GARDEN },
      async still(c) {
        const st = await c.state(), [who, dest, goat] = C.acts(st.solution)[0], s = C.stand(st, []);
        const tap = async (i: number) => { await c.click(c.loc('[data-cell]').nth(i)); await c.skip(400); };
        await tap(s.gardeners[who]);
        if (dest !== s.gardeners[who]) await tap(dest);
        if (goat >= 0) await tap(s.goats[goat]);
        await c.key('Escape');
        await c.skip(600);
      },
    }),
  },

  charades: gameScene('charades', {
    open: { settings: { mode: 'many' }, speed: 'normal', after: { deal: { stack: [...ACTS, ...bank.deck('actions')!.ids.filter((i: number) => !ACTS.includes(i)).slice(0, 20)] } } },
    async setup(c) {
      await c.click(c.btn(/^Actions/)); await c.skip(500, 100);
      await c.click(c.btn('Start turn')); await c.skip(3000, 100);
      await c.until(() => card(c));
      // A few prompts in, so the score and timer show a turn under way.
      await c.skip(9000, 500);
      await c.click('.z-turn-got'); await c.skip(300, 50);
      await c.until(() => card(c));
      await c.skip(500, 100);
    },
    async film(c) {
      await c.rec(1.1);
      c.mark('got');
      await c.click('.z-turn-got');
      await c.rec(0.2);
      await c.recUntil(() => card(c), 2);
      await c.rec(2.2);
    },
    still: true,
  }),

  // Pass and play, partway through Maya's turn.
  shared: {
    async still(p) {
      const o = { seed: 8, count: 3 };
      const s = sim('gullmarch'), r = await s.play(await s.start({ ...o, level: 'medium' }), undefined, 21);
      const page = await p.player();
      await app.resume(page, 'gullmarch', { ...o, shared: true, names: ['Maya', 'Theo', 'Priya'] }, r.log);
      await p.snap(page, 1500);
    },
  },

  // Trade two moves each with a friend.
  friend: {
    on: ['android'],
    async film(p) {
      const a = await p.player(), b = await p.friend('Theo');
      const t = await app.table(a, b, 'four-in-a-row');
      // Start on Maya's turn, whoever moved first.
      const at = t.pages[0] === a ? 10 : 11;
      for (const m of FOUR.slice(0, at)) await t.move(['drop', m]);
      await a.goto(`/table/${t.id}`);
      await app.ready(a, 1500);
      await p.record(a, async (r) => {
        const reply = async (m: number) => { await t.move(['drop', m]); r.sound('drop', 0.7); };
        await r.hold(0.6);
        await r.press(column(a, FOUR[at]), 0.8, 'drop');
        await reply(FOUR[at + 1]);
        await r.hold(0.8);
        await r.press(column(a, FOUR[at + 2]), 0.8, 'drop');
        r.mark('reply');
        await reply(FOUR[at + 3]);
        await r.hold(1.4);
      }, 'four-in-a-row');
    },
  },

  catalog: {
    on: ['android'],
    async still(p) {
      // The whole list, which counts every game. Nothing is hidden here, so that count is the app's own.
      const page = await p.player('Maya', { hide: [], first: FIRST });
      await page.goto('/?all=1');
      await page.locator('a[href^="/play/"]').first().waitFor();
      await p.snap(page, 2000);
    },
  },

  turns: {
    on: ['android'],
    async still(p) {
      // A player of her own, so tables from other captures stay out of the list.
      const me = await p.player('Nina');
      const list: [string, string, boolean][] = [
        ['nine-mens-morris', 'Lena', false], ['color-claim', 'Sam', false], ['mancala', 'Theo', true],
        ['four-in-a-row', 'Priya', true], ['checkers', 'June', true], ['gomoku', 'Omar', true],
      ];
      for (const [k, [slug, name, mine]] of list.entries()) {
        const other = await p.friend(name);
        const t = await app.table(me, other, slug);
        for (let i = 0; i < 20; i++) {
          const { observation: o } = await t.now();
          if (o.result || (i >= 6 + k && (t.pages[o.turn[0]] === me) === mine)) break;
          await t.move();
        }
        await other.context().close();
      }
      await me.goto('/');
      await me.locator('a[href^="/table/"]').first().waitFor();
      await p.snap(me, 1500);
    },
  },
};

export const PLAYER = { left: 505, hide: ['mafia', 'reversi', 'lettered', 'hop'] };
export const takes = scenes(all, PLAYER);
