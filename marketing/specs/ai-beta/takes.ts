// Gameplay of the games in runs/, which the toolkit compiles before recording.
// `seedKey` keeps the deals these takes were first recorded with.
import { open, span, makes, type Cap, type Capture } from 'kit';

const cell = (i: number) => `[data-cell="${i}"]`;
const suggest = (c: Cap) => c.ev(() => (window as any).cap.suggest('hard'));
const LILY = { preview: 'p0soj', daily: true, day: '2027-01-01', w: 480, h: 700, room: 640 };
const size = { w: 480, h: 700, room: 640, dpr: 2 };

async function hop(c: Cap, gap = 0.4, after = 0.6) {
  const [, code] = await suggest(c);
  const s = await c.state();
  const from = s.frogs[Math.floor(code / 36)];
  await c.click(cell(from));
  await c.rec(gap);
  await c.click(cell(code % 36));
  // The game is silent when a frog lands.
  c.cue('place', 0.9);
  await c.rec(after);
}
async function frame(c: Cap, last = '.z-cells') {
  const A = await c.box('.z-board > :first-child'), B = await c.box(last);
  c.setClip({ x: 0, y: 0, width: c.w, height: Math.min(c.h, B.y + B.height + Math.max(A.y, 14) + 4) });
  if (await c.loc('[data-tool="hint"]').count()) await c.region('hint', '[data-tool="hint"]');
  await c.region('grid', (await c.loc('.z-cells').count()) ? '.z-cells' : '.z-board');
}

export const takes: Record<string, Capture> = {
  async lily() {
    const c = await open('ai-lily-hop', { ...size, ...LILY });
    await c.freeze(); await c.skip(500);
    await frame(c);
    await c.still('lily');
    await c.start('lily');
    await c.rec(0.7);
    c.mark('a'); await hop(c, 0.5, 0.8);
    c.mark('b'); await hop(c, 0.5, 0.8);
    await c.rec(1.0);
    await c.stop(); await c.close();
  },
  async 'lily-cover'() {
    const c = await open('ai-lily-hop', { ...size, ...LILY });
    await c.freeze(); await c.skip(500);
    await frame(c);
    await c.start('lily-cover');
    await c.rec(0.6);
    await hop(c, 0.5, 0.7);
    await hop(c, 0.5, 1.2);
    await c.stop(); await c.close();
  },
  async hint() {
    const c = await open('ai-lily-hop-hint', { ...size, ...LILY });
    await c.freeze(); await c.skip(500);
    await c.auto(); await c.auto(); await c.skip(1500);
    await frame(c, '.z-controls');
    await c.start('hint');
    await c.rec(0.5);
    c.mark('hint'); await c.click('[data-tool="hint"]');
    await c.rec(0.9);
    c.mark('a'); await hop(c, 0.3, 0.5);
    c.mark('b'); await hop(c, 0.25, 0.4);
    c.mark('c'); await hop(c, 0.25, 1.2);
    await c.stop(); await c.close();
  },
  async moth() {
    const c = await open('ai-moth-lantern', { ...size, seed: 1, seedKey: 's2-surprise-1' });
    await c.freeze(); await c.skip(500);
    await frame(c);
    await c.start('moth');
    await c.rec(0.4);
    for (let i = 0; i < 4; i++) {
      const [, at] = await suggest(c);
      c.mark('m' + i);
      await c.click(cell(at)); await c.rec(0.3);
      await c.click(cell(at), { mark: false }); await c.rec(i === 3 ? 1.2 : 0.65);
    }
    await c.stop(); await c.close();
  },
  async bridges() {
    const c = await open('ai-three-bridges', { ...size, h: 760, room: 660, seed: 44, seedKey: 's1-vague-1', botDelay: 450 });
    await c.freeze();
    await c.ahead(5);
    await frame(c, '.z-hand');
    await c.start('bridges');
    await c.rec(0.4);
    for (let i = 0; i < 2; i++) {
      const [, { card, lane }] = await suggest(c);
      c.mark('c' + i);
      await c.click(`.z-hand [data-card="${card}"]`); await c.rec(0.4);
      await c.click(c.loc('.bridge').nth(lane).locator('.z-tile'));
      await c.rec(1.3);
    }
    await c.stop(); await c.close();
  },
  harbor: makes(['harbor0', 'harbor'], async () => {
    for (const [slug, name] of [['ai-harbor-run', 'harbor0'], ['ai-harbor-run-short', 'harbor']]) {
      const c = await open(slug, { ...size, h: 740, room: 680, seed: 7, seedKey: 'h', botDelay: 400 });
      await c.freeze(); await c.skip(500);
      await frame(c);
      await c.still(name);
      await c.close();
    }
  }),
  gallery: makes(['g-lily', 'g-moth', 'g-dots', 'g-bridges'], async () => {
    // Square-ish crops for the post images.
    const shot = async (slug: string, name: string, o: any, play: (c: Cap) => Promise<any>, sel = '.z-cells', pad = 14) => {
      const c = await open(slug, { ...size, ...o });
      await c.freeze(); await c.skip(500);
      await play(c); await c.skip(1500);
      if (Array.isArray(sel)) await span(c, sel[0], sel[1], pad, true);
      else await c.fit(sel, pad);
      await c.still(name); await c.close();
    };
    await shot('ai-lily-hop', 'g-lily', LILY, async (c) => { await c.auto(); await c.auto(); });
    await shot('ai-moth-lantern', 'g-moth', { seed: 1, seedKey: 's2-surprise-1' }, async (c) => { await c.auto(); await c.auto(); });
    await shot('ai-dots-and-boxes', 'g-dots', { seed: 5, seedKey: 's2-dots-1' }, (c) => c.ahead(14, 'easy'), '.z-edges');
    await shot('ai-three-bridges', 'g-bridges', { h: 760, room: 660, seed: 44, seedKey: 's1-vague-1' }, (c) => c.ahead(5), ['.z-board > :nth-child(2)', '.z-hand'] as any, 12);
   }),
};
