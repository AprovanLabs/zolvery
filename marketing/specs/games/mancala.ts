import { video } from 'kit';
import { steady, type Step, type Game, aim } from './shared/steady';

const OPEN = { w: 440, h: 600, dpr: 2.5, css: '.z-board{gap:14px!important}.z-board > .z-status{display:none!important}' };

const G: Game = {
  crop: ['.z-seats', '.m-board'],
  pad: 10,
  mine: (c, m) => aim(c, `[data-at="${m.move[1]}"]`, m.last ? 0.8 : 0.3),
  gap: (m) => 0.9 + 0.08 * m.before.ring[m.move[1]] + (m.after.last.captured ? 0.4 : 0),
};
const { play, search } = steady(OPEN, G);
// A legal game that ends with a 12-stone capture, turning 13 to 19 into a 29 to 19 win.
const COMEBACK = [2, 0, 9, 10, 5, 10, 2, 11, 1, 7, 12, 0, 9, 3, 10, 9, 5, 4, 9, 0, 7, 1, 3, 11, 5, 7, 4, 0, 9, 5, 1, 12, 2];
const tag = (m: Step) => `${m.seat ? 'b' : 'a'}${m.before.ring[m.move[1]]}${m.after.last.again ? 'R' : m.after.last.captured ? 'X' + m.after.last.captured : ''}`;

export default video({
  hook: 'Drop stones one by one around the board',
  caption: 'Mancala is the name for a whole family of games played by sowing seeds or stones around a board.',
  takes: {
    a: play(27, 6, 3),
    b: play(29, 10, 3, { tail: 0.6 }),
    c: play(1, -3, 3, { choose: (_: any, __: number, k: number) => ['sow', COMEBACK[k]], gap: (m) => (m.last ? 1.8 : 0.8), tail: 0.3 }),
  },
  parts: [
    { take: 'a', from: 0.1, to: 'end', cap: 'End in your store and go again' },
    { take: 'b', from: 0.1, to: 'end', cap: 'End in an empty pit to capture' },
    { take: 'c', from: 0.1, to: 'end', cap: 'Capture 12 stones to win from behind' },
  ],
  find: {
    chain: (s) => search(s, 60, tag, (w) => (w[0].k >= 4 && !w[0].seat && w[0].after.last.again && w[1].after.last.again ? 1 : 0), 3),
    capture: (s) => search(s, 60, tag, (w) => (!w[0].seat && w[0].after.last.captured >= 6 ? w[0].after.last.captured + w[2].after.last.captured : 0), 3),
  },
});
