// Written tracks. Each has a progression, a melody per bar, an arrangement, and a closing chord.
// A cut that ends mid-bar adds part of the dominant bar, or with cut: 'fade' stops the running bar.
import { midi } from './dsp.mjs';
import { Q, near, voice as voicing } from './theory.mjs';

const parse = (c) => { const [, r, q] = /^([A-G][#b]?)(.*)$/.exec(c); return { pc: midi(r + '4') % 12, iv: Q[q] }; };
const voice = (c, lo, k = 4) => voicing(parse(c), lo, k);
const root = (c, lo = 36) => near(parse(c).pc, lo);
const fifth = (r, hi = 52) => (r + 7 > hi ? r - 5 : r + 7);
const approach = (next, r, lo) => { const n = root(next, lo); return n > r ? n - 1 : n + 1; };

export const TRACKS = {
  // Building feel in C, 120 bpm: harp arpeggios, marimba and kalimba, clarinet later.
  workbench: {
    title: 'Workbench', bpm: 120, swing: 0.04, wet: 0.15,
    prog: 'C Am7 F G C Em F G7 Am F C G Dm7 G7 C G7'.split(' '), home: 'C',
    mel: [
      'E5 G5 C6:1 B5 G5:1 -', 'A5 C6 E6:1 C6 A5:1 -', 'F5 A5 C6:1 A5 G5 F5 -', 'D5 G5 B5:1.5 - G5 -',
      'E5 G5 C6:1 D6 E6:1 -', 'D6 B5 G5:1 E5 G5:1 -', 'A5:1 C6 A5 F5 A5 C6 -', 'B5:1 A5 G5 F5 D5:1 -',
      'C6:1.5 B5 A5:1 E5:1', 'F5:1 A5 C6:1.5 A5:1', 'G5:1 C6 E6:1.5 C6:1', 'D6:1.5 B5 G5:1 - -',
      'F5 A5 D6:1 C6 A5:1 -', 'G5 B5 D6:1 B5 G5 F5 -', 'E5 G5 C6:1 G5 E5:1 -', 'D5 F5 G5 B5 D6:1 - -',
    ],
    bar(s, b, c, i, next) {
      const r = root(c, 36), v = voice(c, 55, 5);
      [0, 2, 3, 4, 3, 2, 1, 3].forEach((k, j) => s.note('harp', b + j / 2, v[k], j % 2 ? 0.36 : 0.5, { pan: -0.35, dur: 1, rel: 0.2 }));
      s.note('bass', b, r, 1.0, { dur: 1.2 }); s.note('bass', b + 1.5, r + 7, 0.55, { dur: 0.4 });
      s.note('bass', b + 2.5, r, 0.75, { dur: 0.6 }); s.note('bass', b + 3.5, root(next, 36) + (root(next, 36) > r ? -2 : 2), 0.5, { dur: 0.4 });
      const up = voice(c, 62, 3);
      if (i >= 2) for (const t of [1, 2.5, 3.5]) s.chord('strum', b + t, up, 0.2, { pan: 0.4, dur: 0.35, rel: 0.08 });
      const lead = i >= 8 && i < 12 ? 'clar' : 'marimba';
      s.line(lead, b, this.mel[i], lead === 'clar' ? 0.6 : 0.9, { pan: 0.1, ring: true, tr: lead === 'clar' ? -12 : 0 });
      if (i >= 4) s.line('kalimba', b, this.mel[i], 0.4, { pan: 0.3, tr: -12, ring: true });
      if (i >= 12) s.line('vln', b, this.mel[i], 0.3, { pan: -0.2, tr: -12, ring: true });
      s.hit('kick', b, 0.5); s.hit('kick', b + 2.5, 0.38);
      if (i >= 2) { s.hit('slap', b + 1, 0.24, 0.1); s.hit('slap', b + 3, 0.26, 0.1); s.hit('ghost', b + 1.75, 0.1, 0.1); }
      for (let j = 0; j < 8; j++) s.hit('shaker', b + j / 2, j % 2 ? 0.14 : 0.08, -0.4);
      if (i % 4 === 3) { s.hit('bongoH', b + 3, 0.22, 0.4); s.hit('bongoL', b + 3.5, 0.26, 0.4); s.hit('bongoL', b + 3.75, 0.2, 0.4); }
    },
    end(s, b) {
      s.note('bass', b, 'C2', 1.1); s.chord('harp', b, ['C3', 'G3', 'C4', 'E4', 'G4', 'C5'], 0.5, { spread: 0.035 });
      s.chord('marimba', b, ['C5', 'E5', 'G5', 'C6'], 0.55, { spread: 0.03 }); s.chord('vln', b, ['C4', 'E4', 'G4'], 0.4);
      s.note('kalimba', b + 0.5, 'G5', 0.5); s.note('kalimba', b + 1, 'C6', 0.5); s.hit('kick', b, 0.5);
    },
  },
  // Bouncy marimba in F, 120 bpm.
  'kitchen-table': {
    title: 'Kitchen Table', bpm: 120, swing: 0.03, wet: 0.13,
    prog: 'F Dm Bb C7 F Am Gm7 C7 Bb C Am Dm Gm7 C7 F C7'.split(' '), home: 'F',
    mel: [
      'A5 C6:.75 A5:.25 G5 F5:1 - G5', 'A5:1 F5 D5 - E5 F5:.5 A5', 'Bb5 A5 G5 F5:1 - D5 F5', 'G5:1.5 E5 C5 - - -',
      'A5 C6:.75 A5:.25 G5 F5:1 - A5', 'C6:1 A5 E5 - A5 C6:.5 -', 'D6 C6 Bb5 G5:1 - A5 Bb5', 'C6:1 Bb5 G5 E5:1 - -',
      'D6:1.5 C6 Bb5:1 F5:1', 'E6:1.5 D6 C6:1 G5:1', 'C6:1 A5 C6 E6:1 C6:1', 'D6:1.5 A5 F5:1 - A5',
      'Bb5 - Bb5 A5 G5:1 D5:1', 'E5 G5 C6:1 Bb5:1 G5:1', 'A5:1 F5 G5 A5:1 C6:1', 'Bb5 G5 E5 G5 C5:1 - -',
    ],
    bar(s, b, c, i, next) {
      const v = voice(c, 53, 4), r = root(c, 36);
      [0, 2, 1, 3, 2, 1, 3, 2].forEach((k, j) => s.note('marimba', b + j / 2, v[k], j % 2 ? 0.32 : 0.45, { pan: -0.35 }));
      s.note('bass', b, r, 1.0, { dur: 1.2 }); s.note('bass', b + 1.5, r + 7, 0.6, { dur: 0.4 }); s.note('bass', b + 2, r + 12 > 52 ? r : r + 12, 0.8, { dur: 0.8 });
      s.note('bass', b + 3, r + 7, 0.7, { dur: 0.5 }); s.note('bass', b + 3.5, root(next, 36) + (root(next, 36) > r ? -1 : 2), 0.5, { dur: 0.4 });
      const up = voice(c, 62, 3);
      for (const t of [0.5, 1.5, 2.5, 3.5]) s.chord('strum', b + t, up, 0.2, { pan: 0.4, dur: 0.3, rel: 0.06 });
      s.line('marimba', b, this.mel[i], 0.95, { pan: 0.1, ring: true });
      if (i >= 4) s.line('vln', b, this.mel[i], 0.3, { pan: 0.3, tr: -12, ring: true });
      if (i >= 8 && i < 12) s.line('glock', b, this.mel[i], 0.12, { pan: -0.2, ring: true });
      s.hit('kick', b, 0.55); s.hit('kick', b + 2.5, 0.4); if (i % 2) s.hit('kick', b + 2, 0.3);
      s.hit('clap', b + 1, 0.22, 0.15); s.hit('clap', b + 3, 0.24, 0.15);
      for (let j = 0; j < 8; j++) s.hit('shaker', b + j / 2, j % 2 ? 0.16 : 0.09, -0.4);
      if (i % 4 === 3) { s.hit('bongoH', b + 3, 0.25, 0.4); s.hit('bongoH', b + 3.25, 0.2, 0.4); s.hit('bongoL', b + 3.5, 0.3, 0.4); s.hit('bongoL', b + 3.75, 0.25, 0.4); }
      else { s.hit('bongoL', b + 1.75, 0.16, 0.45); s.hit('bongoH', b + 3.5, 0.16, 0.45); }
    },
    end(s, b) {
      s.note('bass', b, 'F2', 1.1); s.chord('marimba', b, ['F3', 'C4', 'A4', 'C5', 'F5', 'A5'], 0.6, { spread: 0.03 });
      s.chord('strum', b, voice('F', 60, 4), 0.35, { spread: 0.02 }); s.chord('vln', b, ['F4', 'A4', 'C5'], 0.4);
      s.note('glock', b, 'F6', 0.15); s.hit('kick', b, 0.55); s.hit('clap', b, 0.2);
    },
  },
  // Tiptoeing pizzicato strings and clarinet in G, 108 bpm.
  'sneaky-goat': {
    title: 'Sneaky Goat', bpm: 108, swing: 0.1, wet: 0.16,
    prog: 'G Em Am7 D7 G Em C D7 C Cm G E7 Am7 D7 G D7'.split(' '), home: 'G',
    mel: [
      'D5 - G5 - B5 A5 G5 -', 'E5 - G5 - B5:1 - -', 'C6 B5 A5 - E5 - A5 -', 'F#5 A5 D6:1 - - C6 B5',
      'G5 - D5 - G5 A5 B5 -', 'G5 - E5 - B4:1 - D5', 'E5 G5 C6 - B5 - A5 -', 'F#5:1 A5 F#5 D5:1 - -',
      'E5:1 G5 E5 C6:1 - -', 'Eb5:1 G5 Eb5 C6:1 - -', 'B5 A5 G5 D5 B4:1 D5:1', 'E5 G#5 B5 D6 B5:1 - -',
      'C6 - A5 - E5 G5 A5 -', 'F#5 - A5 - C6 B5 A5 -', 'G5:1 B5 D6 B5:1 G5:1', 'A5 F#5 D5 F#5 A5:1 - -',
    ],
    bar(s, b, c, i, next) {
      const r = root(c, 38), v = voice(c, 60, 3), lo = voice(c, 48, 3);
      s.note('cello', b, r + 12 > 50 ? r : r + 12, 0.9, { pan: -0.2 }); s.note('bass', b, r, 0.8, { dur: 0.8 });
      s.note('bass', b + 2, r + 7 > 50 ? r - 5 : r + 7, 0.75, { dur: 0.8 });
      if (i % 2) s.note('bass', b + 3.5, root(next, 38) - 1, 0.5, { dur: 0.4 });
      s.chord('vln', b + 1, v, 0.4, { pan: 0.3 }); s.chord('vln', b + 3, v, 0.4, { pan: 0.3 });
      if (i % 2 === 0) s.chord('vln', b + 3.5, v, 0.22, { pan: 0.3 });
      s.note('cello', b + 1.5, lo[1], 0.4, { pan: -0.3 }); s.note('cello', b + 2.5, lo[2], 0.4, { pan: -0.3 });
      const lead = i < 4 ? 'vln' : 'clar';
      s.line(lead, b, this.mel[i], lead === 'vln' ? 1.0 : 0.6, { pan: -0.05, ring: true });
      if (i >= 8) s.line('vln', b, this.mel[i], 0.45, { pan: 0.2, tr: -12, ring: true });
      if (i >= 12) s.line('flute', b, this.mel[i], 0.25, { pan: 0.25, tr: 12, ring: true });
      s.hit('frame', b, 0.4); s.hit('frame', b + 2, 0.3);
      s.hit('wood', b + 1, 0.13, 0.35); s.hit('wood', b + 3, 0.13, 0.35);
      if (i % 2) s.hit('wood', b + 3.5, 0.09, 0.35);
      for (let j = 0; j < 4; j++) s.hit('shaker', b + j + 0.5, 0.1, -0.4);
    },
    end(s, b) {
      s.note('bass', b, 'G2', 1); s.note('cello', b, 'G2', 0.9);
      s.chord('vln', b, ['G4', 'B4', 'D5', 'G5'], 0.6); s.note('clar', b, 'G5', 0.6); s.note('flute', b + 0.5, 'G6', 0.3);
      s.chord('harp', b, ['G3', 'D4', 'G4', 'B4', 'D5'], 0.4, { spread: 0.03 }); s.hit('frame', b, 0.4); s.hit('wood', b + 0.5, 0.12);
    },
  },
  // Easygoing fingerpicked strings, kalimba and vibes in D, 100 bpm.
  'sunday-porch': {
    title: 'Sunday Porch', bpm: 100, swing: 0.08, wet: 0.17,
    prog: 'D Bm7 G A7 D F#m7 Em7 A7 G A F#m7 Bm7 Em7 A7 D A7'.split(' '), home: 'D',
    mel: [
      'F#5:1 A5 F#5 E5 D5:1 -', 'F#5:1 B5 A5 F#5:1.5 -', 'G5:1 B5 G5 E5 D5:1 -', 'E5:1 G5 E5 C#5:1.5 -',
      'F#5 A5 D6:1 C#6 A5:1 -', 'A5:1 F#5 A5 C#6:1.5 -', 'B5:1 G5 E5 G5:1 B5:1', 'A5:2 - - E5 F#5',
      'G5:1.5 B5 D6:1 B5:1', 'C#6:1.5 B5 A5:1 E5:1', 'A5:1.5 F#5 C#5:1 F#5:1', 'D5:1 F#5 A5 B5:1.5 -',
      'G5:1 B5:1 G5 E5:1 -', 'E5 G5 A5:1 C#6:1 A5:1', 'F#5:1 A5 F#5 D5:1.5 -', 'E5:1 G5:1 E5:1 - -',
    ],
    bar(s, b, c, i, next) {
      const r = root(c, 38), v = voice(c, 57, 4), low = root(c, 50);
      [[0, low], [0.5, v[1]], [1, v[2]], [1.5, v[3]], [2, low + 7], [2.5, v[1]], [3, v[2]], [3.5, v[3]]].forEach(([t, n], j) => s.note('strum', b + t, n, j % 4 === 0 ? 0.55 : 0.36, { pan: -0.35, dur: 1.5, rel: 0.2 }));
      s.note('bass', b, r, 0.95, { dur: 1.4 }); s.note('bass', b + 1.5, r, 0.5, { dur: 0.4 }); s.note('bass', b + 2.5, r + 7 > 52 ? r - 5 : r + 7, 0.7, { dur: 1 });
      s.chord('vibes', b, voice(c, 62, 3), 0.22, { pan: 0.35, dur: 1.5, rel: 0.4 });
      s.chord('vibes', b + 2.5, voice(c, 62, 3), 0.16, { pan: 0.35, dur: 1, rel: 0.3 });
      s.line(i >= 8 && i < 12 ? 'vibes' : 'kalimba', b, this.mel[i], i >= 8 && i < 12 ? 0.7 : 0.85, { pan: 0.1, ring: true });
      if (i >= 12) s.line('vibes', b, this.mel[i], 0.3, { pan: 0.25, tr: -12, ring: true });
      if (i >= 4 && i < 8) s.line('harp', b, this.mel[i], 0.3, { pan: 0.2, tr: -12, ring: true });
      s.hit('kick', b, 0.5); s.hit('kick', b + 2.5, 0.38);
      s.hit('slap', b + 1, 0.25, 0.1); s.hit('slap', b + 3, 0.27, 0.1); s.hit('ghost', b + 1.75, 0.1, 0.1); s.hit('ghost', b + 3.75, 0.12, 0.1);
      for (let j = 0; j < 8; j++) s.hit('shaker', b + j / 2, j % 2 ? 0.12 : 0.07, 0.4);
      s.hit('conga', b + 3.5, 0.18, -0.4);
    },
    end(s, b) {
      s.note('bass', b, 'D2', 1); s.chord('strum', b, ['D3', 'A3', 'D4', 'F#4', 'A4', 'D5'], 0.5, { spread: 0.025 });
      s.chord('vibes', b, ['F#4', 'A4', 'D5'], 0.35); s.chord('kalimba', b, ['A5', 'D6'], 0.6, { spread: 0.08 }); s.hit('kick', b, 0.5);
    },
  },
  // Driving cajon, congas and marimba in A minor, 124 bpm.
  'fast-break': {
    seed: 11, cut: 'fade', title: 'Fast Break', bpm: 124, swing: 0, wet: 0.11,
    prog: 'Am F C G Am F Dm E7'.split(' '), home: 'Am',
    mel: [
      'A5:.75 C6:.75 E6 D6 C6 A5 -', 'A5:.75 C6:.75 F6 E6 C6 A5 -', 'G5:.75 C6:.75 E6 D6 C6 G5 -', 'B5:.75 D6:.75 B5 G5:1 - E5',
      'A5 E5 A5 C6:.75 B5:.75 A5 E5', 'F5 A5 C6 F6:.75 E6:.75 C6 A5', 'D6:.75 A5:.75 F5 A5 D6 F6 -', 'E6:.75 B5:.75 G#5 E5 G#5 B5 D6',
    ],
    bar(s, b, c, i, next) {
      const r = root(c, 36), v = voice(c, 55, 4), up = voice(c, 62, 3);
      for (const [t, n, vel, d] of [[0, r, 1.05, 0.6], [0.75, r, 0.7, 0.4], [1.5, r + 12 > 55 ? r : r + 12, 0.8, 0.4], [2, r, 0.95, 0.6], [2.75, fifth(r), 0.7, 0.4], [3.5, approach(next, r, 36), 0.7, 0.4]]) s.note('bass', b + t, n, vel, { dur: d });
      for (const t of [0, 0.75, 1.5, 2.5, 3]) s.chord('marimba', b + t, v, 0.3, { pan: -0.35, spread: 0.005 });
      for (let j = 0; j < 8; j++) s.chord('strum', b + j / 2, up, j % 2 ? 0.2 : 0.13, { pan: 0.4, dur: 0.25, rel: 0.05, spread: 0.008 });
      s.line('marimba', b, this.mel[i], 1.0, { pan: 0.1, ring: true });
      s.line('vln', b, this.mel[i], 0.45, { pan: 0.25, tr: -12, ring: true });
      if (i >= 4) s.line('flute', b, this.mel[i], 0.3, { pan: -0.2, ring: true });
      s.hit('kick', b, 0.7); s.hit('kick', b + 1.5, 0.45); s.hit('kick', b + 2, 0.6); s.hit('kick', b + 2.75, 0.35);
      s.hit('clap', b + 1, 0.3, 0.1); s.hit('clap', b + 3, 0.32, 0.1); s.hit('slap', b + 1, 0.3); s.hit('slap', b + 3, 0.3);
      for (let j = 0; j < 16; j++) s.hit('shaker', b + j / 4, j % 2 ? 0.07 : 0.13, -0.4);
      s.hit('conga', b + 0.75, 0.25, 0.4); s.hit('conga', b + 2.5, 0.25, 0.4); s.hit('bongoH', b + 1.25, 0.2, -0.4);
      if (i % 2) { [3.25, 3.5, 3.75].forEach((t, k) => s.hit(k < 2 ? 'bongoH' : 'bongoL', b + t, 0.32, 0.3)); } else s.hit('bongoL', b + 3.5, 0.25, -0.3);
    },
    end(s, b) {
      s.note('bass', b, 'A1', 1.1); s.note('bass', b, 'A2', 0.7);
      s.chord('marimba', b, ['A3', 'E4', 'A4', 'C5', 'E5', 'A5'], 0.65, { spread: 0.015 });
      s.chord('vln', b, ['A4', 'C5', 'E5'], 0.5); s.chord('strum', b, voice('Am', 57, 4), 0.4, { spread: 0.02 });
      s.hit('kick', b, 0.7); s.hit('clap', b, 0.3); s.hit('tamb', b, 0.15);
    },
  },
  // Unhurried upright piano and kalimba in E flat, 104 bpm.
  'morning-crossword': {
    seed: 11, cut: 'fade', title: 'Morning Crossword', bpm: 104, swing: 0.1, wet: 0.18,
    prog: 'EbM7 Cm7 AbM7 Bb7 EbM7 Gm7 Fm7 Bb7'.split(' '), home: 'EbM7',
    mel: [
      'G5:1 Bb5 D6 C6 Bb5:1 -', 'G5:1 Eb5 G5 Bb5:1.5 -', 'C6:1 Bb5 G5 Eb5 F5 G5:1', 'F5:1.5 D5 F5 Ab5:1 -',
      'Bb5:1 G5 Bb5 Eb6:1 D6 Bb5', 'D6:1 Bb5 G5 F5:1.5 -', 'Ab5:1 C6 Ab5 G5 F5:1 Eb5', 'D5:1 F5 Ab5 C6:1 Bb5:1',
    ],
    bar(s, b, c, i, next) {
      const r = root(c, 36), v = voice(c, 55, 4), low = root(c, 48);
      s.note('piano', b, low, 0.55, { pan: -0.2, dur: 3.5, rel: 0.3 });
      [[0.5, 0], [1, 1], [1.5, 2], [2, 3], [2.5, 2], [3, 1], [3.5, 2]].forEach(([t, k]) => s.note('piano', b + t, v[k], 0.36, { pan: -0.25, dur: 1.6, rel: 0.3 }));
      s.note('bass', b, r, 0.85, { dur: 1.8 }); s.note('bass', b + 2.5, fifth(r), 0.6, { dur: 1 });
      s.line(i >= 4 ? 'piano' : 'kalimba', b, this.mel[i], i >= 4 ? 0.85 : 0.9, { pan: 0.15, ring: true });
      if (i >= 4) s.line('kalimba', b, this.mel[i], 0.4, { pan: 0.3, ring: true });
      s.hit('kick', b, 0.38); s.hit('kick', b + 2.5, 0.28);
      s.hit('ghost', b + 1, 0.22, 0.1); s.hit('ghost', b + 3, 0.24, 0.1);
      for (let j = 0; j < 8; j++) s.hit('shaker', b + j / 2, j % 2 ? 0.1 : 0.05, 0.4);
      if (i % 2) s.hit('wood', b + 3.5, 0.08, -0.4);
    },
    end(s, b) {
      s.note('bass', b, 'Eb2', 0.9); s.chord('piano', b, ['Eb3', 'Bb3', 'G4', 'D5', 'G5'], 0.55, { spread: 0.04 });
      s.chord('kalimba', b, ['Bb5', 'Eb6'], 0.6, { spread: 0.12 }); s.hit('kick', b, 0.35);
    },
  },
  // Strummed strings, flute and tambourine in G, 120 bpm.
  'everybody-over': {
    seed: 11, cut: 'fade', title: 'Everybody Over', bpm: 120, swing: 0.04, wet: 0.13,
    prog: 'G D Em C G D C D7'.split(' '), home: 'G',
    mel: [
      'D6 - B5 D6 G6:1 D6 -', 'F#6 E6 D6 - A5:1 - -', 'E6 - D6 B5 G5:1 B5 -', 'C6 D6 E6:1 - - C6 D6',
      'B5 D6 G6 - F#6 G6 D6 -', 'A5 D6 F#6 - E6 D6 A5 -', 'G5 C6 E6 G6 E6:1 C6:1', 'D6 C6 A5 F#5 A5:1 - -',
    ],
    bar(s, b, c, i, next) {
      const r = root(c, 38), v = voice(c, 55, 5);
      for (const [t, vel, d] of [[0, 0.34, 0.9], [1, 0.26, 0.45], [1.5, 0.2, 0.9], [2.5, 0.22, 0.45], [3, 0.28, 0.45], [3.5, 0.2, 0.45]]) s.chord('strum', b + t, t % 1 ? [...v].reverse() : v, vel, { pan: -0.3, dur: d, rel: 0.08, spread: 0.014 });
      for (let j = 0; j < 4; j++) s.note('bass', b + j, [r, r, fifth(r), fifth(r)][j], j % 2 ? 0.7 : 0.95, { dur: 0.45 });
      s.note('bass', b + 3.5, approach(next, r, 38), 0.55, { dur: 0.4 });
      s.line('flute', b, this.mel[i], 0.7, { pan: 0.15, ring: true });
      s.line('marimba', b, this.mel[i], 0.6, { pan: 0.25, tr: -12, ring: true });
      if (i >= 4) s.line('glock', b, this.mel[i], 0.1, { pan: -0.1, ring: true });
      s.hit('kick', b, 0.6); s.hit('kick', b + 1.5, 0.35); s.hit('kick', b + 2, 0.55);
      s.hit('clap', b + 1, 0.32, -0.15); s.hit('clap', b + 3, 0.34, 0.15); s.hit('clap', b + 3.03, 0.15, -0.3);
      for (let j = 0; j < 8; j++) s.hit('tamb', b + j / 2, j % 2 ? 0.1 : 0.05, 0.45);
      s.hit('conga', b + 2.5, 0.25, -0.4); s.hit('conga', b + 3.5, 0.22, -0.4);
      if (i % 4 === 3) { s.hit('clap', b + 3.5, 0.25); s.hit('bongoH', b + 3.25, 0.25, 0.3); s.hit('bongoL', b + 3.75, 0.3, 0.3); }
    },
    end(s, b) {
      s.note('bass', b, 'G2', 1.1); s.chord('strum', b, ['G3', 'B3', 'D4', 'G4', 'B4', 'D5'], 0.5, { spread: 0.02 });
      s.note('flute', b, 'G6', 0.6); s.chord('marimba', b, ['G4', 'B4', 'D5', 'G5'], 0.6); s.hit('kick', b, 0.6); s.hit('clap', b, 0.3); s.hit('tamb', b, 0.15);
    },
  },
  // Folk harp, pizzicato cello and frame drum in D dorian, 108 bpm.
  'old-table': {
    seed: 11, cut: 'fade', title: 'Old Table', bpm: 108, swing: 0, wet: 0.2,
    prog: 'Dm C G Dm Dm F C A7'.split(' '), home: 'Dm',
    mel: [
      'D5:1 F5 A5:1 G5 F5 E5', 'E5:1 G5 E5 C5:1.5 -', 'D5:1 G5 B5:1 A5 G5 B5', 'A5:2.5 - F5 G5',
      'A5:1 D6 C6:1 A5 F5 A5', 'C6:1 A5 F5 A5:1.5 -', 'G5:1 E5 G5 C6:1 B5 G5', 'A5:1.5 G5 E5 C#5 E5:1',
    ],
    bar(s, b, c, i, next) {
      const r = root(c, 38), low = root(c, 48), v = voice(c, 57, 4);
      s.note('harp', b, low, 0.6, { pan: -0.3 }); s.note('harp', b + 2, low + 7, 0.45, { pan: -0.3 });
      [0, 1, 2, 3, 2, 1, 2, 3].forEach((k, j) => s.note('harp', b + j / 2, v[k], j % 2 ? 0.3 : 0.4, { pan: -0.35 + k * 0.1 }));
      s.note('cello', b, r + 12 > 52 ? r : r + 12, 0.9, { pan: 0.1 }); s.note('cello', b + 1.5, fifth(r, 52) + 12 > 57 ? fifth(r, 52) : fifth(r, 52) + 12, 0.55, { pan: 0.1 });
      s.note('cello', b + 3, r + 12 > 52 ? r : r + 12, 0.7, { pan: 0.1 });
      s.note('bass', b, r, 0.75, { dur: 1.5 }); s.note('bass', b + 3, r, 0.5, { dur: 0.8 });
      s.line('vln', b, this.mel[i], 1.0, { pan: 0.25, ring: true });
      s.line('harp', b, this.mel[i], 0.45, { pan: 0.2, ring: true });
      if (i >= 4) s.line('clar', b, this.mel[i], 0.4, { pan: 0.05, ring: true });
      s.hit('frame', b, 0.6); s.hit('frame', b + 1.5, 0.4); s.hit('frame', b + 3, 0.45);
      s.hit('wood', b + 1, 0.12, 0.4); s.hit('wood', b + 2.5, 0.1, 0.4); s.hit('wood', b + 3.5, 0.12, 0.4);
      for (let j = 0; j < 4; j++) s.hit('shaker', b + j + 0.5, 0.08, -0.4);
    },
    end(s, b) {
      s.note('bass', b, 'D2', 1); s.note('cello', b, 'D3', 0.9);
      s.chord('harp', b, ['D3', 'A3', 'D4', 'F4', 'A4', 'D5', 'E5'], 0.55, { spread: 0.05 });
      s.chord('vln', b, ['D5', 'A5'], 0.6); s.hit('frame', b, 0.55);
    },
  },
  // Swinging vibes, walking bass and piano in B flat, 116 bpm.
  'deal-me-in': {
    seed: 11, cut: 'fade', title: 'Deal Me In', bpm: 116, swing: 0.16, wet: 0.15,
    prog: 'Bb6 G7 Cm7 F7 Dm7 G7 Cm7 F7'.split(' '), home: 'Bb6',
    mel: [
      '- D5 F5 G5 A5 G5 F5 -', 'B4 D5 F5 G5:1 - F5 D5', 'Eb5:1 G5 Bb5 A5 G5 Eb5 -', 'C5 Eb5 F5 A5:1.5 - -',
      'A5:1 F5 D5 - C5 D5 F5', 'G5:1 B5 A5 G5 F5 D5 -', 'Eb5 G5 C6:1 Bb5 G5 Eb5 G5', 'F5:1 A5 G5 F5 Eb5 C5 A4',
    ],
    bar(s, b, c, i, next) {
      const r = root(c, 36), { iv } = parse(c), v = voice(c, 58, 4);
      [r, r + iv[1], r + 7, approach(next, r, 36)].forEach((n, j) => s.note('bass', b + j, n, j % 2 ? 0.8 : 1.0, { dur: 0.85 }));
      const hits = i % 2 ? [1, 2.5] : [0, 1.5];
      for (const t of hits) s.chord('piano', b + t, v, 0.3, { pan: -0.35, dur: 0.6, rel: 0.12, spread: 0.006 });
      s.line('vibes', b, this.mel[i], 1.0, { pan: 0.2, hold: 0.3, rel: 0.25 });
      if (i >= 4) s.line('clar', b, this.mel[i], 0.4, { pan: 0.05, tr: 12, ring: true });
      s.hit('kick', b, 0.35); s.hit('kick', b + 2, 0.3);
      s.hit('ghost', b + 1, 0.3, 0.1); s.hit('ghost', b + 3, 0.32, 0.1); s.hit('clap', b + 1, 0.1, -0.2); s.hit('clap', b + 3, 0.1, -0.2);
      for (const t of [0, 1, 1.5, 2, 3, 3.5]) s.hit('shaker', b + t, t % 1 ? 0.09 : 0.15, 0.4);
    },
    end(s, b) {
      s.note('bass', b, 'Bb1', 1.1); s.chord('piano', b, ['Bb2', 'F3', 'D4', 'G4', 'C5'], 0.5, { spread: 0.02 });
      s.chord('vibes', b, ['D5', 'F5', 'G5', 'Bb5'], 0.7, { spread: 0.06 }); s.hit('kick', b, 0.35);
    },
  },
  // A piece that grows over 16 bars in D, 112 bpm: pizzicato and marimba, then strumming and cajon,
  // a lighter stretch for clarinet, and everyone back for the last four bars.
  'game-night': {
    seed: 5, title: 'Game Night', bpm: 112, swing: 0.06, wet: 0.14,
    prog: 'D Bm G A D Bm G A7 F#m Bm Em7 A7 D G Em7 A7'.split(' '), home: 'D',
    mel: [
      'F#5 A5 D6:1 C#6 A5:1 -', 'B5 D6 F#6:1 E6 D6:1 -', 'B5 D6 G6:1 F#6 E6 D6 -', 'C#6:1 E6 C#6 A5:1 - -',
      'F#5 A5 D6:1 E6 F#6:1 -', 'E6 D6 B5:1 A5 B5:1 -', 'G5 B5 D6:1 E6 D6 B5 -', 'A5:1 C#6 E6 G6:1 E6 -',
      'C#6:1.5 A5 F#5:1 A5:1', 'B5:1.5 D6 F#6:1.5 -', 'E6:1 D6 B5 G5:1 B5:1', 'C#6:1.5 B5 A5:1 - A5',
      'D6:1 F#6 E6 D6 A5:1 -', 'B5:1 D6 B5 G5 B5:1 -', 'E6 D6 B5 G5 B5:1 D6:1', 'C#6:1 E6:1 G6 E6 C#6 -',
    ],
    bar(s, b, c, i, next) {
      const r = root(c, 38), v = voice(c, 55, 5), up = voice(c, 62, 3);
      const light = i >= 8 && i < 12, full = (i >= 2 && i < 8) || i >= 12;
      [0, 2, 4, 2, 1, 3, 4, 3].forEach((k, j) => s.note(light ? 'harp' : 'vln', b + j / 2, v[k], j % 2 ? 0.3 : 0.42, { pan: -0.35 }));
      s.note('bass', b, r, 1.0, { dur: 1.2 });
      if (!light) s.note('bass', b + 1.5, fifth(r, 54), 0.6, { dur: 0.4 });
      s.note('bass', b + 2, light ? fifth(r, 54) : r, 0.8, { dur: 0.8 });
      s.note('bass', b + 3.5, approach(next, r, 38), 0.5, { dur: 0.4 });
      if (light) {
        s.line('clar', b, this.mel[i], 0.6, { pan: 0.1, tr: -12, ring: true });
        s.line('kalimba', b, this.mel[i], 0.35, { pan: 0.3, ring: true });
      } else {
        s.line('marimba', b, this.mel[i], 0.9, { pan: 0.1, ring: true });
        if (i >= 1) s.line('kalimba', b, this.mel[i], 0.35, { pan: 0.3, tr: -12, ring: true });
        if (i >= 12) s.line('flute', b, this.mel[i], 0.4, { pan: -0.1, ring: true });
      }
      if (full) for (const t of [0.5, 1.5, 2.5, 3, 3.5]) s.chord('strum', b + t, up, 0.2, { pan: 0.4, dur: 0.3, rel: 0.07 });
      s.hit('kick', b, light ? 0.35 : 0.5); s.hit('kick', b + 2.5, light ? 0.25 : 0.38);
      if (i >= 1) { s.hit('slap', b + 1, light ? 0.14 : 0.24, 0.1); s.hit('slap', b + 3, light ? 0.16 : 0.26, 0.1); }
      if (full) { s.hit('clap', b + 1, 0.14, -0.15); s.hit('clap', b + 3, 0.16, -0.15); s.hit('ghost', b + 1.75, 0.1, 0.1); }
      for (let j = 0; j < 8; j++) s.hit('shaker', b + j / 2, j % 2 ? 0.13 : 0.07, -0.4);
      if (i === 7 || i === 11 || i === 15) { s.hit('bongoH', b + 3, 0.24, 0.4); s.hit('bongoH', b + 3.25, 0.18, 0.4); s.hit('bongoL', b + 3.5, 0.28, 0.4); s.hit('bongoL', b + 3.75, 0.24, 0.4); }
      else if (full) s.hit('wood', b + 3.5, 0.1, 0.45);
    },
    end(s, b) {
      s.note('bass', b, 'D2', 1.1); s.chord('harp', b, ['D3', 'A3', 'D4', 'F#4', 'A4', 'D5'], 0.5, { spread: 0.035 });
      s.chord('marimba', b, ['D5', 'F#5', 'A5', 'D6'], 0.55, { spread: 0.03 }); s.chord('strum', b, voice('D', 55, 4), 0.3, { spread: 0.02 });
      s.note('kalimba', b + 0.5, 'A5', 0.5); s.note('kalimba', b + 1, 'D6', 0.5); s.hit('kick', b, 0.5);
    },
  },
};
