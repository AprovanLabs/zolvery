// A trailer and four ads for each theme. Shot times are frames at 30 fps, negative offsets
// from the end, or take marks like 'm2+10'. Each shot's footage is fitted to its `beats`.
import { ad, b, SIZES, COUNT, WHERE } from '../../compose/index.mjs';

const TOP = [0, 0, 1, 0.62];
const DRAW = ['board', 0.012];
const SOL = { inset: 0.03, crop: [0, 0, 1, 0.97] };
const SOL0 = { inset: 0.03, crop: [0, 0, 1, 0.86] };

const themes = {
  sports: {
    dir: 'sports', music: 'fast-break', cut: 'swish',
    caption: `${COUNT} free games ${WHERE}, including hockey and football. Invite friends with a link.`,
    shots: [
      { take: 'football', beats: 7, seg: [[36, 81, 1.2], [168, 262, 1.4]], taps: false, head: 'Draw your routes, then throw', cap: 'Your opponent can\'t see the play' },
      { take: 'hockey', beats: 6, from: 80, to: 160, crop: TOP, hit: 130, head: 'Pass it across and shoot', cap: 'Three on three hockey' },
      { take: 'basketball', beats: 6, from: 62, to: 150, crop: [0, 0, 1, 0.64], hit: 134, head: 'Time your shot from deep', cap: 'First to 21 wins' },
      { take: 'pool', beats: 6, seg: [[8, 60, 0.8], [60, 90, 1.4]], crop: [0, 0, 1, 0.9], hit: 26, head: 'Break the rack', cap: 'Play pool with a friend' },
      { take: 'golf', beats: 6, from: 8, to: 92, crop: [0, 0, 1, 0.98], head: 'Bank it around the corner', cap: 'A new mini golf course every day' },
    ],
    ads: [
      { id: 'lineup', size: 'portrait', arrange: 'grid', head: `Sports games you can play ${WHERE}`,
        boards: [b('hockey', 128, { cover: 1, crop: [0.04, 0.03, 0.92, 0.9], focus: [0.5, 0.24] }), b('football', 78, { cover: 1, focus: [0.5, 0.72] }), b('basketball', 80, { cover: 1, crop: [0.06, 0.02, 0.88, 0.9], focus: [0.5, 0.2] }), b('golf', 0, { cover: 1, focus: [0.5, 0.3] })],
        copy: `${COUNT} free games on Zolvery, and these are a few of the sports games. They run ${WHERE} and there are no ads.` },
      { id: 'football', size: 'square', arrange: 'hero', head: 'Draw your receivers\' routes',
        boards: [b('football', 78, { crop: [0, 0.24, 1, 0.74] })],
        copy: 'In American Football on Zolvery you sketch each route in secret, then snap the ball and throw.' },
      { id: 'hockey', size: 'story', arrange: 'hero', head: 'Play hockey with friends', sub: 'Invite them with a link.',
        boards: [b('hockey', 124, { crop: [0, 0, 1, 0.64] })],
        copy: `Three on three hockey ${WHERE}. Send a link and your friends can join.` },
      { id: 'tabletop', size: 'portrait', arrange: 'grid', cols: 2, head: 'A quick game of pool or mini golf', sub: 'Mini golf gets a new course every day.',
        boards: [b('pool', 0), b('golf', 0)],
        copy: 'Line up a shot in Pool or play today\'s Mini Golf course. Both are free on Zolvery.' },
    ],
  },
  word: {
    dir: 'word-games', music: 'morning-crossword', cut: 'page', tap: 'tap',
    caption: `${COUNT} free games ${WHERE}, including word games with a new puzzle every day.`,
    shots: [
      { take: 'after', beats: 6, seg: [[34, 54, 0.9], [54, 80, 1.3], [84, 122, 1.1], [122, 140, 1.3]], crop: [0, 0, 1, 0.82], taps: false, head: 'Every letter you use changes', cap: 'A becomes E, B becomes C' },
      { take: 'gems', beats: 6, seg: [[10, 'h0', 1.3], ['h0', 'd0', 0.7], ['d0', 'h1', 1.5], ['h1', 'd1', 0.8], ['d1', -1, 1.2]], taps: false, sfx: [['w0', 'slide', 0.6], ['w1', 'slide', 0.6], ['w0+10', 'tap', 0.6], ['w0+20', 'tap', 0.6, 1], ['w0+30', 'tap', 0.6, 2], ['w1+10', 'tap', 0.6], ['w1+20', 'tap', 0.6, 1]], head: 'Trace words to collect gems', cap: 'A six-letter word takes the 6s' },
      { take: 'table', beats: 6, seg: [[6, 87, 1], [87, 118, 1]], crop: [0, 0, 1, 0.9], head: 'Seat each word with its pair', cap: 'Like honey and comb' },
      { take: 'search', beats: 5, from: 8, to: 134, taps: false, sfx: [['w0+24', 'tok', 0.7], ['w1+24', 'tok', 0.7, 1], ['w2+24', 'tok', 0.7, 2]], head: 'Find the hidden words', cap: 'A new grid every day' },
      { take: 'cross', beats: 5, from: 6, to: 118, head: 'A small crossword each day', cap: 'Free, with no ads' },
    ],
    ads: [
      { id: 'lineup', size: 'portrait', arrange: 'grid', head: 'Word games with a new puzzle every day',
        boards: [b('after', 48, { crop: [0, 0.25, 1, 0.57] }), b('gems', 'h0+5', { crop: [0, 0.12, 1, 0.78] }), b('search', 120, { crop: [0, 0, 1, 0.85] }), b('cross', 100, { crop: [0.13, 0, 0.74, 0.55] })],
        copy: `${COUNT} free games on Zolvery, including word games that get a new puzzle every day. There are no ads.` },
      { id: 'afterletter', size: 'square', arrange: 'hero', head: 'Letters change when you use them', fs: 60,
        boards: [b('after', 48, { crop: [0, 0.25, 1, 0.57] })],
        copy: 'In Afterletter, each letter you play moves along the alphabet. You get six words to beat the goal.' },
      { id: 'gemcount', size: 'story', arrange: 'hero', head: 'Trace words to collect the gems', sub: 'A six-letter word collects each 6 on its path.',
        boards: [b('gems', 'h0+5')],
        copy: 'Gemcount is a daily word puzzle. Drag through touching letters and match each gem\'s number.' },
      { id: 'table-for-three', size: 'portrait', arrange: 'hero', head: 'Which words go with honey?', sub: 'Seat every word at the right table.',
        boards: [b('table', 0, { crop: [0, 0, 1, 0.9] })],
        copy: 'Table for Three gives you a handful of words to pair up, like sun and flower. There\'s a new one every day.' },
    ],
  },
  party: {
    dir: 'party-games', music: 'everybody-over', cut: 'pop',
    caption: `${COUNT} free games, including party games for when friends are over. Open one on your phone and pass it around.`,
    shots: [
      { take: 'eyes', beats: 6, from: 4, to: 100, head: 'Hold it up and guess the word', cap: 'Your friends give the clues' },
      { take: 'draw', beats: 7, seg: [[12, 100, 1.3], [100, 123, 1]], crop: DRAW, sfx: [['done', 'clack', 0.9]], head: 'Draw it while they guess', cap: 'No talking allowed' },
      { take: 'scale', beats: 7, seg: [[8, 80, 1.3], [80, 130, 1]], head: 'Find the hidden spot', cap: 'You get one clue to go on' },
      { take: 'links', beats: 6, from: 10, to: 115, head: 'Link these with one word', cap: 'The clue here was "pirate"' },
      { take: 'rail', beats: 6, from: 10, to: 160, head: 'Someone is steering you wrong', cap: 'Build a railway with a hidden rival' },
    ],
    ads: [
      { id: 'lineup', size: 'portrait', arrange: 'grid', head: 'Party games for when friends come over',
        boards: [b('eyes', 5, { crop: [0.03, 0.14, 0.94, 0.6], inset: 0.04 }), b('draw', 110, { crop: DRAW }), b('links', 90, { crop: [0.04, 0.15, 0.92, 0.64] }), b('scale', 110, { crop: ['board', 0.02] })],
        copy: `${COUNT} free games on Zolvery. For a party, open one of these on a phone and pass it around the room.` },
      { id: 'above-your-eyes', size: 'square', arrange: 'hero', head: 'Guess the word on your forehead', fs: 60,
        boards: [b('eyes', 5, { crop: [0.03, 0.2, 0.94, 0.5], inset: 0.08 })],
        copy: 'In Above Your Eyes your friends see the word and give you clues. There are thousands of cards in themed decks.' },
      { id: 'watch-me-draw', size: 'story', arrange: 'hero', head: 'Draw it and let them shout guesses', sub: 'Play in teams or all together.',
        boards: [b('draw', 110, { crop: DRAW })],
        copy: 'Watch Me Draw gives you a secret prompt. Sketch it on one shared screen while everyone guesses.' },
      { id: 'clues', size: 'portrait', arrange: 'rows', head: 'Two games about giving clues',
        boards: [b('scale', 110, { crop: ['board', 0.02], line: 'Point your friends to a hidden spot between two opposites.' }), b('links', 90, { crop: ['board', 0.02], line: 'Connect a few words with a single clue.' })],
        copy: 'Sliding Scale and Link a Few are free party games where one person gives a clue and everyone else guesses.' },
    ],
  },
  board: {
    dir: 'board-games', music: 'old-table', cut: 'slide', tap: 'place',
    caption: `${COUNT} free games ${WHERE}, including backgammon and the Royal Game of Ur.`,
    shots: [
      { take: 'ur', beats: 6, inset: 0.025, from: 14, to: 150, head: 'This game is about 4,500 years old', cap: 'Race seven pieces home' },
      { take: 'color', beats: 6, from: 10, to: 160, sfx: [15, 41, 67, 93, 119].flatMap((f, i) => [[f, 'tok', 0.8, i], [f + 5, 'stack', 0.6, i]]), head: 'Pick a color to spread', cap: 'Take more than half the board' },
      { take: 'sura', beats: 6, from: 10, to: 150, head: 'Loop the corners to capture', cap: 'A strategy game from Java' },
      { take: 'marbles', beats: 5, seg: [[12, 62, 1], [85, 150, 1.2]], head: 'Hop across the star', cap: 'Chain as many jumps as you can' },
      { take: 'gammon', beats: 5, seg: [[8, 50, 1], [70, 125, 1.2]], sfx: [[15, 'place'], [72, 'place'], [96, 'roll', 0.8]], head: `Backgammon ${WHERE}`, cap: 'Invite a friend with a link' },
    ],
    ads: [
      { id: 'lineup', size: 'portrait', arrange: 'grid', head: `${COUNT} free games.\nStart with a board game.`,
        boards: [b('color', 60, { crop: ['board', 0.005] }), b('sura', 50, { crop: [0.02, 0.13, 0.96, 0.86] }), b('marbles', 70), b('gammon', 0, { crop: ['board', 0.005] })],
        copy: `${COUNT} free games on Zolvery, including backgammon and plenty you may not have played. Invite a friend with a link.` },
      { id: 'royal-game-of-ur', size: 'square', arrange: 'hero', head: 'People played this 4,500 years ago',
        boards: [b('ur', 50, { inset: 0.03 })],
        copy: 'The Royal Game of Ur is a race for two. Throw the dice and try to get all seven pieces home first.' },
      { id: 'surakarta', size: 'story', arrange: 'hero', head: 'Go around a loop to capture', sub: 'Surakarta is a strategy game from Java.',
        boards: [b('sura', 50)],
        copy: 'In Surakarta a piece can only capture after it travels around one of the corner loops.' },
      { id: 'color-claim', size: 'portrait', arrange: 'hero', head: 'Spread your color across the board', sub: 'Whoever takes more than half wins.',
        boards: [b('color', 60)],
        copy: 'Color Claim is a quick game for two. Each color you pick pulls in the tiles touching your patch.' },
    ],
  },
  cards: {
    dir: 'card-games', music: 'deal-me-in', cut: 'deal', tap: 'card',
    caption: `${COUNT} free games, including Solitaire and Hearts. Play ${WHERE} with no ads.`,
    shots: [
      { take: 'sol2', beats: 6, from: 6, to: 140, ...SOL, head: 'Solitaire without the ads', cap: 'Drag a card or just tap it' },
      { take: 'hearts', beats: 7, seg: [[14, 51, 1.2], [51, 84, 0.9], [94, 130, 1.4]], head: 'Get rid of the queen of spades', cap: 'She\'s worth 13 points' },
      { take: 'peaks', beats: 6, from: 10, to: 135, taps: false, head: 'Chain cards one up or one down', cap: 'Longer runs score more' },
      { take: 'crib', beats: 6, seg: [[10, 69, 1.2], [69, 140, 1]], head: 'Count your way to 31', cap: 'Runs and pairs move your peg' },
      { take: 'carry', beats: 7, seg: [[8, 45, 1], [45, 62, 1.8], [62, 112, 1.2]], head: 'The winning card sets the next prize', cap: 'Win with a 10 and the next is worth 10', size: 76 },
    ],
    ads: [
      { id: 'lineup', size: 'portrait', arrange: 'grid', head: `${COUNT} free games.\nStart with a card game.`,
        boards: [b('sol2', 0, SOL0), b('hearts', 70, { crop: [0.02, 0.02, 0.96, 0.72] }), b('peaks', 100), b('crib', 100, { crop: [0.22, 0.19, 0.56, 0.51], inset: 0.03 })],
        copy: `${COUNT} free games on Zolvery, including Solitaire and Hearts. They run ${WHERE} and there are no ads.` },
      { id: 'solitaire', size: 'square', arrange: 'hero', head: 'Solitaire with no ads',
        boards: [b('sol2', 0, SOL0)],
        copy: `Classic Klondike Solitaire ${WHERE}. There's a daily deal too.` },
      { id: 'hearts', size: 'story', arrange: 'hero', head: 'Keep away from the queen of spades', sub: 'Invite friends with a link.',
        boards: [b('hearts', 70)],
        copy: 'Play Hearts on Zolvery. Dodge the hearts and the queen of spades, or try to take them all.' },
      { id: 'more', size: 'portrait', arrange: 'rows', head: 'Two more card games to try',
        boards: [b('eights', 75, { line: 'Match the suit or rank. Eights are wild.' }), b('carry', 30, { crop: [0, 0.26, 1, 0.74], line: 'Each trick is worth the card that won the one before.' })],
        copy: 'If you\'ve had enough solitaire for today, try Crazy Eights or Carryover. Both are free on Zolvery.' },
    ],
  },
};

export const videos = {}, stills = {};
for (const [theme, { dir, ads, shots, ...rest }] of Object.entries(themes)) {
  videos[`${dir}/${dir}-trailer`] = () => ({ theme, ...rest, scenes: shots, end: { head: `${COUNT} free games` } });
  for (const a of ads) stills[`${dir}/${dir}-${a.id}-${SIZES[a.size].join('x')}`] = () => ad(theme, a);
}
