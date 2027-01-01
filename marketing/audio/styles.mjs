// Music styles for the composer. Chords are semitones above the key plus a
// quality ("9m7"). Rhythms are note lengths in beats; a leading "-" rests.
// Add a style here to widen the variety of a full run.

const walk = (x, vel = 0.8) => {
  const r = x.root(36), n = x.next(36);
  [r, r + x.c.iv[1], r + 7, n + (n > r ? -1 : 1)].forEach((p, i) => x.note('bass', i, p > 55 ? p - 12 : p, vel * (i % 2 ? 0.85 : 1), { dur: 0.85 }));
};
const fifth = (r) => (r + 7 > 52 ? r - 5 : r + 7);

export const STYLES = {
  caravan: {
    title: 'Caravan', about: 'Zither and recorder over hand drums',
    bpm: [100, 108], scale: 'dorian', keys: [2, 4, 9], range: 69, wet: 0.2,
    progs: ['0m 10 0m 5 0m 3 10 7m', '0m 5 0m 10 3 10 5 7m', '0m 3 5 0m 10 5 0m 7m'], home: '0m', lead_in: '7',
    rhythms: ['1 0.5 0.5 1 1', '1.5 0.5 1 1', '0.5 0.5 1 0.5 0.5 1', '1 1 1.5 0.5'], cadence: '1 1 2', rest: '1 1 1.5 -0.5',
    lead: ['recorder', 0.85], alt: ['zither', 0.9, { ring: true }], comp: 'zither', kick: 'frame',
    bar(x) {
      const r = x.root(38);
      x.arp('zither', [0, 2, 1, 3, 2, 4, 3, 2], 55, 0.42, { pan: -0.35 });
      x.chord('pad', 0, x.v(55, 2), 0.35, { dur: 3.8, att: 0.3, rel: 0.4, pan: 0.3 });
      x.note('bass', 0, r, 0.9, { dur: 1.3 }); x.note('bass', 1.5, r, 0.6, { dur: 0.5 }); x.note('bass', 2, fifth(r), 0.7, { dur: 1.2 });
      x.pat('frame', 'X..x....', 0.55); x.pat('frameS', '..x...x.', 0.3, 0.3); x.pat('frameS', '.......o', 0.3, 0.3);
      x.pat('shaker', 'oxoxoxox', 0.1, -0.4);
      if (x.k % 2) x.pat('bongoL', '......xx', 0.22, 0.4);
    },
    end: (s, b, e) => s.chord('zither', b, e.v(60, 5), 0.4, { spread: 0.05 }),
  },
  marbles: {
    title: 'Marbles', about: 'Bouncy marimba with plucked strings and claps',
    bpm: [114, 122], swing: 0.03, wet: 0.13, range: 72,
    progs: ['0 9m 5 7 0 4m 5 7:7', '0 7 9m 5 0 7 5 7:7', '5 0 7 9m 5 0 2m7 7:7'],
    rhythms: ['0.5 0.75 0.25 0.5 1 -0.5 0.5', '0.5 0.5 0.5 1 -0.5 0.5 0.5', '1 0.5 0.5 -0.5 0.5 1', '0.75 0.75 0.5 1 1'], cadence: '0.5 0.5 1 1 1', rest: '1.5 0.5 1 -1',
    lead: ['marimba', 0.95, { ring: true }], double: ['vln', 0.28, { ring: true, tr: -12, pan: 0.3 }], comp: 'marimba',
    bar(x) {
      const r = x.root(36);
      x.arp('marimba', [0, 2, 1, 3, 2, 1, 3, 2], 55, 0.4, { pan: -0.35 });
      x.note('bass', 0, r, 1, { dur: 1.2 }); x.note('bass', 1.5, fifth(r), 0.6, { dur: 0.4 }); x.note('bass', 2, r, 0.8, { dur: 0.8 }); x.note('bass', 3, fifth(r), 0.7, { dur: 0.5 });
      for (const t of [0.5, 1.5, 2.5, 3.5]) x.chord('strum', t, x.v(62, 3), 0.2, { pan: 0.4, dur: 0.3, rel: 0.06 });
      x.pat('kick', 'X....x..', 0.5); x.pat('clap', '..x...x.', 0.22, 0.15); x.pat('shaker', 'oxoxoxox', 0.14, -0.4);
      if (x.k % 4 === 3) x.pat('bongoH', '............xxoo', 0.25, 0.4); else x.pat('bongoL', '.......o......o.', 0.3, 0.45);
    },
    end: (s, b, e) => s.hit('clap', b, 0.2),
  },
  tiptoe: {
    title: 'Tiptoe', about: 'Sneaky bassoon and pizzicato strings',
    bpm: [104, 112], scale: 'minor', swing: 0.08, wet: 0.16, range: 60, keys: [0, 2, 4, 7, 9],
    progs: ['0m 0m 5m 7:7 0m 8 5m 7:7', '0m 5m 0m 7:7 8 5m 0m 7:7', '0m 10 8 7:7 0m 5m 8 7:7'], home: '0m',
    rhythms: ['0.5 -0.5 0.5 -0.5 0.5 0.5 0.5 -0.5', '0.5 0.5 0.5 -0.5 0.5 -0.5 0.5 -0.5', '1 0.5 -0.5 0.5 0.5 1'], cadence: '0.5 -0.5 0.5 -0.5 1 1', rest: '0.5 -0.5 0.5 -0.5 1 -1',
    lead: ['bassoon', 1.0, { ring: true }], alt: ['clar', 0.7, { ring: true, tr: 12 }], comp: 'vln', kick: 'frame',
    bar(x) {
      const r = x.root(38);
      x.note('bass', 0, r, 0.9, { dur: 0.7 }); x.note('bass', 2, fifth(r), 0.8, { dur: 0.7 });
      x.note('cello', 0, x.root(45), 0.7, { pan: -0.2 });
      x.chord('vln', 1, x.v(62, 3), 0.4, { pan: 0.3 }); x.chord('vln', 3, x.v(62, 3), 0.4, { pan: 0.3 });
      if (x.k % 2) x.chord('vln', 3.5, x.v(62, 3), 0.22, { pan: 0.3 });
      x.pat('frame', 'x...x...', 0.38); x.pat('wood', '..x...x.', 0.12, 0.35); x.pat('shaker', '.x.x.x.x', 0.1, -0.4);
    },
    end: (s, b, e) => { s.note('cello', b, e.root(40), 0.9); s.note('flute', b + 0.5, e.top + 24, 0.3); },
  },
  gameDay: {
    title: 'Game day', about: 'Driving cajon, strummed strings, and trumpet stabs',
    bpm: [120, 125], wet: 0.11, range: 67, keys: [0, 2, 5, 7, 10],
    progs: ['0 5 9m 7 0 5 7 7', '0 10 5 0 0 10 5 7', '9m 5 0 7 9m 5 7 7'],
    rhythms: ['0.75 0.75 0.5 -0.5 0.5 1', '0.5 0.5 0.5 0.5 1 -1', '1 -0.5 0.5 0.5 0.5 1', '0.75 0.75 1.5 0.5 0.5'], cadence: '0.5 0.5 0.5 0.5 2', rest: '0.75 0.75 1 -1.5',
    lead: ['trumpet', 0.55, { ring: true }], alt: ['marimba', 1, { ring: true, tr: 12 }], comp: 'strum',
    bar(x) {
      const r = x.root(36);
      [0, 0.75, 1.5, 2, 2.75, 3.5].forEach((t, i) => x.note('bass', t, i === 4 ? fifth(r) : r, i % 3 ? 0.7 : 1, { dur: 0.45 }));
      for (const t of [0, 0.75, 1.5, 2.5, 3, 3.5]) x.chord('strum', t, x.v(57, 4), 0.3, { pan: -0.35, dur: 0.4, rel: 0.08, spread: 0.01 });
      x.arp('vln', [0, 1, 2, 1, 0, 1, 2, 3], 64, 0.25, { pan: 0.4 });
      x.pat('kick', 'X..xX...', 0.6); x.pat('slap', '..x...x.', 0.35); x.pat('clap', '..x...x.', 0.2, 0.2);
      x.pat('tamb', '.x.x.x.x', 0.1, -0.4); x.pat('ghost', '...o.o.o...o.o.o', 0.2, 0.1);
      if (x.k % 2) x.pat('conga', '...........x.xxx', 0.25, 0.4);
    },
    end: (s, b, e) => { s.chord('trumpet', b, e.v(64, 3), 0.35); s.hit('clap', b, 0.25); },
  },
  cardTable: {
    title: 'Card table', about: 'Swinging upright piano, vibes, and walking bass',
    bpm: [112, 120], swing: 0.15, wet: 0.15, range: 70, keys: [0, 3, 5, 7, 10],
    progs: ['0:6 9m7 2m7 7:7 4m7 9:7 2m7 7:7', '0M7 0:6 5M7 5:6 2m7 7:7 0:6 7:7', '2m7 7:7 0M7 9m7 2m7 7:7 4m7 9:7'], home: '0:6',
    rhythms: ['-0.5 0.5 0.5 0.5 1 1', '0.5 0.5 1 -0.5 0.5 1', '1 0.5 0.5 0.5 0.5 1', '1.5 0.5 0.5 0.5 1'], cadence: '0.5 0.5 0.5 0.5 2', rest: '0.5 0.5 2 -1',
    lead: ['vibes', 0.85, { gate: 1.2, rel: 0.25 }], alt: ['clar', 0.65, { ring: true }], comp: 'piano',
    bar(x) {
      walk(x, 0.95);
      const v = x.v(55, 4);
      x.chord('piano', 0, v, 0.32, { dur: 0.8, pan: -0.3 }); x.chord('piano', x.k % 2 ? 2.5 : 1.5, v, 0.28, { dur: 0.6, pan: -0.3 });
      if (x.k % 2 === 0) x.chord('piano', 3.5, x.v(55, 3), 0.2, { dur: 0.4, pan: -0.3 });
      x.pat('kick', 'x...o...', 0.4); x.pat('ghost', '..X...X.', 0.28, 0.15); x.pat('shaker', 'x.xxx.xx', 0.11, 0.4);
      x.pat('wood', '..o...o.', 0.1, -0.3);
    },
    end: (s, b, e) => s.chord('vibes', b, e.v(62, 4), 0.35, { spread: 0.04 }),
  },
  postcard: {
    title: 'Postcard', about: 'Bossa-style fingerpicking, flute, and claves',
    bpm: [104, 112], wet: 0.17, range: 74, keys: [0, 2, 5, 7],
    progs: ['0M7 0M7 2:9 2:9 2m7 7:9 0M7 7:7', '5M7 4m7 2m7 0M7 5M7 4m7 2m7 7:7', '0M7 2:9 2m7 7:9 4m7 9:7 2m7 7:7'], home: '0M7',
    rhythms: ['1.5 1 1.5', '1 0.5 1 1.5', '-0.5 1 1 1.5', '2 0.5 1.5'], cadence: '1.5 1 1.5', rest: '1 2 -1',
    lead: ['fluteLong', 0.8, { gate: 0.92 }], alt: ['vibes', 0.8, { gate: 1.3, rel: 0.3 }], comp: 'strum',
    bar(x) {
      const r = x.root(38);
      x.note('bass', 0, r, 0.9, { dur: 1.3 }); x.note('bass', 1.5, fifth(r), 0.55, { dur: 0.4 }); x.note('bass', 2, fifth(r), 0.8, { dur: 1.3 }); x.note('bass', 3.5, r, 0.5, { dur: 0.4 });
      for (const t of x.k % 2 ? [0.5, 1.5, 2.5, 3.5] : [0, 1, 2.5, 3.5]) x.chord('strum', t, x.v(57, 4), 0.3, { pan: -0.3, dur: 0.7, rel: 0.15, spread: 0.015 });
      x.pat('claves', x.k % 2 ? '..x..x..' : 'x..x..x.', 0.12, 0.35);
      x.pat('kick', 'x..ox..o', 0.4); x.pat('shaker', 'xooxxooxxooxxoox', 0.08, -0.4);
    },
  },
  porch: {
    title: 'Porch', about: 'Easy fingerpicked strings and kalimba',
    bpm: [96, 104], swing: 0.08, wet: 0.17, range: 72, scale: 'penta',
    progs: ['0 9m7 5 7 0 4m7 2m7 7', '5 0 7 9m 5 0 7 7', '0 5 9m 7 0 5 2m7 7'],
    rhythms: ['1 0.5 0.5 0.5 1 -0.5', '1 0.5 0.5 1.5 -0.5', '1.5 0.5 1 1'], cadence: '1 1 2', rest: '2 -1 0.5 0.5',
    lead: ['kalimba', 0.9, { ring: true }], double: ['harp', 0.28, { ring: true, tr: -12, pan: 0.25 }], comp: 'strum',
    bar(x) {
      const r = x.root(38), low = x.root(50), v = x.v(57, 4);
      [low, v[1], v[2], v[3], low + 7, v[1], v[2], v[3]].forEach((n, j) => x.note('strum', j / 2, n, j % 4 ? 0.36 : 0.55, { pan: -0.35, dur: 1.5, rel: 0.2 }));
      x.note('bass', 0, r, 0.95, { dur: 1.4 }); x.note('bass', 1.5, r, 0.5, { dur: 0.4 }); x.note('bass', 2.5, fifth(r), 0.7, { dur: 1 });
      x.pat('kick', 'x....x..', 0.48); x.pat('slap', '..x...x.', 0.25, 0.1); x.pat('shaker', 'oxoxoxox', 0.11, 0.4);
    },
  },
  waltz: {
    title: 'Parlor waltz', about: 'A light 3/4 waltz on harp, piano, and clarinet',
    bpm: [112, 124], meter: 3, wet: 0.2, range: 67,
    progs: ['0 5 0 7 9m 5 2m 7:7', '0 9m 5 7 0 4m 5 7:7', '0 0 5 5 2m 7 0 7:7'],
    rhythms: ['2 1', '1 1 1', '1.5 0.5 1'], cadence: '1 2', rest: '2.5 -0.5',
    lead: ['clarLong', 0.85], alt: ['piano', 0.9, { tr: 12, gate: 1.2, rel: 0.3 }], comp: 'harp', kick: 'frame',
    bar(x) {
      x.note('bass', 0, x.root(38), 0.9, { dur: 1 });
      x.chord('piano', 1, x.v(57, 3), 0.25, { dur: 0.6, pan: -0.25 }); x.chord('piano', 2, x.v(57, 3), 0.22, { dur: 0.6, pan: -0.25 });
      x.arp('harp', [0, 1, 2, 3, 2, 1], 60, 0.3, { pan: 0.35 });
      x.pat('frame', 'x.....', 0.3); x.pat('shaker', '..x.x.', 0.08, -0.4);
    },
  },
};
