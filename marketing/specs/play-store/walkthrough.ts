// One visit to the app in real time, for the walkthrough demo: opening, browsing, playing,
// a turn with a friend, reporting and blocking, and deleting the account.
import { app, sim, inApp, sleep, FOUR, column, type Capture } from 'kit';
import { FIRST, TALL, player } from './screen';

const { person, ready, table, record, resume, splash } = app;
const PARTS = ['open', 'browse', 'play', 'online', 'report', 'block', 'delete'];

async function walkthrough() {
  // Players no other capture uses, so their tables and history stay out of this one.
  const who = 'Rosa', rival = 'Kai';
  const me = await player(who, { ...TALL, first: FIRST }), other = await person(rival);
  const btn = (name: string | RegExp) => me.getByRole('button', { name, exact: typeof name === 'string' });
  const link = (name: string | RegExp) => me.getByRole('link', { name, exact: typeof name === 'string' }).first();
  const game = me.frameLocator('iframe');
  const part = (name: string, act: (r: any) => Promise<void>, slug = '') => record(me, `play-demo-${name}`, act, { slug, scale: TALL.dpr });
  const down = async (l: any, to = 120) => (await l.boundingBox())!.y - to;

  // A game of Ur already under way, so the board is busy when she continues it.
  const S = sim('royal-game-of-ur'), o = { seed: 9, level: 'medium' };
  const played = await S.play(await S.start(o), undefined, 60);
  let at = 40;
  while (played.hist[at].turn[0] !== 0) at++;
  await resume(me, 'royal-game-of-ur', o, played.log.slice(0, at));

  await me.goto('/');
  await me.locator('a[href^="/play/"]').first().waitFor();
  await sleep(1200);
  const reveal = await splash(me);
  await part('open', async (r) => {
    await r.hold(1);
    await reveal();
    r.sound('tok', 0.6);
    await r.hold(2);
  });

  await part('browse', async (r) => {
    const board = link(/^Board \d+ games/);
    await r.scroll(await down(board, 260), 1.8);
    await r.hold(0.8);
    await r.press(board, 1.8);
    await r.scroll(500, 1.6);
    await r.hold(1);
    await r.press(link('Games'), 1);
    await r.press(btn('Search'), 0.8);
    await r.type('royal');
    await r.hold(1.2);
    await r.press(me.locator('main a[href="/play/royal-game-of-ur"]').first(), 1.5);
  });

  await part('play', async (r) => {
    await r.hold(0.5);
    await r.press(btn('Continue'), 0);
    await ready(me, 1800);
    const moves = game.getByRole('button', { name: /move here/ });
    for (let k = 0; k < 2; k++) {
      await moves.first().waitFor({ timeout: 20000 });
      await r.hold(0.7);
      await r.press(moves.last(), 1.6, 'place');
    }
    await moves.first().waitFor({ timeout: 20000 });
    await r.hold(1);
  }, 'royal-game-of-ur');

  await me.goto('/play/four-in-a-row');
  await btn('Multiplayer').waitFor();
  await sleep(800);
  await part('online', async (r) => {
    await r.hold(0.6);
    await r.press(btn('Multiplayer'), 1.2);
    await r.press(btn(/^Turn-based/), 1.2);
    await r.press(btn('Invite a friend'), 0);
    await ready(me, 1500);
    await r.press(column(me, FOUR[0]), 2.2, 'drop');
    const t = await table(me, other, 'four-in-a-row', { id: new URL(me.url()).pathname.split('/')[2] });
    await r.hold(1.5);
    for (const m of FOUR.slice(1, 6)) {
      const { observation } = await t.now();
      if (t.pages[observation.turn[0]] === me) await r.press(column(me, m), 1.3, 'drop');
      else { await t.move(['drop', m]); r.sound('drop', 0.7); await r.hold(1.3); }
    }
    await r.hold(0.8);
  }, 'four-in-a-row');

  const options = btn(`Options for ${rival}`);
  await part('report', async (r) => {
    await r.hold(0.5);
    await r.press(btn('More'), 1.5);
    await r.press(options, 1.8);
    await r.press(btn(/^Report player/), 1.5);
    await r.press(me.getByText('Cheating', { exact: true }), 1);
    await r.press(btn('Send report'), 2.2);
    await r.press(btn('Done'), 0.8);
  });

  await part('block', async (r) => {
    await r.hold(0.4);
    if (!(await options.count())) await r.press(btn('More'), 1);
    await r.press(options, 1.2);
    await r.press(btn(new RegExp(`^Block ${rival}`)), 3);
    await r.press(btn('Block'), 0);
    await me.getByText("You can't be at this table").waitFor();
    await r.hold(2.5);
  });

  await part('delete', async (r) => {
    await r.hold(0.4);
    await r.press(link(`Account: ${who}`), 0);
    await btn('Delete account').waitFor();
    await r.hold(1.2);
    await r.scroll(await down(btn('Delete account'), TALL.h - 140), 2.6);
    await r.hold(1.2);
    await r.press(btn('Delete account'), 0.6);
    await r.scroll(await down(btn('Delete permanently'), TALL.h - 140), 0.6);
    await r.hold(2.4);
    await r.press(btn('Delete permanently'), 0);
    await me.getByRole('heading', { name: 'Account deleted' }).waitFor();
    await r.hold(2.8);
  });
  await me.context().close(); await other.context().close();
}

export const takes: Record<string, Capture> = { 'play-demo': inApp(PARTS.map((p) => `play-demo-${p}`), walkthrough) };
