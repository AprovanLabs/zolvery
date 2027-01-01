// Boards on their own, for the Google Play feature graphic. The screens come from ../store-lineup.
import { open, makes, type Cap, type Capture } from 'kit';
import { kickoff } from '../launch/takes';
import { HOCKEY, RIVER, RIVER_AT, midgame } from '../store-lineup/scenes';

const boards: Record<string, () => Promise<Cap>> = {
  async ur() {
    const { open: o } = await midgame('royal-game-of-ur', { seed: 9, level: 'easy' }, 73);
    const c = await open('royal-game-of-ur', { ...o, w: 560, h: 640, dpr: 2, css: '.z-auto{visibility:hidden}' });
    await c.freeze(); await c.skip(1500);
    await c.around(['.u-board', '.z-dice-row'], 22);
    return c;
  },
  async slybrook() {
    const { open: o, next } = await midgame('slybrook', RIVER, RIVER_AT);
    const c = await open('slybrook', { ...o, w: 440, h: 760, dpr: 2 });
    await c.freeze(); await c.skip(800, 100);
    await c.move(next);
    await c.skip(2000, 100);
    await c.fit('.sb-valley', 4);
    return c;
  },
  async hockey() {
    const { c, found } = await kickoff('hockey', HOCKEY);
    await c.skip(found.lead * 1000 - 500, 33);
    await c.fit('.z-arena-svg', 12);
    return c;
  },
};

export const takes: Record<string, Capture> = {
  'play-boards': makes(Object.keys(boards).map((k) => `play-board-${k}`), async () => {
    for (const [k, make] of Object.entries(boards)) {
      const c = await make();
      await c.still(`play-board-${k}`);
      await c.close();
    }
  }),
};
