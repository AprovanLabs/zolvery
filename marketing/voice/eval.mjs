// node marketing/voice/eval.mjs turns.json cases.json out.json
import { readFileSync, writeFileSync } from 'node:fs';
import { decide, decideChat, gate } from './decide.mjs';

const [tf, cf, out] = process.argv.slice(2);
const turns = Object.fromEntries(JSON.parse(readFileSync(tf, 'utf8')).map((t) => [t.id, t]));
const cases = JSON.parse(readFileSync(cf, 'utf8')).filter((c) => turns[c.turn]);
const o = { model: process.env.MODEL || undefined, icon: !!process.env.ICONS };
const run = process.env.CHAT ? (t, s) => decideChat(t, s, process.env.CHAT) : (t, s) => decide(t, s, o);

function score(rows, go, ask) {
  const st = (r) => (r.probs ? gate({ choice: r.pick < 0 ? 'none' : 'm' + r.pick, probabilities: r.probs }, r.n, go, ask, r.sure) : { ...r, status: r.pick < 0 ? 'miss' : 'go', options: [] });
  const clear = rows.filter((r) => r.kind === 'clear'), amb = rows.filter((r) => r.kind === 'ambiguous'), none = rows.filter((r) => r.kind === 'none');
  const pct = (a, b) => (b ? +(100 * a / b).toFixed(1) : null);
  const wrong = rows.filter((r) => { const s = st(r); return s.status === 'go' && !r.want.includes(s.pick); });
  const wrongStrict = rows.filter((r) => { const s = st(r); return s.status === 'go' && (r.kind === 'ambiguous' || !r.want.includes(s.pick)); });
  const games = {};
  for (const r of clear) { (games[r.slug] ??= [0, 0]); games[r.slug][1]++; if (r.want.includes(r.pick)) games[r.slug][0]++; }
  const ms = rows.map((r) => r.ms).sort((a, b) => a - b);
  return {
    n: rows.length, clear: clear.length, amb: amb.length, none: none.length,
    top1: pct(clear.filter((r) => r.want.includes(r.pick)).length, clear.length),
    played: pct(clear.filter((r) => st(r).status === 'go' && r.want.includes(st(r).pick)).length, clear.length),
    asked: pct(clear.filter((r) => st(r).status === 'ask').length, clear.length),
    offered: pct(clear.filter((r) => { const s = st(r); return s.status === 'ask' && s.options.some((x) => r.want.includes(x)); }).length, clear.length),
    dropped: pct(clear.filter((r) => st(r).status === 'miss').length, clear.length),
    wrong: pct(wrong.length, rows.length),
    wrongStrict: pct(wrongStrict.length, rows.length),
    ambPlayed: pct(amb.filter((r) => st(r).status === 'go').length, amb.length),
    nonePlayed: pct(none.filter((r) => st(r).status === 'go').length, none.length),
    gamesOk: `${Object.values(games).filter(([a, b]) => a / b >= 0.8).length}/${Object.keys(games).length}`,
    p50: ms[ms.length >> 1], p95: ms[Math.floor(ms.length * 0.95)],
    tokens: Math.round(rows.reduce((a, r) => a + (r.tokens ?? 0), 0) / rows.length),
    cost: +rows.reduce((a, r) => a + (r.cost ?? 0), 0).toFixed(5),
    games: Object.fromEntries(Object.entries(games).map(([g, [a, b]]) => [g, pct(a, b)])),
  };
}

const q = cases.map((c, i) => [c, i]), rows = [];
await Promise.all(Array.from({ length: +(process.env.JOBS ?? 6) }, async () => {
  while (q.length) {
    const [c, i] = q.shift(), t = turns[c.turn];
    try {
      const r = await run(t, c.heard ?? c.say);
      rows[i] = { ...c, slug: t.slug, category: t.category, source: t.source, n: t.moves.length, ...r, wantText: c.want.map((w) => t.moves[w].label).join(' | '), gotText: r.pick < 0 ? '-' : t.moves[r.pick].label };
    } catch (e) { console.error(c.turn, e.message); }
  }
}));
const ok = rows.filter(Boolean);
writeFileSync(out, JSON.stringify(ok));
console.log(JSON.stringify(score(ok)));
if (process.env.SWEEP) for (const g of [0.5, 0.6, 0.7, 0.8, 0.9, 0.95]) { const { games, ...s } = score(ok, g); console.log(g, JSON.stringify(s)); }
if (process.env.SHOW) for (const r of ok) {
  const bad = r.kind === 'clear' ? !r.want.includes(r.pick) || (process.env.SHOW > 1 && r.status !== 'go') : r.status === 'go';
  if (bad) console.log(`${r.slug} [${r.kind}] "${r.heard ?? r.say}" want=${r.wantText} got=${r.gotText} ${(r.p??1).toFixed(2)} ${r.status}`);
}
