// The moments the iPad App Store set and the iPad posts show, played from the takes of each
// game's own video. store.mjs gives them their headlines and order.
import { scenes, sharedScene, takeScene, type Scene } from 'kit';
import { PLAYER } from '../store-lineup/scenes';
import football from '../games/american-football';
import orchard from '../games/before-the-orchard';
import thief from '../games/chalk-wake';
import clover from '../games/cloverknot';
import easel from '../games/from-the-easel';
import gems from '../games/gemcount';
import scramble from '../games/scrambleford';
import crowd from '../games/thin-crowd';
import thorns from '../games/thornstop';

const all: Record<string, Scene> = {
  football: takeScene('american-football', football.takes.a, { at: 1.7 }),
  clover: takeScene('cloverknot', clover.takes.a, { at: 2.6 }),
  easel: takeScene('from-the-easel', easel.takes.a, { at: 3.3 }),
  gems: takeScene('gemcount', gems.takes.main, { at: 's0+2.6' }),
  thorns: takeScene('thornstop', thorns.takes.a, { still: false }),
  orchard: takeScene('before-the-orchard', orchard.takes.b),
  thief: takeScene('chalk-wake', thief.takes.a, { at: 0.9, film: false }),
  crowd: takeScene('thin-crowd', crowd.takes.main, { at: 's1+4.4' }),
  scramble: takeScene('scrambleford', scramble.takes.b, { at: 'm0+0.3' }),
  shared: sharedScene('chinese-checkers', { seed: 5 }, ['Maya', 'Theo', 'Priya'], 40),
};

// The same moments on an iPad mini, where a game fills more of the screen, for the posts in specs/ipad.
const stills = (...names: string[]) => Object.fromEntries(names.map((k) => [k, { still: all[k].still }]));

export const takes = {
  ...scenes(all, PLAYER, ['ipad']),
  ...scenes(stills('clover', 'easel', 'shared'), PLAYER, ['ipad-mini']),
  ...scenes(stills('football', 'gems', 'crowd'), PLAYER, ['ipad-mini-portrait']),
};
