import { video, type Cap, type Take } from 'kit';
import { bank, SECONDS, type Mode } from 'repo/games/toss-around/rules';

const ids = (w: string[]) => w.map((t) => { for (let i = 0; i < bank.size; i++) if (bank.text(i) === t) return i; throw new Error('no word ' + t); });
const live = (c: Cap) => c.recUntil(() => c.loc('.t-card[data-tone="card"]').count(), 2);

/** A round in progress. Earlier rounds are replayed, `pre` answers are given off camera. */
function round(mode: Mode, words: string[], before: string[], pre: string, left: number, play: (c: Cap) => Promise<void>): Take {
  const replay = before.flatMap((m) => [{ seat: 0, move: ['deal', 'mix'] }, { seat: 0, move: ['record', m] }]);
  return {
    open: { w: 440, h: 640, room: 560, dpr: 2.4, settings: { mode }, replay, after: { deal: { stack: [...ids(words), 300, 301] } },
      css: '.z-hide,.t-link,.t-actions{display:none!important}.t-card{min-height:0!important;height:auto!important}.t-buttons{height:68px!important;min-height:0!important}.t-game{padding:12px!important;box-sizing:border-box}' },
    async setup(c) {
      await c.loc('.t-actions button').first().evaluate((e: any) => e.click());
      await c.skip(3600, 100);
      for (const m of pre) { await c.key(m === '1' ? 'ArrowRight' : 'ArrowLeft'); await c.skip(1200, 100); }
      await c.skip(Math.max(0, (SECONDS[mode] - left) * 1000 - pre.length * 1200 - 500), 500);
      await c.skip(200, 100);
      await c.around(['.t-card', '.t-buttons'], 10);
    },
    play,
  };
}
async function got(c: Cap, wait: number) { await c.rec(wait); await c.click('.t-got'); await live(c); }

export default video({
  hook: 'Pass the phone before the buzzer',
  caption: 'Describe the word without saying it, then hand the screen to the other team. For 4 to 12 people.',
  takes: {
    a: round('classic', ['Taco', 'Owl', 'Trampoline', 'Astronaut', 'Pancake'], ['11111'], '11', 38, async (c) => {
      await got(c, 0.8);
      await got(c, 1.0);
      await c.rec(1.1);
    }),
    b: round('sidestep', ['Cow', 'Pig', 'Penguin', 'Volcano', 'Pirate', 'Rainbow'], ['11111', '1111'], '11', 52, async (c) => {
      await c.rec(1.2);
      await c.click(c.btn('Slip'));
      await got(c, 1.4);
      await c.rec(1.2);
    }),
    c: round('classic', ['Pillow', 'Waffle', 'Igloo', 'Bowling', 'Snowman', 'Chameleon'],
      ['11111', '1111', '11111', '1111', '11111', '1111', '11111', '111111'], '1111', 3.4, async (c) => {
        await got(c, 0.7);
        c.mark('got');
        await c.recUntil(() => c.loc('.t-card[data-tone="over"]').count(), 4);
        c.mark('up');
        await c.recUntil(() => c.loc('.t-note').count(), 3);
        c.mark('recap');
        await c.rec(1.8);
      }),
  },
  parts: [
    { take: 'a', from: 0.2, to: 'end', cap: 'Describe the word, then pass it on' },
    { take: 'b', from: 0.2, to: 'end', cap: 'In Sidestep, four more words are banned' },
    { take: 'c', seg: [[0.2, 'got+0.5'], ['up-0.7', 'up+0.9'], ['recap+0.1', 'end']], cap: 'Whoever holds it at the end loses' },
  ],
});
