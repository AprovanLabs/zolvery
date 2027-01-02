// The launch trailer and its short clips. Times in `seg` are frames of the take at 30 fps.
import { lazy, clip, img, place, box, chat, msg, link, COUNT, WHERE } from '../../compose/index.mjs';

const AFTER = [0, 0, 1, 0.82];
const HOCKEY = [0, 0, 1, 0.68];
const HOOPS = [0, 0, 1, 0.62];
const PHONE = [0, 0, 1, 0.79];
const TIGERS = [0, 0, 1, 0.985];

const F = {
  online: (W, H, from = 14, sp = 1.3) => {
    const h = Math.min(H - 130, ((W - 100) / 2) * ((700 * 0.79) / 390));
    const seg = [[from, 158, sp]];
    return [place(W, H, clip('online-a', seg, { crop: PHONE, taps: 1 }), W * 0.26, H / 2 - 28, h, { label: "Maya's phone", radius: 32 }),
      place(W, H, clip('online-b', seg, { crop: PHONE, taps: 1 }), W * 0.74, H / 2 - 28, h, { label: "Theo's phone", radius: 32, mute: 1 })];
  },
  pass: (W, H) => [place(W, H, clip('shared2', [[8, 179, 1.1]], { crop: TIGERS }), W / 2, H / 2, H - 80)],
  pace: (W, H) => [place(W, H, clip('pace', [[10, 95, 1]], { taps: 1 }), W / 2, H / 2, (W - 90) * (434 / 800), { radius: 32 })],
  chat: (W, H) => [box(W, H, chat('Theo', [link('chat1', 1, 0.15), msg('Nice try.', 0, 0.9), link('chat2', 0, 1.3)]), (W - 760) / 2, 30, 760, H - 60, { radius: 48, zoomHtml: 0.82 })],
  ai: (W, H) => [place(W, H, img('ai-ask'), W / 2, 130, 170, { radius: 28 }),
    place(W, H, img('ai-board'), W / 2, 250 + (H - 285) / 2, H - 285, { at: 0.7, from: [0, 80], radius: 28 })],
};
const cues = { chat: [[0.15, 'place', 0.8], [0.9, 'tap', 0.7], [1.3, 'place', 0.8, 3]], ai: [[0.7, 'place', 0.8]] };

const SHORT = { online: 'Play on your own devices', pass: 'Take turns on one device', pace: 'Up to three days a move', chat: 'The preview shows the board', ai: 'By invitation' };

// `cut` picks the games and their order: 'launch' or 'page'.
function trailer(withAi = true, tall = false, cut = 'launch') {
  const music = 'kitchen-table';
  const cap = (sub) => (tall && sub ? { caps: [[0, sub.replace(/\.$/, '')]] } : {});
  const g = (n, c, head, sub, o = {}) => ({ beats: n, size: 80, ...c, head, sub, ...cap(sub), ...o });
  const [W, H] = tall ? [1000, 980] : [1064, 968];
  const f = (n, k, kicker, head, sub, o = {}) => ({ beats: n, layers: F[k](W, H), cues: cues[k], kicker, head, sub, ...cap(SHORT[k]), size: 76, zoom: 0.02, ...o });
  const tile = (take, a, o = {}) => clip(take, [[a, a + 200, 1.3]], { cover: true, ...o });
  const LEAD = `${COUNT} free games ${WHERE}.`;
  const cabbage = (n, seg) => g(n, clip('cabbage', seg, { taps: 1 }), 'Keep the goats off the cabbages.', 'A new garden every day.');
  // Lazy, so a cut records only the takes it shows.
  const G = lazy({
    hockey: () => clip('hockey', [[62, 168, 1.15]], { crop: HOCKEY }),
    ur: () => clip('ur', [[14, 171, 1.5]], { taps: 1 }),
    after: () => clip('after', [[36, 84, 1.2], [84, 150, 1.3]], { crop: AFTER }),
    football: () => g(7, clip('football', [[9, 80, 2.6], [128, 262, 1.65]]), 'Draw your routes, then throw.'),
    cabbage: () => cabbage(5, [[14, 63, 2], [63, 130, 1.2]]),
    party: () => g(5, clip('party', [[8, 100, 1.2]], { taps: 1 }), 'Hold it up to your forehead and guess.'),
    solitaire: () => g(4, clip('sollong', [[10, 200, 1.6]], { taps: 1 }), 'And yes, solitaire.'),
  });
  const games = {
    launch: () => [
      g(6, G.hockey, LEAD, 'Pass across and score.'),
      g(6, G.ur, 'This board is 4,500 years old.', 'Race seven pieces home.'),
      g(6, G.after, 'Every letter you use changes.', 'Spell PLANET and P becomes R.'),
      G.football, G.cabbage, G.party, G.solitaire,
    ],
    // For product pages, which show the video first. YouTube usually covers a video with its
    // middle frame, so this cut opens on a classic, leaves out the party game, and has
    // Cabbage Watch on screen at the halfway point, 17.3 seconds of 34.6.
    page: () => [
      g(7, G.ur, LEAD, 'This board is 4,500 years old.'),
      g(6, clip('after', [['p0-30', 'p0+14', 0.9], ['p0+14', 'w1-1', 0.37]], { crop: AFTER }), 'Play PLANET and the P turns into R.', 'Each tile shows what comes next.'),
      g(6, G.hockey, 'Pass across and score.', 'Three-on-three hockey.'),
      { ...G.solitaire, beats: 6 },
      G.football,
      cabbage(8, [[0, 'go1', 0.4], ['go1', 'charge', 1.6], ['charge', 'charge+60', 1.15]]),
    ],
  };
  return { w: tall ? 1080 : 1920, h: tall ? 1920 : 1080, music, scenes: [
    ...games[cut](),
    { type: 'grid', beats: 5, head: 'Pick something new', ...(tall ? { cols: 2, tw: 470, th: 330, top: 360 } : {}), tiles: [
      tile('crok', 10, { cover: false, round: true }), tile('tank', 40, { cover: false }), tile('toad', 12, { cover: false }),
      tile('golf', 12, { fy: 0.25 }), tile('branch', 20, { cover: false, crop: [0, 0.405, 1, 0.595] }), tile('basketball2', 80, { fy: 0.05 })] },
    f(5, 'online', 'Online multiplayer', 'Invite a friend with a link.', 'Each of you plays on your own device.'),
    f(4, 'pass', 'Pass and play', 'Or share one phone.', 'Take turns on a single device.'),
    f(4, 'pace', 'Live or turn-based', 'Play now or over a few days.', 'Take up to three days a move.'),
    f(6, 'chat', 'Play through chat', 'Send your move back to the chat.', 'The preview shows the board.'),
    ...(withAi ? [f(5, 'ai', 'AI game building', 'Describe a game and AI builds it.', 'By invitation.', { badge: 'Beta' })] : []),
  ] };
}

const V = (music, scenes, end) => ({ music, scenes, end });
// `caps` here are timed in beats.
const v = (beats, c, head, caps, o = {}) => ({ beats, ...c, head, caps: caps.map(([at, text]) => [`${at}b`, text]), ...o });

export const videos = {
  trailer: () => trailer(true),
  'trailer-no-beta': () => trailer(false),
  'trailer-vertical': () => trailer(false, true),
  'trailer-product-page': () => trailer(false, false, 'page'),
  'clip-ur': () => V('sneaky-goat', [
    v(20, clip('urlong', [[6, 309, 0.92]], { taps: 1 }), 'This board is 4,500 years old.', [[0, 'Land on a rival to send it back'], [6, 'Rosettes give you another throw'], [11, 'You share the middle row'], [15.5, 'Bring all seven pieces home']], { size: 80, ph: 900 }),
  ], { slug: 'royal-game-of-ur', head: 'Race seven pieces home' }),
  'clip-afterletter': () => V('sunday-porch', [
    v(18, clip('afterlong', [[20, 315, 0.92]], { crop: AFTER }), 'Every letter you use changes.', [[0, 'H becomes L, O becomes U'], [4.5, 'Each tile shows what comes next'], [9, 'Longer words score more'], [13.5, 'Six turns to beat the goal']], { size: 80 }),
  ], { slug: 'afterletter', head: 'A new puzzle every day' }),
  'clip-football': () => V('kitchen-table', [
    v(22, clip('football', [[0, 82, 0.8], [82, 132, 1.6], [132, 281, 0.78]]), 'Draw your play, then run it.', [[0, 'Sketch each route'], [7, 'Snap the ball'], [12, 'Throw to the open receiver'], [18, 'First down']], { size: 80 }),
  ], { slug: 'american-football', head: 'Draw a play of your own' }),
  'clip-cabbage': () => V('sneaky-goat', [
    v(19, clip('cabbagelong', [[30, 293, 0.84]], { taps: 1 }), 'Keep the goats off the cabbages.', [[0, 'Red means a goat gets through'], [4, 'Move your gardeners'], [8, 'Nudge a goat aside'], [13, 'Then let them charge']], { size: 80 }),
  ], { slug: 'cabbage-watch', head: 'A new garden every day' }),
  'clip-features': () => {
    const W = 1000, H = 980;
    const f = (n, k, kicker, head, cap, o = {}) => ({ beats: n, layers: F[k](W, H), cues: cues[k], kicker, head, caps: [[0, cap]], size: 76, zoom: 0.015, ...o });
    return V('kitchen-table', [
      f(4, 'online', 'Online multiplayer', 'Invite a friend with a link.', 'Play on your own devices'),
      f(4, 'pass', 'Pass and play', 'Or share one phone.', 'Take turns on one device'),
      f(4, 'pace', 'Live or turn-based', 'Play now or later.', 'Up to three days a move'),
      f(5, 'chat', 'Play through chat', 'Send moves in the chat.', 'The preview shows the board'),
      f(4, 'ai', 'AI game building', 'Describe a game and AI builds it.', 'By invitation', { badge: 'Beta' }),
    ], {});
  },
};
