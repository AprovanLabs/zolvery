// The AI builder trailer in two shapes. Times in `seg` are frames at 30 fps or take marks.
import { clip, img, meta, cropOf, prompt } from '../../compose/index.mjs';

const grid = ['grid', 0.03];
const tight = (take, radius) => ({ crop: cropOf(meta(take), ['box', 0]), radius });
const from = (from = 0, sp = 1) => [[from, 'end', sp]];

function cut(V) {
  const g = meta('hint').regions.grid, cut = g.y + g.h * (0.02 + (0.95 * 3) / 6);
  const lily = { slug: 'ai-lily-hop' };
  const other = (id) => ({ slug: id, quote: prompt(id), ...(V ? { pad: 32, gap: 24 } : {}) });
  const shots = [
    { beats: 6, head: 'Describe a game and play it', size: 80, sub: 'Zolvery builds a game from your sentence. Open to invited makers for now.', cap: 'Now in beta, by invitation',
      pad: 32, gap: 24,
      clips: [img('ui-typed', { scale: V ? 0.78 : 0.68, ...tight('ui-type', 34) }), clip('lily-cover', from(6), { crop: grid, flex: true })] },
    { beats: 7, head: 'Type the game you want', sub: 'One sentence is enough to start.', cap: 'One sentence is enough',
      clips: [clip('ui-type', [[20, 'typed', 1.15], ['typed', 'build', 0.7], ['build', 'end']], tight('ui-type', 44))] },
    { beats: 6, head: 'It builds and tests the game', sub: 'A new game usually takes under a minute.', cap: 'Usually under a minute', note: 'Waiting time sped up',
      clips: [clip('ui-build', [[0, 'check', 1.1], ['check', 'icon', 1], ['icon', 'end']], { scale: 0.96, ...tight('ui-build', 40) })] },
    { beats: 7, ...lily, head: V ? 'Then you play it' : 'Then you<br>play it', sub: 'Get the orange frog to the flower.', cap: 'Hop to the flower',
      clips: [clip('lily', from(6, 1.05))] },
    { beats: 6, head: 'Ask for a change', sub: 'Say what you’d like different.', cap: 'Here, a hint button',
      clips: [clip('lily', [[100, 101]], { crop: grid, flex: true, taps: false }), clip('ui-ask', [[0, 'typed', 0.85], ['typed', 'send', 0.8], ['send', 'end']], tight('ui-ask', 32))] },
    { beats: 6, head: 'Try it before you keep it', sub: 'Play the change first, then keep it or discard it.', cap: 'Keep it or discard it', pad: 32, gap: 24,
      clips: [clip('ui-keep', [[14, 'keep', 0.55], ['keep', 'end']], { scale: V ? 0.9 : 0.82, crop: [0.02, 0.262, 0.96, 0.725] }),
        clip('hint', [[0, 1]], { crop: [g.x - 0.03, cut, g.w + 0.06, 1 - cut], flex: true, taps: false, ring: 'hint', ringAt: 0.6 })] },
    { beats: 8, ...lily, head: 'Now with a hint button', sub: 'It shows a good next hop.', cap: 'It shows a good next hop',
      clips: [clip('hint', [[6, 42, 1.1], [42, 'end', 1.2]])] },
    { beats: 5, head: 'Or ask for a card game', ...other('ai-three-bridges'), cap: 'Win two of three bridges',
      clips: [clip('bridges', from(6, 1.2))] },
    { beats: 5, head: 'Or let it surprise you', ...other('ai-moth-lantern'), cap: 'Lure the moths together',
      clips: [clip('moth', from(8, 1.3))] },
  ];
  const frame = V ? { w: 1080, h: 1920 } : { w: 1920, h: 1080 };
  const shape = V ? { top: 470, ph: 1000, size: 80 } : { size: 88 };
  return { ...frame, music: 'workbench', taps: true, cut: ['slide', 0.25],
    scenes: shots.map((s) => ({ tag: s.slug ? undefined : 'AI game builder', pad: 40, zoom: 0.03, ...shape, ...s })),
    end: { tag: 'AI game builder', head: 'Make a game of your own', sub: 'Open to invited makers for now.' } };
}

export const videos = {
  'ai-beta-trailer-vertical': () => cut(true),
  'ai-beta-trailer-wide': () => cut(false),
};
/** A silent GIF of part of a video, made alongside it. */
export const gifs = { 'ai-beta-demo': { from: 'ai-beta-trailer-wide', start: 3.2, length: 19.6 } };
