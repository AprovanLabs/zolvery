// The iPad trailer for other channels, played on a tablet that turns between sideways and upright.
// specs/ipad-store/scenes.ts records the screens. Times are seconds into a take, or its marks.
import { COUNT, clip, sceneTake } from '../../compose/index.mjs';

const HEAD = `${COUNT} free games on your iPad`;
const wide = (s) => sceneTake('ipad-mini', s), tall = (s) => sceneTake('ipad-mini-portrait', s);
const g = (take, beats, head, sub, o = {}) => ({ take, beats, head, sub, ...o });

// 120 bpm, so two beats make a second.
const scenes = [
  g(wide('clover'), 8, HEAD, 'Build one crossword with a friend in Cloverknot.', { from: 'go', to: 'go+4.6' }),
  g(wide('gull'), 7, 'March your army across rivers and mountains', 'Every match is played on a new map.', { from: 0.1, to: 'm2+0.6' }),
  g(tall('football'), 8, 'Draw up a play, then throw the pass', 'Sketch a route for each receiver.', { enter: 'turn', seg: [[0.3, 'snap', 1.1], ['throw-0.7', 'end+0.7']] }),
  g(tall('gems'), 7, 'Spell MAPLE to collect gems marked 5', 'A new puzzle every day.', { from: 's0', to: 's0+4.2' }),
  g(tall('mill'), 7, 'The river has to flow past the mill wheel', 'One route fits every clue.', { from: 0, to: 'end' }),
  g(tall('thorns'), 6, 'Stop the brambles before they spread', 'Lay one stone to save two flowers.', { from: 0, to: 'end' }),
  g(wide('crowd'), 7, 'Find the secret word in four picks', 'Each wrong pick counts the letters it shares.', { enter: 'turn', from: 's1+0.8', to: 's2' }),
  g(wide('orchard'), 7, 'Did the woods or the river come first?', 'Put what happened in this valley in order.', { seg: [[0.1, 'run'], ['e0', 'e0+0.7'], ['e1', 'e1+0.9'], ['e2', 'e2+0.9'], ['done', 'end']] }),
];

function trailer(w, h) {
  const last = g(wide('home'), 8, 'Hold it sideways or upright', 'Browse by category and pick a game.', { kicker: 'Zolvery on iPad', from: 0.2, to: 'turn+2.2', beside: clip(tall('gems'), [['s1', 's1+4']]) });
  return {
    w, h, layout: 'tablet', music: 'kitchen-table', transition: 'push', unit: 30, fit: true, taps: true, drags: true, stores: 'ios',
    caption: `Zolvery is on iPad now, with ${COUNT} free games and no ads. Hold it sideways or upright.`,
    scenes: [...scenes, last], end: { head: HEAD, sub: 'Free. No ads.' },
  };
}

export const videos = { trailer: () => trailer(1920, 1080), 'trailer-vertical': () => trailer(1080, 1920) };
