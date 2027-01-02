// A maker's games on a local app server: building one, sharing it privately, and playing it with friends.
import type { Locator, Page } from '@playwright/test';
import { app, inApp, runs, sim, sleep, type Capture, type Film } from 'kit';
import { templateFor } from 'repo/packages/kit/src/maker/templates';
import { bothCanEat, choose, route } from './takes';

const R: any = runs();
const YARD = 'ai-yard-scramble', BEES = 'ai-honeyline';
const { person, ready, shot, post, get, record } = app;

/** Publishes a draft as a private game and returns its slug. */
async function release(p: Page, id: string) {
  const d = await get(p, `/maker/games/${id}`);
  const r = await post(p, `/maker/games/${id}/publish`, { seq: d.seq });
  if (!r.ok) throw new Error('Publishing failed: ' + JSON.stringify(r.report ?? r).slice(0, 600));
  return r.slug as string;
}
const built = async (p: Page, run: string) => release(p, await app.build(p, R[run].prompt));
/** Lets friends into a private game and returns its invite token. */
async function invite(p: Page, slug: string, friends: Page[]) {
  const { link } = await post(p, `/games/${slug}/invites/link`, { on: true });
  for (const f of friends) await post(f, `/join/${link}`);
  return link as string;
}
/** Plays today's daily match through the API. */
async function daily(p: Page, game: string, moves: (state: any) => any[]) {
  let m = await post(p, '/matches', { game });
  for (const move of moves(m.observation.state)) m = (await post(p, `/matches/${m.id}/moves`, { move, seq: m.observation.seq })).match;
  if (!m.observation.result) throw new Error(`${game} did not finish`);
}
/** The box around an element, with room on every side. */
async function around(p: Page, l: Locator, pad = 16) {
  const b = (await l.boundingBox())!, v = p.viewportSize()!;
  const x = Math.max(0, Math.floor(b.x - pad)), y = Math.max(0, Math.floor(b.y - pad));
  return { x, y, width: Math.min(v.width - x, Math.ceil(b.width + 2 * pad)), height: Math.min(v.height - y, Math.ceil(b.height + 2 * pad)) };
}
const rest = async (p: Page, ms = 700) => { await p.mouse.move(1, 1); await sleep(ms); };
const done = (...ps: Page[]) => Promise.all(ps.map((p) => p.context().close()));
const stepNow = (u: Film, text: string) => u.wait(async () => (await u.page.locator('.ai-working li[data-state=now]').allInnerTexts()).includes(text));

// The editor's Creative game template, held to one prompt with three answers on each ballot.
const ANSWERS = ['Captain Downstairs', 'The Leaky Teacup', 'Unsinkable II', 'Mostly Afloat', 'Dad’s Retirement Fund', 'What Was That Creak', 'Definitely Not a Raft', 'Second Mortgage'];
function creative() {
  const files: Record<string, string> = { ...templateFor('creative')!.files };
  files['game.tsx'] = files['game.tsx']
    .replace("name: 'Daily Prompt'", "name: 'Name That Boat'")
    .replace('Write the funniest answer to today’s prompt.', 'Name today’s boat and vote for the funniest.')
    .replace("votes: { style: 'pick',", "votes: { style: 'pick', batch: 3,");
  const all = files['prompts.ts'];
  const first = all.slice(all.indexOf('  {'), all.indexOf('  },') + 4);
  files['prompts.ts'] = all.slice(0, all.indexOf('  {')) + first + '\n];\n';
  return files;
}

export const takes: Record<string, Capture> = {
  // Describe a game and watch it build.
  'mk-new': inApp(['mk-type', 'mk-typed', 'mk-build'], async () => {
    const run = R[YARD];
    const u = await app.film(await person('Maya', { w: 380, h: 760, dpr: 3, maker: true, clock: true }));
    const p = u.page;
    await p.goto('/make');
    const box = p.getByLabel('Describe your game');
    await box.waitFor(); await sleep(600);
    const go = await u.type(box, run.prompt, 0, 5);
    await u.start('mk-type', await u.between('.ai-box', '.ai-box', 12));
    await u.region('box', '.ai-box');
    await u.rec(1.2); u.mark('type');
    await go(); u.mark('typed');
    await u.still('mk-typed', await u.between('.ai-box', '.ai-box', 0));
    await u.rec(2.2);
    await app.replay('hold');
    u.mark('build'); await u.press(u.btn('Build game'));
    u.stop();
    await u.thaw();
    await p.locator('.ai-building').waitFor(); await sleep(300);
    await u.start('mk-build', await u.between('.ai-building', '.ai-building', 12));
    await u.region('box', '.ai-building');
    await u.zero();
    const total = Math.round(run.ms / 1000);
    await u.lapse(0, total - 16, 3);
    u.job.force = 'checking'; await app.replay('next');
    await stepNow(u, 'Testing that it plays');
    u.mark('check'); u.cue('tok', 0.6);
    await u.lapse(total - 16, total - 8, 2.2);
    u.job.force = null;
    await stepNow(u, 'Drawing its icon');
    await u.skip(400, 100);
    u.mark('icon'); u.cue('tok', 0.6, 3);
    await u.lapse(total - 8, total, 2);
    u.stop();
    await u.finish();
    await ready(p, 800);
    await u.close();
  }),

  // The same game shared privately, then played at an online table.
  'mk-share': inApp(['mk-invites', 'mk-copy', 'mk-join', 'mk-online-a', 'mk-online-b', 'mk-online-a2', 'mk-online-b2'], async () => {
    const phone = { w: 390, h: 680 };
    const a = await person('Maya', { ...phone, maker: true });
    const friends = [await person('Theo', phone), await person('Priya', { ...phone, dpr: 2.5 }), await person('Sam', phone)];
    const [b, c, d] = friends;
    const slug = await built(a, YARD);
    const link = await invite(a, slug, [b, d]);

    await c.goto(`/join/${link}`);
    const join = c.locator('.rv-join'); await join.waitFor(); await rest(c);
    await shot(c, 'mk-join', { clip: await around(c, join, 24) });
    await post(c, `/join/${link}`);

    await a.setViewportSize({ width: 640, height: 760 });
    await a.goto(`/play/${slug}`);
    await a.getByRole('button', { name: 'Invite players' }).click();
    const field = a.getByLabel('Invite link'); await field.waitFor();
    // The local server's address would read 127.0.0.1, also after the field redraws.
    await field.evaluate((e: HTMLInputElement) => {
      const shown = 'https://zolvery.com' + new URL(e.value).pathname, fix = () => { if (e.value !== shown) e.value = shown; };
      fix(); new MutationObserver(fix).observe(e.closest('.dialog')!, { subtree: true, childList: true, characterData: true, attributes: true });
    });
    await rest(a);
    const box = await around(a, a.locator('.dialog'), 0);
    const dialog = { x: box.x + 2, y: box.y + 2, width: box.width - 4, height: box.height - 4 };
    await shot(a, 'mk-invites', { clip: dialog });
    await record(a, 'mk-copy', async (r) => {
      await r.hold(2.6); r.mark('copy');
      await r.tap(a.getByRole('button', { name: 'Copy link' }), 'click');
      await a.mouse.move(1, 1);
      await r.hold(1.8);
    }, { clip: dialog });
    await a.setViewportSize({ width: phone.w, height: phone.h });

    const t = await app.table(a, b, slug, { direct: false, run: YARD });
    const S = sim(YARD), local = await S.start({ shared: true });
    const now = async () => { const o = (await t.now()).observation; return { ...local, state: o.state, turn: o.turn, result: o.result }; };
    // Both sides trade treats up to 2 each. Then Theo moves next, and each has a treat in reach.
    const state = async () => (await now()).state, theo = t.pages.indexOf(b);
    for (let i = 0; i < 32; i++) {
      const s = await state();
      if (s.score[0] >= 2 && s.score[1] >= 2 && s.turn === theo && !s.zoom.some(Boolean) && bothCanEat(s)) break;
      await t.move(choose(s, s.score[s.turn] < 2 ? 'treat' : s.score[1 - s.turn] >= 2 && s.turn !== theo ? 'set' : 'near'));
    }
    const [p0, p1] = t.pages;
    await p0.goto(`/table/${t.id}`); await p1.goto(`/table/${t.id}`); await ready(p0); await ready(p1);
    // Below the notice that the game is private.
    const note = (await p0.locator('.play-notice').boundingBox())!, top = Math.ceil(note.y + note.height) + 6;
    const clip = { x: 0, y: top, width: phone.w, height: phone.h - top - 6 };
    // The maker's screen is always the first.
    await shot(a, 'mk-online-a2', { clip }); await shot(b, 'mk-online-b2', { clip });
    // Each side grabs a treat, then Maya chases one of Theo's animals home.
    const plan = ['treat', 'treat', 'bait', 'chase'] as const, GAP = 2600, t0 = Date.now() + 2000;
    let turn = (await state()).turn;
    const act = (me: number) => async (r: any) => {
      for (const [i, want] of plan.entries()) {
        await sleep(Math.max(0, t0 + i * GAP - Date.now()));
        r.mark('m' + i);
        if (turn === me) {
          const s = await state(), [, { from, to }] = choose(s, want);
          const g = t.pages[me].frameLocator('iframe');
          await r.tap(g.locator(`[data-cell="${from}"]`), 'tap');
          await sleep(700);
          await r.tap(g.locator(`[data-cell="${to}"]`));
          await t.pages[me].mouse.move(1, 1);
          turn = 1 - turn;
          r.sound(s.pos.includes(to) ? 'hit' : 'place', 0.8);
        }
      }
      await sleep(Math.max(0, t0 + plan.length * GAP + 600 - Date.now()));
    };
    await Promise.all([record(a, 'mk-online-a', act(1 - theo), { slug: YARD, clip }), record(b, 'mk-online-b', act(theo), { slug: YARD, clip })]);
    await done(a, ...friends);
  }),

  // Today's leaderboard of a private daily puzzle.
  'mk-board': inApp(['mk-board'], async () => {
    const a = await person('Maya', { w: 420, h: 760, dpr: 2.5, maker: true });
    const names = ['Theo', 'Priya', 'Sam', 'June'];
    const friends: Page[] = [];
    for (const n of names) friends.push(await person(n, { w: 400, h: 700, dpr: 1 }));
    const slug = await built(a, BEES);
    await invite(a, slug, friends);
    // Each extra pair of flights goes out and straight back.
    const solve = (extra: number) => (s: any) => {
      const way = route(s).map((w) => ['fly', w.d]);
      const d = way[0][1] as number;
      return [...Array.from({ length: extra }, () => [['fly', d], ['fly', (d + 2) % 4]]).flat(), ...way];
    };
    for (const [i, extra] of [1, 0, 3, 4, 6].entries()) await daily([a, ...friends][i], slug, solve(extra));
    await a.goto(`/boards/${slug}`);
    const rows = a.locator('.board-rows'); await rows.waitFor(); await rest(a);
    await shot(a, 'mk-board', { clip: await around(a, rows, 16) });
    await done(a, ...friends);
  }),

  // Written answers judged by other players.
  'mk-entries': inApp(['mk-write', 'mk-ballot', 'mk-vote'], async () => {
    const a = await person('Maya', { w: 400, h: 700, dpr: 1, maker: true });
    const slug = await release(a, (await post(a, '/maker/games', { files: creative() })).id);
    const me = await person('Theo', { w: 420, h: 900, dpr: 2.5 });
    const others: Page[] = [];
    for (const n of ['Priya', 'Sam', 'June', 'Omar', 'Lena', 'Kai', 'Rosa']) others.push(await person(n, { w: 400, h: 700, dpr: 1 }));
    await invite(a, slug, [me, ...others]);
    for (const [i, p] of others.entries()) await daily(p, slug, () => [['submit', ANSWERS[i + 1]]]);

    await me.goto(`/play/${slug}?mode=daily`); await ready(me);
    const g = me.frameLocator('iframe');
    const answer = g.getByRole('textbox', { name: 'Your answer' });
    await answer.fill(ANSWERS[0]);
    await answer.blur();
    await rest(me);
    const send = (await g.getByRole('button', { name: 'Submit' }).boundingBox())!, form = await around(me, g.locator('.z-board'), 16);
    await shot(me, 'mk-write', { clip: { ...form, height: Math.ceil(send.y + send.height + 20 - form.y) } });
    await g.getByRole('button', { name: 'Submit' }).click();
    const ballot = me.getByRole('region', { name: 'Which answer is funniest?' });
    await ballot.waitFor();
    await ballot.scrollIntoViewIfNeeded(); await rest(me, 1500);
    await me.evaluate(() => (document.activeElement as HTMLElement)?.blur()); await sleep(200);
    const clip = await around(me, ballot, 16);
    await shot(me, 'mk-ballot', { clip });
    await record(me, 'mk-vote', async (r) => {
      await r.hold(0.9); r.mark('pick');
      await r.tap(ballot.getByRole('button', { name: 'Pick entry 2' }), 'place');
      await me.mouse.move(1, 1);
      await r.hold(2.4);
    }, { clip, scale: 2.5 });
    await done(a, me, ...others);
  }),
};
