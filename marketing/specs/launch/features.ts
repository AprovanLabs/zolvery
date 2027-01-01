// Platform features filmed on a local app server.
import { readFileSync } from 'node:fs';
import { app, sim, inApp, prompt, stillFile, sleep as wait, ff, REPO, type Capture } from 'kit';
import * as T from 'repo/games/crowflight/trip';
import * as C from 'repo/games/cabbage-watch/garden';

const { person, ready, shot, table, preview, record } = app;
const phone = { w: 390, h: 700 };
const four = [3, 3, 2, 4, 4, 2, 1, 5, 3, 2, 5, 1, 4, 6, 2, 3];
const cell = (p: any, col: number) => p.frameLocator('iframe').getByRole('button', { name: new RegExp(`^Column ${col + 1}, row 3,`) });
const jobs: Record<string, () => Promise<void>> = {
  async online() {
    const a = await person('Maya', phone), c = await person('Theo', phone);
    const t = await table(a, c, 'four-in-a-row', { direct: false });
    for (const m of four.slice(0, 10)) await t.move(['drop', m]);
    const [p0, p1] = t.pages;
    await p0.goto(`/table/${t.id}`); await p1.goto(`/table/${t.id}`); await ready(p0); await ready(p1);
    const t0 = Date.now() + 300;
    const act = (me: number) => async (r: any) => {
      for (const [i, m] of four.slice(10, 14).entries()) {
        await wait(Math.max(0, t0 + 400 + i * 1000 - Date.now()));
        r.mark('m' + i);
        if (i % 2 === me) await r.tap(cell(t.pages[me], m));
        r.sound('drop', 0.7);
      }
      await wait(Math.max(0, t0 + 5000 - Date.now()));
    };
    await Promise.all([record(p0, 'online-a', act(0), { slug: 'four-in-a-row' }), record(p1, 'online-b', act(1), { slug: 'four-in-a-row' })]);
    await shot(p0, 'online-a2'); await shot(p1, 'online-b2');
  },
  async pace() {
    const p = await person('Maya', { w: 400, h: 640 });
    await p.goto('/play/mancala?mode=online');
    const g = p.getByLabel('When to play'); await g.waitFor(); await wait(600);
    const bb = (await g.boundingBox())!;
    const clip = { x: 0, y: Math.round(bb.y - 66), width: 400, height: Math.round(bb.height + 82) };
    await record(p, 'pace', async (r) => {
      await wait(900); r.mark('turn'); await r.tap(g.getByText('Turn-based'), 'tok'); await p.mouse.move(1, 1); await wait(2200);
    }, { clip, slug: 'mancala' });
    await shot(p, 'pace-turn', { clip });
  },
  async chat() {
    const a = await person('Maya', phone), c = await person('Theo', phone);
    // Mancala is deterministic, so find a close game offline and replay it at a real table.
    const S = sim('mancala');
    const sc = (m: any) => [m.state.ring[6], m.state.ring[13]];
    let plan: any;
    for (let seed = 1; seed < 300 && !plan; seed++) {
      let m = await S.start({ seed, shared: true }); const log: any[] = [];
      const step = async () => { const seat = m.turn[0]; const mv = await S.bot(m, seat, 'easy'); log.push(mv); m = await S.move(m, mv, seat); };
      while (log.length < 14 || m.turn[0] !== 0) await step();
      const at = log.length, s0 = sc(m);
      await step(); if (m.turn[0] !== 1) continue;
      const s1 = sc(m);
      while (m.turn[0] === 1) await step();
      const s2 = sc(m);
      if (s1[0] > s0[0] && s2[1] > s1[1] && Math.abs(s1[0] - s1[1]) <= 2 && Math.abs(s2[0] - s2[1]) <= 2 && s1[0] >= 6) plan = { pre: log.slice(0, at), one: log[at], two: log.slice(at + 1) };
    }
    const t = await table(a, c, 'mancala');
    for (const mv of [...plan.pre, plan.one]) await t.move(mv);
    await preview(await t.link(), 'chat1');
    for (const mv of plan.two) await t.move(mv);
    await preview(await t.link(), 'chat2');
    const e = await person('Sam', phone);
    const q = await table(e, a, 'color-claim');
    for (let i = 0; i < 13; i++) await q.move();
    await preview(await q.link(), 'pv-color-claim');
  },
  async ai() {
    const p = await person('June', { w: 1180, h: 860, dpr: 1.5, maker: true });
    const crop = (from: string, to: string, box: string) => ff('-i', stillFile(from), '-vf', `crop=${box}`, stillFile(to));
    await p.goto('/make');
    const box = p.getByLabel('Describe your game'); await box.waitFor(); await wait(500);
    await box.fill(prompt('ai-lily-hop'));
    await shot(p, 'ai-start');
    crop('ai-start', 'ai-prompt', '832:451:469:116');
    await p.getByRole('button', { name: 'Build game' }).click();
    await ready(p); await wait(2500);
    await shot(p, 'ai-built');
    crop('ai-built', 'ai-ask', '584:135:21:277');
    await p.getByLabel('Ask for a change').fill(prompt('ai-lily-hop-hint'));
    await p.getByRole('button', { name: 'Send', exact: true }).click();
    const prop = p.getByRole('region', { name: 'Proposed change' });
    await prop.waitFor({ timeout: 40000 }); await ready(p); await wait(1500);
    await prop.getByRole('button', { name: 'Keep' }).click(); await wait(2000);
    await p.frameLocator('iframe').getByRole('button', { name: /next hop/ }).click(); await wait(800);
    await shot(p, 'ai-kept');
    crop('ai-kept', 'ai-board', '640:911:880:308');
  },
  async daily() {
    const ALL = T.atlas(readFileSync(REPO + '/games/crowflight/cities.txt', 'utf8'));
    const key = (p: any) => JSON.stringify([p.goats, p.faces, ...[p.cabbages, p.gardeners].map((l) => [...l].sort())]);
    const bank = new Map(readFileSync(REPO + '/games/cabbage-watch/puzzles.txt', 'utf8').trim().split(/\n+/).map((l) => { const f = C.parse(l); return [key(f.garden), f] as const; }));
    /** The route closest to `want` points. */
    const near = (t: any, want: number) => {
      const top = T.best(t).km; let pick: number[] = [], d = 1e9;
      for (let a = 0; a < 6; a++) for (let b = 0; b < 6; b++) for (let c = 0; c < 6; c++) {
        if (a === b || b === c || a === c) continue;
        const e = Math.abs(T.points(T.length(t, [a, b, c]), top) - want);
        if (e < d) { d = e; pick = [a, b, c]; }
      }
      return pick;
    };
    const crow = async (p: any, scores: number[]) => {
      await p.goto('/play/crowflight?mode=daily'); await ready(p);
      const g = p.frameLocator('iframe'), offer = g.getByRole('group', { name: 'Cities' });
      for (let k = 0; k < 3; k++) {
        if (k) { await g.getByRole('button', { name: 'Next trip' }).click(); await wait(700); }
        const [rn, title] = await g.locator('.z-heading > *').allTextContents();
        const region = Object.keys(T.REGIONS).find((r) => T.REGIONS[r].name === rn)!;
        const find = (n: string) => ALL[region].find((c) => c.name === n)!;
        const [from, to] = title.split(' to ').map(find);
        const names = await offer.locator('.z-tile > b').allTextContents();
        for (const i of near({ region, from, to, offer: names.map(find) }, scores[k])) { await offer.getByRole('button', { name: names[i], exact: true }).click(); await wait(500); }
        await wait(500);
      }
      await p.getByText(/^Scored \d+ points$/).waitFor();
      return g;
    };
    const cabbage = async (p: any, pause = 200) => {
      await p.goto('/play/cabbage-watch?mode=daily'); await ready(p);
      const g = p.frameLocator('iframe'), cells = g.getByRole('group', { name: 'Garden' }).locator('[data-cell]');
      await cells.first().waitFor();
      const labels = await cells.evaluateAll((els: any[]) => els.map((e) => e.getAttribute('aria-label')));
      const q: any = { goats: [], faces: [], cabbages: [], gardeners: [] };
      labels.forEach((l: string, i: number) => {
        const goat = /goat (\d) facing (\w+)/.exec(l);
        if (goat) { q.goats[+goat[1] - 1] = i; q.faces[+goat[1] - 1] = C.WAYS.indexOf(goat[2]); }
        if (l.includes(', cabbage,')) q.cabbages.push(i);
        if (l.includes(', gardener,')) q.gardeners.push(i);
      });
      const { garden, answer } = bank.get(key(q))!;
      await wait(pause);
      for (let k = 0; k < answer.length; k++) {
        const [who, dest, goat] = answer[k], s = C.stand(garden, answer.slice(0, k));
        await cells.nth(s.gardeners[who]).click(); await wait(250);
        if (dest !== s.gardeners[who]) { await cells.nth(dest).click(); await wait(350); }
        if (goat >= 0) { await cells.nth(s.goats[goat]).click(); await wait(350); }
      }
      await g.getByRole('button', { name: 'Go', exact: true }).click();
      await p.getByText(/^Solved/).first().waitFor({ timeout: 15000 });
    };
    // As a guest, so no made-up leaderboard shows.
    const me = await person(null, { w: 560, h: 1300 });
    const snap = async (name: string) => {
      await me.mouse.move(1, 1); await wait(1500);
      const r = (await me.locator('.board-outcome').boundingBox())!;
      await shot(me, name, { clip: { x: 0, y: 0, width: 560, height: Math.ceil(r.y + r.height + 20) } });
    };
    await cabbage(me); await wait(2500);
    await snap('daily-cabbage');
    const g = await crow(me, [100, 92, 96]); await wait(2500);
    await g.getByRole('button', { name: /^Trip 1,/ }).click(); await snap('daily-crow');
  },
};

export const takes: Record<string, Capture> = {
  online: inApp(['online-a', 'online-b', 'online-a2', 'online-b2'], jobs.online),
  pace: inApp(['pace', 'pace-turn'], jobs.pace),
  chat: inApp(['chat1', 'chat2', 'pv-color-claim'], jobs.chat),
  ai: inApp(['ai-prompt', 'ai-ask', 'ai-board'], jobs.ai),
  daily: inApp(['daily-cabbage', 'daily-crow'], jobs.daily),
};
