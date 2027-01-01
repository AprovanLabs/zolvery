// Plays every mini game the way a widget video would and reports how each one films.
// pnpm marketing tool minis [slug...]     SHOTS=1 also saves a picture of each under review/minis/
import { writeFileSync } from 'node:fs';
import { dir, WORK } from '../kit/env.mjs';
import { LATER, SKIP } from '../kit/series.mjs';
import { art, hasFriends, miniGame, miniGames } from '../capture/mini';

const asked = process.argv.slice(2), out = dir(`${WORK}/review/minis`), rows: any[] = [];
const games = miniGames().filter((g: any) => !asked.length || asked.includes(g.slug));
for (const g of games) {
  const row: any = { slug: g.slug, category: g.meta?.category, watch: !!g.mini.watch, skip: SKIP.includes(g.slug) || LATER.includes(g.slug) };
  rows.push(row);
  const t0 = Date.now();
  try {
    let G = await miniGame(g.slug);
    let p = await G.start(1);
    row.seats = p.frame.seats;
    // Three or more seats name the computers "Bot", so those games film as matches with friends.
    if (row.seats > 2 && hasFriends(g)) { G = await miniGame(g.slug, { friends: true }); p = await G.start(1); }
    row.friends = hasFriends(g);
    row.parts = [...new Set(p.frame.shown.parts.map((x: any) => x.kind))].join('+');
    const { draw, seen } = art(1), paint = G.painter(draw);
    let n = 0, taps = 0, most = 0, lost = 0, own = 0, shot = false;
    const snap = async () => { shot = true; if (process.env.SHOTS && !G.friends) writeFileSync(`${out}/${g.slug}.png`, Buffer.from((await paint(p)).image, 'base64')); };
    while (!p.frame.over && n < 150 && Date.now() - t0 < 20000) {
      if (n === 6) await snap();
      let q = p;
      const { move, way } = await G.plan(q, n);
      const bot = await G.rules.call('bot', { match: q.game.match, seat: 0, strength: 'medium' });
      if (JSON.stringify(bot) === JSON.stringify(move) || move[0] === bot?.[0]) own++;
      if (n < 30) {
        let k = 0;
        for (const d of way) { k += (await G.taps(q, d))?.length ?? 0; q = await G.draft(q, d); }
        const path = await G.taps(q, move);
        if (!path) lost++; else { k += path.length; taps += k; most = Math.max(most, k); }
      }
      p = (await G.auto(p, n++)).after;
    }
    if (!shot) await snap();
    Object.assign(row, { moves: n, over: p.frame.over, won: p.frame.won, verdict: p.frame.verdict, taps: +(taps / Math.max(1, Math.min(n, 30) - lost)).toFixed(1), most, lost, bot: +(own / Math.max(1, n)).toFixed(2), seen: [...seen], ms: Date.now() - t0 });
  } catch (e: any) { row.error = String(e.message).slice(0, 120); }
  console.log(JSON.stringify(row));
}
if (!asked.length) writeFileSync(`${out}/survey.json`, JSON.stringify(rows, null, 1));
process.exit(0);
