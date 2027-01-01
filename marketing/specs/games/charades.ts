import { video, type Cap, type Take } from 'kit';
import { promptBank } from 'zolvery';
import text from 'repo/games/charades/prompts.txt';

const bank = promptBank(text);
const ids = (w: string[]) => w.map((t) => { for (let i = 0; i < bank.size; i++) if (bank.text(i) === t) return i; throw new Error('no prompt ' + t); });
const group = { scoring: 'teams', teams: 2, players: ['Maya', 'Theo', 'Priya', 'Sam'] };
const press = async (c: Cap, l: any) => { await c.click(l, { mark: false, dom: true }); await c.skip(450, 100); };
const base = { w: 440, h: 520, dpr: 2.4, speed: 'normal', group };
const css = '.z-handoff .z-hide,.z-countdown .z-hide{display:none!important}.z-party>.z-party-actions{display:none!important}.z-party:has(.z-recap) .z-heading p{display:none!important}';

async function answer(c: Cap, good: boolean, wait: number) {
  await c.rec(wait);
  await c.click(good ? '.z-turn-got' : '.z-turn-pass');
  await c.recUntil(() => c.loc('.z-turn-card[data-tone="card"]').count(), 2);
}

/** A turn of many prompts in 60 seconds, filmed with `left` seconds on the clock. */
function many(deck: string, words: string[], pre: string, left: number, before: string[], play: (c: Cap) => Promise<void>): Take {
  const replay = before.flatMap((m) => [{ seat: 0, move: ['deal', 'movies'] }, { seat: 0, move: ['record', m] }]);
  return {
    open: { ...base, css, settings: { mode: 'many', seconds: '60', rounds: '3' }, replay, after: { deal: { stack: [...ids(words), 1500, 1501] } } },
    async setup(c) {
      await c.move(['leave']); await c.skip(400, 100);
      await press(c, c.btn(new RegExp('^' + deck)).first());
      await press(c, c.btn('Start turn'));
      await c.skip(3100, 100);
      for (const m of pre) { await c.key(m === '1' ? 'ArrowRight' : 'ArrowLeft'); await c.skip(800, 100); }
      await c.skip(Math.max(0, (60 - left) * 1000 - pre.length * 800), 500);
      await c.skip(200, 100);
      await c.fit('.z-turn', 8);
    },
    play,
  };
}

export default video({
  hook: 'Act out "Walking a dog" without a sound',
  caption: 'Classic charades in teams or all together, for 2 to 12 people.',
  takes: {
    a: many('Actions', ['Juggling', 'Sneezing', 'Walking a dog', 'Taking a selfie', 'Riding a horse', 'Climbing a ladder'], '11', 41, ['11110', '1101'], async (c) => {
      await answer(c, true, 0.9);
      await answer(c, true, 1.0);
      await c.rec(1.4);
    }),
    b: {
      open: { ...base, css, settings: { mode: 'one', seconds: '60' }, after: { deal: { stack: ids(['Stepping in gum', 'Being chased by a goose', 'Walking into a glass door']) } } },
      async setup(c) {
        await press(c, c.btn(/^Little mishaps/).first());
        await press(c, c.btn('Start turn'));
        await press(c, c.btn('Show me'));
        await c.skip(500, 100);
        c.setClip({ x: 0, y: 0, width: c.w, height: c.h });
      },
      async play(c) {
        await c.rec(1.8);
        await c.click(c.loc('.z-party-offers > *').nth(1));
        c.mark('pick');
        await c.rec(0.6);
        await c.skip(2600, 100);
        c.mark('live');
        await c.rec(1.2);
        await c.click('.z-turn-got');
        await c.rec(1.0);
      },
    },
    c: many('Food and kitchen', ['Chopping onions', 'Cracking an egg', 'Eating spaghetti', 'Flipping a pancake', 'Tossing a pizza', 'Peeling a banana'], '111', 4.6, ['11110', '1101', '1111', '11111'], async (c) => {
      await answer(c, true, 0.6);
      await answer(c, true, 0.5);
      c.mark('got');
      await c.recUntil(() => c.loc('.z-turn-card[data-tone="over"]').count(), 4);
      c.mark('up');
      await c.recUntil(() => c.loc('.z-recap').count(), 3);
      c.mark('recap');
      await c.rec(1.6);
    }),
  },
  parts: [
    { take: 'a', from: 0.2, to: 'end', cap: 'Tap Got it when your team guesses' },
    { take: 'b', seg: [[0.2, 'pick+0.15'], ['live', 'end']], cap: 'Or secretly pick one of three' },
    { take: 'c', seg: [[0.2, 'got+0.6'], ['up-0.5', 'up+0.7'], ['recap+0.1', 'end']], cap: 'Each prompt guessed is a point' },
  ],
});
