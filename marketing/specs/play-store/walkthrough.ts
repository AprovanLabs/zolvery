// One visit to the app in real time, for the walkthrough demo: a game against the computer,
// turns with a friend, reporting and blocking, and deleting the account.
import { app, sim, inApp, onPhone, sleep, FOUR, column, type Capture, type Phone } from 'kit';
import { PLAYER } from '../store-lineup/scenes';

const { ready, table, record, resume } = app;
const PARTS = ['play', 'online', 'report', 'block', 'delete'];

async function walkthrough() {
  const { p, close } = onPhone('android', 'film', 'play-demo', PLAYER);
  try { await visit(p); } finally { await close(); }
}

async function visit(p: Phone) {
  // Players no other capture uses, so their tables and history stay out of this one.
  const who = 'Rosa', rival = 'Kai';
  const me = await p.player(who), other = await p.friend(rival);
  const btn = (name: string | RegExp) => me.getByRole('button', { name, exact: typeof name === 'string' });
  const link = (name: string | RegExp) => me.getByRole('link', { name, exact: typeof name === 'string' }).first();
  const game = me.frameLocator('iframe');
  const part = (name: string, act: (r: any) => Promise<void>, slug = '') => record(me, `play-demo-${name}`, act, { slug, scale: p.dpr });
  const down = async (l: any, to = 120) => (await l.boundingBox())!.y - to;
  /** Shows `sec` seconds of a wait and leaves out the rest. */
  const until = async (r: any, sec: number, wait: () => Promise<any>) => {
    const w = wait();
    if (!(await Promise.race([w.then(() => true), sleep(sec * 1000).then(() => false)]))) await r.skip(() => w);
  };

  // A game of Ur already under way, so the first frame is a busy board.
  const S = sim('royal-game-of-ur'), o = { seed: 9, level: 'medium' };
  const played = await S.play(await S.start(o), undefined, 60);
  let at = 40;
  while (played.hist[at].turn[0] !== 0) at++;
  await resume(me, 'royal-game-of-ur', o, played.log.slice(0, at));
  const moves = game.getByRole('button', { name: /move here/ });
  const mine = () => moves.first().waitFor({ timeout: 20000 });
  await mine();
  await sleep(1200);

  await part('play', async (r) => {
    // Keep moving until the computer has answered twice.
    for (let k = 0, answered = 0; answered < 2 && k < 5; k++) {
      await r.hold(0.9);
      await r.press(moves.last(), 0, 'place');
      await moves.first().waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
      await r.hold(0.8);
      if (await game.getByText('Waiting').count()) {
        answered++;
        await until(r, 3, mine);
      } else await until(r, 1.5, mine);
      await r.hold(0.5);
    }
    await r.hold(0.8);
  }, 'royal-game-of-ur');

  await me.goto('/play/four-in-a-row');
  await btn('Multiplayer').click();
  await btn(/^Turn-based/).waitFor();
  await me.mouse.move(1, p.h - 1);
  await sleep(800);
  await part('online', async (r) => {
    await r.hold(0.8);
    await r.press(btn(/^Turn-based/), 1);
    await r.press(btn('Invite a friend'), 0.3);
    await r.skip(() => ready(me, 1000));
    await r.hold(0.7);
    await r.press(column(me, FOUR[0]), 1.4, 'drop');
    const t = await table(me, other, 'four-in-a-row', { id: new URL(me.url()).pathname.split('/')[2] });
    await r.hold(1.2);
    for (const m of FOUR.slice(1, 5)) {
      const { observation } = await t.now();
      if (t.pages[observation.turn[0]] === me) await r.press(column(me, m), 1.2, 'drop');
      else { await t.move(['drop', m]); r.sound('drop', 0.7); await r.hold(1.2); }
    }
    await r.hold(0.4);
  }, 'four-in-a-row');

  const options = btn(`Options for ${rival}`);
  await part('report', async (r) => {
    await r.hold(0.5);
    await r.press(btn('More'), 1.2);
    await r.press(options, 1.3);
    await r.press(btn(/^Report player/), 1.2);
    await r.press(me.getByText('Cheating', { exact: true }), 0.7);
    await r.press(btn('Send report'), 2);
    await r.press(btn('Done'), 0.5);
  });

  await part('block', async (r) => {
    await r.hold(0.4);
    if (!(await options.count())) await r.press(btn('More'), 0.8);
    await r.press(options, 0.9);
    await r.press(btn(new RegExp(`^Block ${rival}`)), 2);
    await r.press(btn('Block'), 0.2);
    await r.skip(() => me.getByText("You can't be at this table").waitFor());
    await r.hold(1.8);
  });

  await part('delete', async (r) => {
    await r.hold(0.6);
    await r.press(link(`Account: ${who}`), 0.2);
    await r.skip(async () => { await btn('Delete account').waitFor(); await sleep(500); });
    await r.hold(0.7);
    await r.scroll(await down(btn('Delete account'), p.h - 140), 1.6);
    await r.hold(0.5);
    await r.press(btn('Delete account'), 0.4);
    await r.scroll(await down(btn('Delete permanently'), p.h - 140), 0.5);
    await r.hold(1.6);
    await r.press(btn('Delete permanently'), 0.2);
    await r.skip(() => me.getByRole('heading', { name: 'Account deleted' }).waitFor());
    await r.hold(2.2);
  });
}

export const takes: Record<string, Capture> = { 'play-demo': inApp(PARTS.map((p) => `play-demo-${p}`), walkthrough) };
