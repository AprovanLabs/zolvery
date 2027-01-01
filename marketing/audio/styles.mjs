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
  orchard: {
    title: 'Orchard', about: 'Folk harp and staccato flute over a light frame drum',
    bpm: [100, 110], wet: 0.2, range: 72, keys: [0, 2, 5, 7, 9],
    progs: ['0 7 5 0 9m 5 7 7', '0 5 0 7 0 5 2m 7', '9m 7 5 7 0 5 0 7'],
    rhythms: ['1 0.5 0.5 1 1', '0.5 0.5 1 0.5 0.5 1', '1.5 0.5 1 1', '1 1 0.5 0.5 1'], cadence: '1 0.5 0.5 2', rest: '1 1 1 -1',
    lead: ['flute', 0.8, { ring: true }], alt: ['recorder', 0.75], comp: 'harp', kick: 'frame',
    bar(x) {
      const r = x.root(38);
      x.arp('harp', [0, 2, 3, 4, 3, 2, 1, 2], 50, 0.45, { pan: -0.35 });
      x.note('bass', 0, r, 0.85, { dur: 1.6 }); x.note('bass', 2, fifth(r), 0.65, { dur: 1.2 });
      if (x.full) x.chord('pad', 0, x.v(57, 2), 0.25, { dur: 3.8, att: 0.4, rel: 0.4, pan: 0.3 });
      x.pat('frame', 'x..o.x..', 0.35); x.pat('frameS', '....x..o', 0.22, 0.3); x.pat('shaker', '.o.x.o.x', 0.08, 0.4);
    },
    end: (s, b, e) => s.chord('harp', b, e.v(62, 5), 0.35, { spread: 0.06 }),
  },
  lantern: {
    title: 'Lantern', about: 'Slow-burning vibes and soft piano for thinking',
    bpm: [100, 105], swing: 0.1, wet: 0.22, range: 67, scale: 'dorian', keys: [0, 2, 4, 5, 7],
    progs: ['0m7 5:9 0m7 5:9 3M7 10 5 7m7', '0m7 3M7 5 0m7 10 5 3M7 7m7', '0m7 10 3M7 5 0m7 10 5 7m7'], home: '0m7', lead_in: '7m7',
    rhythms: ['1.5 0.5 1 1', '-0.5 0.5 1 1.5 0.5', '1 1 1.5 0.5', '2 1 1'], cadence: '1 1 2', rest: '1.5 1.5 -1',
    lead: ['vibes', 0.85, { gate: 1.4, rel: 0.35 }], alt: ['kalimba', 0.8, { ring: true, tr: 12 }], comp: 'piano',
    bar(x) {
      const r = x.root(36);
      x.chord('piano', 0, x.v(53, 4), 0.3, { dur: 2.2, rel: 0.3, pan: -0.3, spread: 0.03 });
      x.chord('piano', 2.5, x.v(55, 3), 0.22, { dur: 1.2, rel: 0.3, pan: -0.3 });
      x.note('bass', 0, r, 0.95, { dur: 1.4 }); x.note('bass', 1.5, r, 0.55, { dur: 0.5 }); x.note('bass', 2.5, fifth(r), 0.7, { dur: 1.2 });
      x.pat('kick', 'x..o.x..', 0.45); x.pat('ghost', '..X...X.', 0.3, 0.1); x.pat('shaker', 'xoxoxoxo', 0.09, -0.4);
    },
    end: (s, b, e) => s.chord('vibes', b, e.v(62, 4), 0.3, { spread: 0.06 }),
  },
  clockwork: {
    title: 'Clockwork', about: 'Ticking marimba and pizzicato for puzzles',
    bpm: [105, 115], wet: 0.14, range: 67, scale: 'minor', keys: [0, 2, 4, 7, 9],
    progs: ['0m 8 3 10 0m 8 5m 7', '0m 5m 8 7 0m 3 8 7', '8 10 0m 0m 8 10 5m 7'], home: '0m', lead_in: '7',
    rhythms: ['0.5 0.5 0.5 -0.5 1 1', '1 0.5 0.5 -0.5 0.5 1', '0.75 0.75 0.5 1 1', '0.5 -0.5 0.5 0.5 1 1'], cadence: '0.5 0.5 1 2', rest: '1 0.5 0.5 1 -1',
    lead: ['clar', 0.8, { ring: true }], alt: ['vln', 0.9, { ring: true, tr: 12 }], comp: 'marimba',
    bar(x) {
      const r = x.root(38);
      x.arp('marimba', [0, 2, 1, 2, 0, 2, 3, 2], 55, 0.42, { pan: -0.35 });
      x.note('cello', 0, x.root(45), 0.6, { pan: 0.2 }); x.note('cello', 2.5, x.root(45) + 7, 0.45, { pan: 0.2 });
      x.note('bass', 0, r, 0.9, { dur: 1 }); x.note('bass', 1.5, r, 0.55, { dur: 0.4 }); x.note('bass', 2.5, fifth(r), 0.7, { dur: 1 });
      x.pat('kick', 'x..x.x..', 0.4); x.pat('wood', 'o.x.o.x.', 0.1, 0.4); x.pat('shaker', '.x.x.x.x', 0.09, -0.4);
    },
  },
  sundial: {
    title: 'Sundial', about: 'Kalimba patterns and upright piano',
    bpm: [100, 110], wet: 0.18, range: 67, scale: 'penta',
    progs: ['5M7 0 7 9m7 5M7 0 2m7 7', '0 4m7 5M7 0 9m7 5 2m7 7', '9m7 5M7 0 7 9m7 5M7 2m7 7'],
    rhythms: ['1 1 0.5 0.5 1', '1.5 1 1.5', '0.5 1 0.5 1 1', '1 0.5 1 0.5 1'], cadence: '1 1 2', rest: '1.5 1.5 -1',
    lead: ['piano', 0.95, { gate: 1.3, rel: 0.3, tr: 12 }], alt: ['marimba', 0.9, { ring: true, tr: 12 }], comp: 'piano',
    bar(x) {
      const r = x.root(38);
      x.arp('kalimba', [0, 3, 1, 4, 2, 3, 1, 4], 60, 0.4, { pan: -0.35 });
      x.chord('pad', 0, x.v(55, 2), 0.22, { dur: 3.8, att: 0.4, rel: 0.4, pan: 0.3 });
      x.note('bass', 0, r, 0.9, { dur: 1.4 }); x.note('bass', 1.5, fifth(r), 0.6, { dur: 1 }); x.note('bass', 3, r, 0.6, { dur: 0.8 });
      x.pat('kick', 'x..x..x.', 0.4); x.pat('ghost', '..x...x.', 0.25, 0.2); x.pat('shaker', 'oxoxoxox', 0.08, 0.4);
    },
  },
  heist: {
    title: 'Heist', about: 'Minor-key swing with walking bass and trumpet',
    bpm: [110, 120], swing: 0.15, wet: 0.15, range: 64, scale: 'mpenta', keys: [0, 2, 5, 7, 9],
    progs: ['0m7 0m7 5m7 5m7 0m7 8:7 7:7 7:7', '0m7 5m7 0m7 7:7 8M7 5m7 0m7 7:7', '0m7 3M7 5m7 7:7 0m7 10 8:7 7:7'], home: '0m7',
    rhythms: ['0.5 0.5 1 -1 0.5 0.5', '-0.5 0.5 0.5 0.5 1 1', '1 -0.5 0.5 1 1', '0.5 1 0.5 -0.5 0.5 1'], cadence: '0.5 0.5 1 2', rest: '0.5 0.5 1 -2',
    lead: ['trumpet', 0.55, { ring: true }], alt: ['vibes', 0.85, { gate: 1.2, rel: 0.25, tr: 12 }], comp: 'piano',
    bar(x) {
      walk(x, 1);
      const v = x.v(55, 4);
      x.chord('piano', 1.5, v, 0.32, { dur: 0.5, pan: -0.3 }); x.chord('piano', x.k % 2 ? 3 : 2.5, v, 0.28, { dur: 0.6, pan: -0.3 });
      x.pat('kick', 'x...x...', 0.4); x.pat('ghost', '..X...X.', 0.32, 0.15); x.pat('shaker', 'x.xxx.xx', 0.12, 0.4);
      if (x.k % 2) x.pat('bongoL', '......xx', 0.25, 0.4);
    },
    end: (s, b, e) => s.chord('vibes', b, e.v(62, 4), 0.35, { spread: 0.04 }),
  },
  regatta: {
    title: 'Regatta', about: 'Bright calypso marimba, congas, and strumming',
    bpm: [115, 125], wet: 0.13, range: 72, scale: 'penta',
    progs: ['0 5 7 0 0 5 7 7', '0 0 5 5 7 7 0 7', '0 9m 2m 7 0 9m 5 7'],
    rhythms: ['0.75 0.75 0.5 0.5 0.5 1', '0.5 0.75 0.75 1 1', '-0.5 0.5 0.5 0.5 0.75 0.75 0.5', '1 0.5 1 0.5 1'], cadence: '0.75 0.75 0.5 2', rest: '0.75 0.75 1.5 -1',
    lead: ['marimba', 1, { ring: true }], alt: ['flute', 0.75, { ring: true }], comp: 'marimba',
    bar(x) {
      const r = x.root(36);
      [[0, r, 1], [0.75, r, 0.6], [1.5, fifth(r), 0.8], [2, r, 0.9], [3, fifth(r), 0.75]].forEach(([t, n, v]) => x.note('bass', t, n, v, { dur: 0.6 }));
      for (const t of [0.5, 1.5, 2.5, 3.25, 3.5]) x.chord('strum', t, x.v(60, 3), 0.24, { pan: -0.4, dur: 0.3, rel: 0.06 });
      x.pat('kick', 'X..xX..x', 0.5); x.pat('conga', '..x..x.x', 0.3, 0.4); x.pat('bongoH', '.o.x...o.o.x.xoo', 0.22, 0.25);
      x.pat('shaker', 'xoxoxoxoxoxoxoxo', 0.1, -0.4);
    },
  },
  sprint: {
    title: 'Sprint', about: 'Quick plucked strings and cajon in a minor key',
    bpm: [120, 125], wet: 0.12, range: 67, scale: 'minor', keys: [0, 2, 4, 7, 9],
    progs: ['0m 8 3 10 0m 8 10 10', '0m 10 8 10 0m 5m 8 7', '8 10 0m 0m 8 10 7 7'], home: '0m', lead_in: '7',
    rhythms: ['0.75 0.75 0.5 0.5 0.5 1', '0.5 0.5 1 0.5 0.5 1', '1.5 0.5 1 1', '0.5 0.5 0.5 0.5 1.5 0.5'], cadence: '0.5 0.5 0.5 0.5 2', rest: '0.75 0.75 1.5 -1',
    lead: ['vln', 1, { ring: true, tr: 12 }], double: ['marimba', 0.45, { ring: true, pan: -0.2 }], alt: ['trumpet', 0.55, { ring: true }], comp: 'vln',
    bar(x) {
      const r = x.root(36);
      for (let j = 0; j < 8; j++) x.note('bass', j / 2, j === 6 ? fifth(r) : r, j % 2 ? 0.6 : 0.95, { dur: 0.4 });
      x.arp('cello', [0, 1, 2, 1, 0, 1, 2, 1], 48, 0.45, { pan: -0.35 });
      x.chord('pad', 0, x.v(57, 3), 0.3, { dur: 3.8, att: 0.15, rel: 0.3, pan: 0.3 });
      x.pat('kick', 'X.x.X.x.', 0.5); x.pat('slap', '..x...x.', 0.35); x.pat('clap', '..x...x.', 0.18, 0.2);
      x.pat('tamb', '.x.x.x.x', 0.1, -0.4); x.pat('ghost', '.o.o.o.o.o.o.ooo', 0.2, 0.1);
    },
    end: (s, b, e) => { s.note('cello', b, e.root(40), 0.9); s.hit('clap', b, 0.25); },
  },
  barn: {
    title: 'Barn dance', about: 'Boom-chick strumming, clarinet, and claps',
    bpm: [115, 125], wet: 0.12, range: 65, scale: 'mixo', keys: [0, 2, 5, 7, 9],
    progs: ['0 0 5 0 0 10 5 7', '0 10 5 0 0 10 5 7', '0 5 0 7 0 5 10 7'],
    rhythms: ['0.5 0.5 0.5 0.5 1 1', '1 0.5 0.5 0.5 0.5 1', '0.5 0.5 1 0.5 0.5 1', '1.5 0.5 0.5 0.5 1'], cadence: '0.5 0.5 0.5 0.5 2', rest: '0.5 0.5 2 -1',
    lead: ['clar', 0.9, { ring: true }], alt: ['marimba', 0.95, { ring: true, tr: 12 }], comp: 'strum',
    bar(x) {
      const r = x.root(36);
      [r, fifth(r), r, fifth(r)].forEach((n, i) => x.note('bass', i, n, i % 2 ? 0.75 : 1, { dur: 0.6 }));
      for (const t of [0.5, 1.5, 2.5, 3.5]) x.chord('strum', t, x.v(57, 4), 0.32, { pan: -0.35, dur: 0.35, rel: 0.08 });
      x.pat('kick', 'X...x...', 0.5); x.pat('clap', '..x...x.', 0.24, 0.2); x.pat('tamb', '.x.x.x.x', 0.09, 0.4);
      if (x.k % 4 === 3) x.pat('wood', '............xxxx', 0.12, -0.3);
    },
    end: (s, b) => s.hit('clap', b, 0.25),
  },
  parlor: {
    title: 'Parlor', about: 'Ragtime-flavored piano with clarinet',
    bpm: [110, 120], wet: 0.14, range: 67, keys: [0, 2, 5, 7, 10],
    progs: ['0 9:7 2:7 7:7 0 9:7 2:7 7:7', '0 0:7 5 5 0 9:7 2:7 7:7', '5 5 0 9:7 2:7 7:7 0 7:7'],
    rhythms: ['0.5 1 0.5 1 1', '0.5 0.75 0.75 1 1', '-0.5 0.5 1 0.5 1 0.5', '1 0.5 1 0.5 1'], cadence: '0.5 1 0.5 2', rest: '0.5 1 1.5 -1',
    lead: ['clar', 0.85, { ring: true }], alt: ['vibes', 0.85, { gate: 1, rel: 0.2, tr: 12 }], comp: 'piano',
    bar(x) {
      const r = x.root(36);
      [r, fifth(r), r, fifth(r)].forEach((n, i) => {
        x.note('bass', i, n, i % 2 ? 0.7 : 0.95, { dur: 0.5 });
        x.note('piano', i, n + 12, 0.35, { dur: 0.4, pan: -0.2 });
        x.chord('piano', i + 0.5, x.v(57, 3), 0.28, { dur: 0.35, pan: -0.25 });
      });
      x.pat('kick', 'x...x...', 0.42); x.pat('slap', '..x...x.', 0.25, 0.15); x.pat('wood', '...o...o', 0.12, 0.4);
    },
  },
  harbor: {
    title: 'Harbor', about: 'Rolling 6/8 jig on recorder and plucked strings',
    bpm: [105, 115], meter: 2, wet: 0.18, range: 67, scale: 'mixo', keys: [2, 5, 7, 9],
    progs: ['0 0 10 10 0 0 5 7 0 0 10 10 5 5 7 7', '0 5 0 7 0 5 10 7 0 5 0 7 5 10 7 7', '9m 7 9m 7 5 7 0 7 9m 7 9m 7 5 5 7 7'],
    rhythms: ['0.667 0.333 0.667 0.333', '0.333 0.333 0.334 0.667 0.333', '1 0.667 0.333', '0.333 0.333 0.334 0.333 0.333 0.334'], cadence: '0.667 0.333 1', rest: '1.5 -0.5',
    lead: ['recorder', 0.85], alt: ['flute', 0.8, { ring: true, tr: 12 }], comp: 'strum', kick: 'frame',
    bar(x) {
      const r = x.root(38);
      x.note('bass', 0, r, 0.95, { dur: 0.8 }); x.note('bass', 1, fifth(r), 0.7, { dur: 0.8 });
      x.arp('strum', [0, 2, 1, 3, 2, 1], 55, 0.42, { pan: -0.35, dur: 0.8 });
      x.pat('frame', 'X..x..', 0.45); x.pat('frameS', '..x..x', 0.28, 0.3); x.pat('shaker', 'xooxoo', 0.1, -0.4);
    },
  },
  bazaar: {
    title: 'Bazaar', about: 'Zither runs over a driving hand-drum groove',
    bpm: [110, 120], wet: 0.16, range: 67, scale: 'mpenta', keys: [2, 4, 7, 9],
    progs: ['0m 0m 10 0m 0m 3 10 7m', '0m 10 8 10 0m 10 8 7m', '0m 5m 0m 10 3 5m 0m 7m'], home: '0m', lead_in: '10',
    rhythms: ['0.5 0.5 0.5 0.5 1 1', '0.75 0.75 0.5 1 1', '1 0.5 0.5 0.5 0.5 1', '0.5 0.5 1 0.75 0.75 0.5'], cadence: '0.5 0.5 1 2', rest: '1 0.5 0.5 1 -1',
    lead: ['zither', 1, { ring: true, tr: 12 }], alt: ['fluteLong', 0.75, { tr: 12 }], comp: 'zither', kick: 'frame',
    bar(x) {
      const r = x.root(38);
      x.note('bass', 0, r, 1, { dur: 0.7 }); x.note('bass', 0.5, r, 0.6, { dur: 0.5 }); x.note('bass', 2, fifth(r), 0.8, { dur: 1 });
      x.arp('cello', [0, -1, 2, -1, 1, -1, 2, 1], 48, 0.5, { pan: -0.3 });
      x.chord('pad', 0, x.v(55, 2), 0.28, { dur: 3.8, att: 0.3, rel: 0.4, pan: 0.3 });
      x.pat('frame', 'Xx...x..', 0.55); x.pat('frameS', '..x..x.x', 0.32, 0.3); x.pat('tamb', '...o...o', 0.1, -0.4);
      x.pat('shaker', 'oxoxoxox', 0.1, -0.4);
    },
  },
  lullaby: {
    title: 'Music box', about: 'A gentle 3/4 tune on kalimba and harp',
    bpm: [105, 120], meter: 3, wet: 0.22, range: 72, scale: 'penta',
    progs: ['0 4m 5 0 9m 2m 5 7', '5 0 2m 9m 5 0 7 7', '0 7 9m 4m 5 0 2m 7'],
    rhythms: ['1 1 1', '2 1', '1 0.5 0.5 1', '1.5 0.5 1'], cadence: '1 2', rest: '2 -1',
    lead: ['kalimba', 0.95, { ring: true }], alt: ['vibes', 0.8, { gate: 1.3, rel: 0.3 }], comp: 'harp', kick: 'frame',
    bar(x) {
      x.note('bass', 0, x.root(38), 0.85, { dur: 1.5 });
      x.arp('harp', [0, 1, 2, 3, 4, 2], 52, 0.42, { pan: -0.35 });
      x.chord('pad', 0, x.v(57, 2), 0.22, { dur: 2.8, att: 0.3, rel: 0.4, pan: 0.3 });
      x.pat('frame', 'x.....', 0.32); x.pat('shaker', '..x.x.', 0.08, 0.4);
    },
  },
  picnic: {
    title: 'Picnic', about: 'Shuffling marimba, bassoon, and woodblock',
    bpm: [105, 115], swing: 0.14, wet: 0.14, range: 72,
    progs: ['0 5 0 7 9m 2m 5 7:7', '0 2m7 4m7 5 0 9m7 2m7 7:7', '5 4m 2m 0 5 4m 2m7 7:7'],
    rhythms: ['0.5 0.5 1 0.5 0.5 1', '1 0.5 0.5 1 -1', '0.5 0.5 0.5 0.5 1 1', '-0.5 0.5 1 0.5 0.5 1'], cadence: '0.5 0.5 1 2', rest: '1 1 1 -1',
    lead: ['marimba', 0.95, { ring: true }], alt: ['flute', 0.75, { ring: true }], comp: 'marimba',
    bar(x) {
      const r = x.root(36);
      x.note('bass', 0, r, 0.95, { dur: 0.8 }); x.note('bass', 2, fifth(r), 0.8, { dur: 0.8 }); x.note('bass', 3.5, x.next(36) - 1, 0.5, { dur: 0.4 });
      x.note('bassoon', 1, x.root(48) + 7, 0.5, { pan: -0.3 }); x.note('bassoon', 3, x.root(48) + x.c.iv[1], 0.5, { pan: -0.3 });
      x.chord('vln', 1, x.v(60, 3), 0.32, { pan: 0.35 }); x.chord('vln', 3, x.v(60, 3), 0.32, { pan: 0.35 });
      x.pat('kick', 'x...x...', 0.45); x.pat('wood', '..x...x.', 0.12, 0.4); x.pat('shaker', 'xoxoxoxo', 0.1, -0.4);
    },
  },
  study: {
    title: 'Study', about: 'Unhurried piano arpeggios under a clarinet',
    bpm: [100, 105], wet: 0.2, range: 64, keys: [0, 2, 3, 5, 7],
    progs: ['0 7 9m 4m 5 0 5 7', '9m 5 0 7 9m 5 2m 7', '0 4m 5 7 9m 4m 5 7'],
    rhythms: ['2 1 1', '1.5 0.5 2', '1 1 2', '1 0.5 0.5 2'], cadence: '1 1 2', rest: '3 -1',
    lead: ['clarLong', 0.85], alt: ['fluteLong', 0.75, { tr: 12 }], comp: 'piano',
    bar(x) {
      x.arp('piano', [0, 1, 2, 3, 4, 3, 2, 1], 50, 0.36, { pan: -0.3, dur: 1.5, rel: 0.3 });
      x.note('bass', 0, x.root(36), 0.9, { dur: 1.8 }); x.note('bass', 2.5, fifth(x.root(36)), 0.6, { dur: 1.2 });
      x.pat('kick', 'x....x..', 0.4); x.pat('ghost', '..X...X.', 0.26, 0.15); x.pat('shaker', '.x.x.x.x', 0.08, 0.4);
    },
  },
  rally: {
    title: 'Rally', about: 'Pounding piano chords, claps, and a trumpet line',
    bpm: [118, 124], wet: 0.12, range: 65, scale: 'mixo', keys: [0, 2, 5, 7, 10],
    progs: ['0 10 5 0 0 10 5 7', '0 5 10 5 0 5 7 7', '9m 7 5 7 9m 7 5 7'],
    rhythms: ['0.5 0.5 1 0.5 0.5 1', '1 0.5 0.5 1 -1', '0.75 0.75 0.5 1 1', '-0.5 0.5 0.5 0.5 1.5 0.5'], cadence: '0.5 0.5 1 2', rest: '0.5 0.5 1 -2',
    lead: ['trumpet', 0.55, { ring: true }], alt: ['marimba', 1, { ring: true, tr: 12 }], comp: 'piano',
    bar(x) {
      const r = x.root(36);
      for (let j = 0; j < 8; j++) x.note('bass', j / 2, j === 7 ? fifth(r) : r, j % 2 ? 0.6 : 0.95, { dur: 0.4 });
      for (const t of [0, 1, 1.5, 2.5, 3]) x.chord('piano', t, x.v(57, 4), 0.32, { pan: -0.3, dur: 0.4 });
      x.arp('marimba', [0, 2, 1, 2, 0, 2, 1, 3], 60, 0.3, { pan: 0.4 });
      x.pat('kick', 'X.x.X.x.', 0.55); x.pat('clap', '..x...x.', 0.26, 0.15); x.pat('slap', '..x...x.', 0.3);
      x.pat('tamb', 'oxoxoxox', 0.09, -0.4);
      if (x.k % 2) x.pat('conga', '............x.xx', 0.25, 0.4);
    },
    end: (s, b, e) => { s.chord('piano', b, e.v(57, 4), 0.4); s.hit('clap', b, 0.25); },
  },
  lounge: {
    title: 'Lounge', about: 'Easy vibes and offbeat piano over a light Latin groove',
    bpm: [108, 116], wet: 0.16, range: 67, keys: [0, 2, 5, 7, 10],
    progs: ['0M7 9m7 2m7 7:7 0M7 9m7 2m7 7:7', '2m7 7:7 0M7 9m7 2m7 7:7 0M7 9:7', '0:6 2:7 2m7 7:7 4m7 9:7 2m7 7:7'], home: '0:6',
    rhythms: ['0.75 0.75 0.5 1 -1', '-0.5 0.5 1 0.5 1 0.5', '1.5 0.5 1 1', '0.5 1 0.5 1 -1'], cadence: '0.75 0.75 0.5 2', rest: '0.5 1 0.5 -2',
    lead: ['vibes', 0.9, { gate: 1.2, rel: 0.25 }], alt: ['flute', 0.7, { ring: true, tr: 12 }], comp: 'piano',
    bar(x) {
      const r = x.root(36);
      [[0, r, 0.95], [1.5, fifth(r), 0.7], [2, fifth(r), 0.85], [3.5, r, 0.7]].forEach(([t, n, v]) => x.note('bass', t, n, v, { dur: 0.6 }));
      for (const t of [0.5, 1.5, 3]) x.chord('piano', t, x.v(57, 4), 0.28, { pan: -0.3, dur: 0.5 });
      x.pat('kick', 'x..ox..o', 0.42); x.pat('wood', 'x..x..x.', 0.1, 0.3); x.pat('shaker', 'xoxoxoxo', 0.1, -0.4);
      x.pat('bongoL', '......xx', 0.2, 0.4);
    },
    end: (s, b, e) => s.chord('vibes', b, e.v(62, 4), 0.35, { spread: 0.04 }),
  },
};

/** Styles grouped by how they feel. Single-game videos draw from the moods that suit their category. */
export const MOODS = {
  driving: ['rally', 'sprint', 'gameDay'],
  festive: ['marbles', 'regatta', 'barn'],
  playful: ['marbles', 'picnic', 'sundial'],
  lounge: ['cardTable', 'lounge', 'parlor', 'postcard'],
  sneaky: ['tiptoe', 'heist', 'clockwork'],
  thoughtful: ['clockwork', 'lantern', 'study', 'sundial'],
  gentle: ['porch', 'lullaby', 'orchard', 'study'],
  folk: ['harbor', 'orchard', 'waltz'],
  ancient: ['caravan', 'bazaar'],
  stately: ['waltz', 'parlor', 'clockwork', 'study'],
};
