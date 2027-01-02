// The Make games trailer in two shapes. It follows one game, Yard Scramble, from the prompt
// to an online match with a friend, then shows a few other concepts. Footage plays at normal speed
// and nothing zooms.
import { clip, img, place, box, meta, cropOf } from '../../compose/index.mjs';
import { HEADLINE, BUILDER, ACCESS, CONCEPTS } from './shared.mjs';

export const overview = HEADLINE;

const tight = (take, radius = 36) => ({ crop: cropOf(meta(take), ['box', 0]), radius });
/** Seconds into a take at which a mark falls. */
const at = (take, mark) => meta(take).marks[mark] / 30;

const chip = (t) => `<span style="background:#fff;color:#3059d4;border:3px solid #3059d4;border-radius:999px;padding:10px 28px;font-size:38px;font-weight:700;letter-spacing:-.02em;white-space:nowrap">${t}</span>`;

/** One concept: its board, a few words, and its tags. */
function concept(W, H, [still, words, tags]) {
  const c = img(still), room = H - 300, h = Math.min(room, ((W - 160) * c.h) / c.w), y = (H - h - 220) / 2;
  return [place(W, H, c, W / 2, y + h / 2, h, { radius: 32 }),
    box(W, H, `<div style="display:flex;flex-direction:column;align-items:center;gap:26px">
      <div style="font-size:58px;font-weight:750;letter-spacing:-.03em;line-height:1.1;white-space:nowrap">${words}</div>
      <div style="display:flex;gap:18px">${tags.map(chip).join('')}</div></div>`, 40, y + h + 44, W - 80, 180, { bare: true })];
}

function trailer(V) {
  const [W, H] = V ? [1000, 980] : [1064, 968];
  const a = clip('mk-online-a'), b = clip('mk-online-b');
  const h = Math.min(H - 150, ((W - 110) / 2) * (a.h / a.w));
  const scenes = [
    { beats: 8, head: HEADLINE, sub: 'Here’s how Maya made one about cats and dogs.', cap: 'Here’s how Maya made one', size: V ? 78 : 70, pad: 32, gap: 24,
      clips: [img('mk-typed', { scale: 0.74, radius: 32 }), img('mk-b-yard', { flex: true })] },
    { beats: 16, head: 'Maya describes her game', sub: 'She says who plays and what they do.', cap: 'Say who plays and what they do',
      clips: [clip('mk-type', undefined, tight('mk-type', 44))] },
    { beats: 12, head: 'AI builds and tests it', sub: 'It usually takes about a minute.', cap: 'Usually about a minute', note: 'Waiting time sped up',
      clips: [clip('mk-build', undefined, { scale: 0.92, ...tight('mk-build', 40) })] },
    { beats: 20, head: 'Then Maya tries it out', sub: 'Grab a treat and your cat can chase a dog home.',
      caps: [[0, 'Grab a treat with your cat'], [at('mk-try', 'm3'), 'Then chase a dog home']],
      clips: [clip('mk-try')] },
    { beats: 10, head: 'She invites her friends', sub: 'The game stays private. Up to 25 people can join with her link.', cap: 'Only invited friends can play', pad: 56,
      clips: [clip('mk-copy', undefined, { radius: 32 })] },
    { beats: 22, head: 'Now they play it online', sub: 'Each on their own screen, live or over a few days.', cap: 'Each on their own screen',
      layers: [place(W, H, a, W * 0.26, H / 2 - 28, h, { label: "Maya's screen", radius: 30 }),
        place(W, H, b, W * 0.74, H / 2 - 28, h, { label: "Theo's screen", radius: 30 })] },
    ...CONCEPTS.map((c, i) => ({ beats: 5, ...(i ? { enter: 'flash' } : {}), head: 'What else could you make?', sub: 'Each of these started as one prompt.', cap: 'Each started as one prompt', layers: concept(W, H, c) })),
  ];
  return {
    ...(V ? { w: 1080, h: 1920 } : { w: 1920, h: 1080 }),
    music: { style: 'porch', seed: 'make-games', bpm: 100 },
    transition: 'ease', taps: true, stores: 'off', often: true,
    caption: 'Describe a game, play it, and invite friends. Game making is in beta on the Zolvery website, by invitation.',
    scenes: scenes.map((s) => ({ tag: BUILDER, pad: 40, size: V ? 78 : 80, ...s })),
    end: { tag: BUILDER, head: 'What game would you make?', sub: `${ACCESS}.` },
  };
}

export const videos = {
  'make-games-trailer-vertical': () => trailer(true),
  'make-games-trailer-wide': () => trailer(false),
};
// The whole story at the trailer's own pace.
export const gifs = { 'make-games-demo': { from: 'make-games-trailer-wide', body: true, speed: 1 } };
