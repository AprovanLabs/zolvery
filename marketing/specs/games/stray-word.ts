import { video, type Cap, type Take } from 'kit';
import { bank } from 'repo/games/stray-word/round';

const idOf = (t: string) => { for (let i = 0; i < bank.size; i++) if (bank.text(i) === t) return i; throw new Error('no pair ' + t); };
const press = async (c: Cap, name: string) => { await c.skip(450, 100); await c.click(c.btn(name), { mark: false, dom: true }); await c.skip(500, 100); };
const seat = (c: Cap, i: number) => c.loc('.z-roster-seat').nth(i);

const base = {
  seed: 2, w: 420, h: 640, room: 540, dpr: 2.4,
  css: '.z-board{padding:14px!important;box-sizing:border-box}.z-hide,.sw-quiet,.z-countdown button{display:none!important}.z-party:has(.sw-words)>.z-party-actions{display:none!important}',
};

/** The third round. Theo is the Stray. */
function round(word: string, phase: string, setup: (c: Cap) => Promise<void>, play: (c: Cap) => Promise<void>): Take {
  return {
    open: base,
    async prepare(s, o) {
      const st = (await s.start(o)).state;
      const ids: number[] = st.roster.ids;
      const r = (w: string, stray: number, first: number, pick = -1) => ({ pair: idOf(w), flip: false, players: ids, strays: [ids[stray]], first: ids[first], pick: pick < 0 ? -1 : ids[pick] });
      return { patch: { phase, choices: { ...st.choices, timer: phase === 'vote' ? 60 : 0 }, roster: { ...st.roster, scores: [1, 1, 1, 3, 0] }, rounds: [r('Coffee', 4, 0, 4), r('Lion', 3, 2, 0), r(word, 1, 2)] } };
    },
    async setup(c) { await c.skip(500, 100); await setup(c); },
    play,
  };
}

export default video({
  hook: 'Everyone has "pizza" except one friend',
  caption: 'One player secretly holds a similar word. Give one-word clues and catch them. For 4 to 10 people.',
  takes: {
    a: round('Pizza', 'look', async (c) => {
      await c.around(['.z-heading', '.z-handoff'], 12);
    }, async (c) => {
      await c.rec(0.5);
      await c.click(c.btn('Show me'));
      await c.rec(1.5);
      await c.click(c.btn('Hide and pass'));
      c.mark('pass');
      await c.rec(0.3);
      await c.skip(400, 100);
      c.mark('stray');
      await c.rec(0.5);
      await c.click(c.btn('Show me'));
      await c.rec(2.0);
    }),
    b: round('Pizza', 'clues', async (c) => {
      await c.around(['.z-heading', '.sw-actions'], 12);
    }, async (c) => {
      await c.rec(0.7);
      for (let i = 0; i < 4; i++) { await c.click(c.btn('Next clue')); await c.rec(0.95); }
    }),
    c: round('Pizza', 'vote', async (c) => {
      await c.skip(14000, 1000);
      const b = await c.bounds(['.z-heading', '.sw-actions'], 12);
      c.setClip({ ...b, height: Math.max(b.height, 440) });
    }, async (c) => {
      await c.rec(0.6);
      await c.click(seat(c, 3));
      await c.rec(0.8);
      await c.click(seat(c, 1));
      await c.rec(0.8);
      await c.click(c.btn('Accuse Theo'));
      c.mark('got');
      await c.rec(2.4);
    }),
  },
  parts: [
    { take: 'a', seg: [[0.1, 'pass+0.15'], ['stray', 'end']], cap: 'The Stray gets a similar word' },
    { take: 'b', from: 0.2, to: 'end', cap: 'Take turns giving one-word clues' },
    { take: 'c', from: 0.2, to: 'end', cap: 'Agree on a suspect and catch them' },
  ],
});
