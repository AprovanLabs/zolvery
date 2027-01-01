// Moving screens for the Google Play preview. Gameplay comes from the launch takes, shown
// inside the app's own screen.
import { app, inApp, sleep, FOUR, column, type Capture } from 'kit';
import { sport, takes as launch } from '../launch/takes';
import { FIRST, HOCKEY, TALL, player } from './screen';

const { person, ready, table, record, film, insideApp } = app;
const viewer = (name: string, o = {}) => player(name, { ...TALL, ...o });

const scenes: Record<string, () => Promise<any>> = {
  async catalog() {
    const p = await viewer('Maya', { clock: true, first: FIRST });
    await p.goto('/?all=1');
    await p.locator('a[href^="/play/"]').first().waitFor();
    await p.mouse.move(1, 1);
    await sleep(1500);
    const u = await film(p);
    await u.start('play-film-catalog');
    await u.rec(0.5);
    await u.scroll(620, 2.6);
    await u.rec(0.6);
    u.stop();
    await u.close();
  },

  async online() {
    const a = await viewer('Maya'), b = await person('Theo');
    const t = await table(a, b, 'four-in-a-row');
    // Start on Maya's turn, whoever moved first.
    const at = t.pages[0] === a ? 10 : 11;
    for (const m of FOUR.slice(0, at)) await t.move(['drop', m]);
    await a.goto(`/table/${t.id}`);
    await ready(a, 1500);
    await record(a, 'play-film-online', async (r) => {
      await sleep(600);
      for (const [i, m] of FOUR.slice(at, at + 3).entries()) {
        r.mark('m' + i);
        if (i % 2) await t.move(['drop', m]);
        else { await r.tap(column(a, m)); await a.mouse.move(1, 1); }
        r.sound('drop', 0.7);
        await sleep(1100);
      }
      await sleep(600);
    }, { slug: 'four-in-a-row', scale: TALL.dpr });
    await a.context().close(); await b.context().close();
  },
};

export const takes: Record<string, Capture> = {
  ...Object.fromEntries(Object.entries(scenes).map(([k, f]) => [`play-film-${k}`, inApp([`play-film-${k}`], f)])),
  ...insideApp('play-film-', () => viewer('Maya'), {
    ...launch,
    hockey: () => sport('hockey', 'hockey', { ...HOCKEY, seek: { ...HOCKEY.seek, lead: 3.2, close: 1 } }),
  }, ['ur', 'after', 'hockey', 'cabbage', 'sollong', 'party']),
};
