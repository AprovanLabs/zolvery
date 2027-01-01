// @ts-nocheck
// Takes for the hands-free trailer. Every move played is the one the model chose.
import { voiceTake } from 'kit';

const HIDE = '.z-board > .z-status,.z-bar{display:none!important}.z-board{row-gap:22px!important;justify-content:flex-start!important}';
const take = (name, slug, o) => voiceTake(name, slug, { countdown: 1.1, tempo: 1.1, lead: 0.5, after: 1.8, reply: false, pad: 14, ...o, open: { w: 460, h: 640, dpr: 2.5, ...o.open, css: HIDE + (o.open?.css ?? '') } });

export const takes = {
  'va-ur': take('va-ur', 'royal-game-of-ur', {
    open: { seed: 4, w: 480, css: '.ur{row-gap:26px!important}' }, at: 36, crop: ['.z-seats', '.u-board', '.z-dice-row'],
    say: [
      ["Grab that middle flower.", { expect: /rosette/, after: 1.25 }],
      ['Now knock that one off!', { expect: /Capture/, after: 2 }],
    ],
  }),
  'va-checkers': take('va-checkers', 'checkers', {
    open: { seed: 9 }, at: 6, crop: ['.c-board'],
    say: [
      ['Jump them.', { expect: 'ask', after: 1.15 }],
      ['The double jump.', { expect: /Double/, countdown: 0.9, after: 1.8 }],
    ],
  }),
  'va-cards': take('va-cards', 'carryover', {
    open: { seed: 34, w: 500, css: '.c-track,.c-table .z-text{display:none!important}.c-table{min-height:0!important;flex:none!important;padding-block:22px!important}' }, at: 7, crop: ['.z-seats', '.c-table', '.z-hand'], extra: 6,
    say: [
      ['Play my lowest card.', { expect: /4 of/, cancel: 'Wait, never mind.', countdown: 1.5, wait: 0.6, after: 0.6 }],
      ['My highest one instead.', { expect: /10 of/, after: 1.8 }],
    ],
  }),
  'va-dice': take('va-dice', 'liars-dice', {
    open: { seed: 16, css: '.l-controls,.l-acts{display:none!important}.liar{padding-inline:12px!important}' }, at: 6, crop: ['.z-seats', '.l-table', '.z-private'], extra: 30,
    say: [["You're totally bluffing.", { expect: /bluff/, after: 2.6 }]],
  }),
};
