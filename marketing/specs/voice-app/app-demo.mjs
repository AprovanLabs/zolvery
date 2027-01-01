// Hands-free trailer: four games played by voice.
import { spoken, voiceVideo, voiceStill } from '../../compose/index.mjs';

const demo = () => voiceVideo({
  music: 'kitchen-table',
  caption: 'A prototype of playing Zolvery games out loud.',
  look: { size: 84 },
  scenes: [
    spoken('va-ur', 'Play a 4,500-year-old\ngame out loud', { from: 's0-6', to: 'm1+36' }),
    spoken('va-checkers', 'It asks which jump\nyou meant', { enter: 'up', seg: [['s0-6', 'm1'], ['m1', 'm1+10', 0.5], ['m1+10', 'm1+39']] }),
    spoken('va-cards', 'Say never mind\nto stop a move', { from: 's0-6', to: 'm1+26' }),
    spoken('va-dice', 'Call their bluff\nin your own words', { from: 's0-6', to: 'm0+58', enter: 'left', sfx: [['m0', 'roll', 0.9]] }),
  ],
});

export const videos = { 'app-demo': demo };
export const stills = { 'app-demo-still': () => voiceStill(demo(), [0, 'd0+24']) };
