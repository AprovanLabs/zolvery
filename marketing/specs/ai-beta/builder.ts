// Films the real AI builder on a local app server, replaying the answers in runs/.
import { app, inApp, runs, sleep, type Capture, type Film } from 'kit';

const R = runs();
const NEW = R['ai-lily-hop'], EDIT = R['ai-lily-hop-hint'];
// Fixes the editor's preview seed so the same puzzle appears in the gameplay takes.
const SEED = 0.6950592;
const HOPS = [[31, 32], [32, 35]]; // the first two hops played in takes.ts

const session = async (w: number, h: number, dpr = 2.5) => app.film(await app.person('Maya', { w, h, dpr, maker: true, clock: true, random: SEED, day: '2027-01-01' }));
const ready = (u: Film) => app.ready(u.page, 1200);
const stepNow = (u: Film, text: string) => u.wait(async () => (await u.page.locator('.ai-working li[data-state=now]').allInnerTexts()).includes(text));
const around = (u: Film, a: any, pad = 16) => u.between(a, a, pad);
async function hop(u: Film) {
  for (const [a, z] of HOPS) for (const i of [a, z]) { await u.page.frameLocator('iframe').locator(`[data-cell="${i}"]`).click(); await sleep(250); }
}
async function editor(run: any, w: number, h: number) {
  const u = await session(w, h);
  await u.page.goto(`/make/${await app.build(u.page, run.prompt)}?view=game`);
  await ready(u);
  return u;
}

export const takes: Record<string, Capture> = {
  // Describe a game and watch it build.
  'ui-new': inApp(['ui-type', 'ui-typed', 'ui-build'], async () => {
    const u = await session(380, 760, 3);
    const p = u.page;
    await p.goto('/make');
    const box = p.getByLabel('Describe your game');
    await box.waitFor(); await sleep(600);
    const r = await around(u, '.ai-box', 12);
    const go = await u.type(box, NEW.prompt, 0, 2.6);
    await u.start('ui-type', r);
    await u.region('box', '.ai-box');
    await u.rec(0.2); u.mark('type');
    await go(); u.mark('typed');
    await u.still('ui-typed');
    await u.rec(0.7);
    await app.replay('hold');
    u.mark('build'); await u.press(u.btn('Build game'));
    u.stop();
    await u.thaw();
    await p.locator('.ai-building').waitFor(); await sleep(300);
    await u.start('ui-build', await around(u, '.ai-building', 12));
    await u.region('box', '.ai-building');
    await u.zero();
    const total = Math.round(NEW.ms / 1000);
    await u.lapse(0, total - 4, 1.5);
    u.job.force = 'checking'; await app.replay('next');
    await stepNow(u, 'Testing that it plays');
    u.mark('check'); u.cue('tok', 0.6);
    await u.lapse(total - 4, total, 0.8);
    u.job.force = null;
    await stepNow(u, 'Drawing its icon');
    u.mark('icon'); u.cue('tok', 0.6, 3);
    await u.still('ui-build');
    await u.rec(0.9);
    u.stop();
    await u.finish();
    await ready(u);
    await u.close();
  }),

  // Ask for a change, review it, keep it. Filmed in the side-by-side editor.
  'ui-edit': inApp(['ui-ask', 'ui-keep'], async () => {
    const H = 880, u = await editor(NEW, 960, H), p = u.page;
    await hop(u);
    await p.mouse.move(1, H - 1); await sleep(500);
    const left = await u.box('.ai');
    const go = await u.type(p.getByLabel('Ask for a change'), EDIT.prompt, 4, 1.3);
    await u.start('ui-ask', await around(u, '.ai-box', 12));
    await u.region('box', '.ai-box');
    await u.rec(0.3); u.mark('type'); await go(); u.mark('typed');
    await u.rec(0.5);
    u.mark('send'); await u.press(u.btn('Send'));
    u.stop();
    await u.thaw();
    await p.getByText('Previewing this change').waitFor();
    await ready(u);
    const r = await around(u, p.locator('.ai-turn').last(), 14);
    r.x = Math.round(left.x); r.width = Math.round(left.width);
    await u.start('ui-keep', r);
    await u.rec(1.8);
    u.mark('keep'); await u.press(p.getByRole('region', { name: 'Proposed change' }).getByRole('button', { name: 'Keep' }), 'clack');
    u.stop();
    await u.close();
  }),

  'hb-prop': inApp(['hb-prop'], async () => {
    const u = await editor(R['ai-harbor-run'], 960, 880), p = u.page;
    const left = await u.box('.ai');
    await p.getByLabel('Ask for a change').fill(R['ai-harbor-run-short'].prompt);
    await u.btn('Send').click();
    await p.getByText('Previewing this change').waitFor();
    await ready(u);
    const r = await around(u, p.locator('.ai-turn').last(), 14);
    r.x = Math.round(left.x); r.width = Math.round(left.width);
    await u.still('hb-prop', r);
    await u.close();
  }),

  // The same change in a narrower editor, for a post image.
  'ui-compact': inApp(['ui-compact'], async () => {
    const W = 820, H = 800, u = await editor(NEW, W, H), p = u.page;
    await hop(u);
    await p.getByLabel('Ask for a change').fill(EDIT.prompt);
    await u.btn('Send').click();
    await p.getByText('Previewing this change').waitFor();
    await ready(u);
    await p.frameLocator('iframe').locator('[data-tool="hint"]').click();
    await p.mouse.move(1, H - 1); await sleep(1200);
    await u.still('ui-compact', { x: 0, y: 0, width: W, height: H });
    await u.close();
  }),
};
