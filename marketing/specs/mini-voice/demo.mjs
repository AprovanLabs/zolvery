// Hands-free trailer: four mini mode games played by voice on a desktop.
import { spoken, voiceVideo, voiceStill } from '../../compose/index.mjs';

// The desk fills the panel edge to edge.
const scene = (take, head, o) => spoken(take, head, { from: 's0-6', cover: true, radius: 0, bare: true, zoom: 0.015, marks: 1.15, ...o });
const demo = () => voiceVideo({
  music: 'workbench',
  caption: 'A prototype of playing Zolvery mini games out loud from your desktop.',
  look: { size: 84, pad: 0 },
  scenes: [
    scene('mini-ur', 'Take a turn out loud\nfrom your desktop', { to: 'm1+48' }),
    scene('mini-carryover', 'Ask for the cheapest\ncard that wins', { to: 'm0+43' }),
    scene('mini-dice', 'Keep your ones,\nthen bank your points', { enter: 'up', to: 'm1+38' }),
    scene('mini-chess', 'It asks which knight\nyou meant', { enter: 'zoom', to: 'm1+52' }),
  ],
});
export const videos = { 'mini-demo': demo };
export const stills = { 'mini-demo-still': () => voiceStill(demo(), [0, 'd1+22']) };
