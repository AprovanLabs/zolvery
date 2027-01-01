// Finds good seeds and moments for particular games. Add a block for yours.
// pnpm marketing tool find <ur|cabbage|cabbage1|cab <seed>|sol|sol2|after|goals [slug]>
import { sim } from 'kit';
import * as U from 'repo/games/royal-game-of-ur/track';
import * as C from 'repo/games/cabbage-watch/garden';
import * as K from 'repo/games/klondike-solitaire/rules';
const [what, arg] = process.argv.slice(2);

if (what === 'ur') {
  const s = sim('royal-game-of-ur');
  const on = (st: any) => st.sides.reduce((n: number, side: number[]) => n + side.slice(1, 15).reduce((a, b) => a + b, 0), 0);
  const out: any[] = [];
  for (let seed = 1; seed <= 40; seed++) {
    const r = await s.play(await s.start({ seed, level: 'easy' }), undefined, 160);
    const tag = (i: number) => { const L = r.hist[i + 1].state.last; return (r.log[i].seat ? 'b' : 'a') + (L.captured ? 'X' : U.isRosette(L.to) ? 'R' : L.to === 15 ? 'H' : '.'); };
    r.log.forEach((l: any, i: number) => {
      if (l.seat !== 0 || i < 14 || i + 8 > r.log.length) return;
      const seq = r.log.slice(i, i + 8).map((_: any, k: number) => tag(i + k));
      const w = seq.join(' ');
      // Wants a rosette chain early, then a capture.
      const sc = on(r.hist[i].state) + (/^aR a/.test(w) ? 6 : 0) + (/^aR aR/.test(w) ? 4 : 0) + (/aX/.test(seq.slice(3).join()) ? 6 : 0) + (/aH/.test(w) ? 2 : 0) + (w.match(/bX/g) ? -2 : 0);
      out.push([sc, seed, i, on(r.hist[i].state), w]);
    });
    if (r.match.result?.winners?.[0] === 0) console.log('win', seed, r.log.length, r.log.slice(-6).map((_: any, k: number) => tag(r.log.length - 6 + k)).join(' '));
  }
  out.sort((a, b) => b[0] - a[0]);
  for (const o of out.slice(0, 12)) console.log(o.join(' | '));
}
if (what === 'cabbage') {
  const s = sim('cabbage-watch');
  for (let seed = 1; seed <= 120; seed++) {
    const st = (await s.start({ seed, settings: { level: arg ?? 'easy' } })).state;
    const a = C.acts(st.solution);
    const d = (x: number, y: number) => Math.abs(C.g.row(x) - C.g.row(y)) + Math.abs(C.g.col(x) - C.g.col(y));
    const r0 = C.charge(st, C.stand(st)), r1 = C.charge(st, C.stand(st, a));
    const l0 = r0.reduce((n, c) => n + d(c.from, c.to), 0), l1 = r1.reduce((n, c) => n + d(c.from, c.to), 0);
    if (C.eaten(r0) >= 2 && l1 >= 6) console.log(seed, 'eaten', C.eaten(r0), 'l0', l0, 'l1', l1, 'acts', JSON.stringify(a), 'goats', st.faces.length);
  }
}
if (what === 'sol') {
  const s = sim('klondike-solitaire');
  for (let seed = 1; seed <= 30; seed++) {
    const r = await s.play(await s.start({ seed, settings: { level: 'easy' } }), (m) => K.ready(m.state));
    if (!K.ready(r.match.state)) continue;
    const st = r.match.state;
    let run = 0, at = 0, cur = 0;
    r.log.forEach((l: any, i: number) => { cur = l.move[0] === 'play' && i > 15 ? cur + 1 : 0; if (cur > run) { run = cur; at = i - cur + 1; } });
    console.log(seed, 'len', r.log.length, 'built', K.built(st), 'run', run, at);
  }
}
import * as A from 'repo/games/afterletter/words';
if (what === 'after') {
  const good = 'garden planet friend orange bridge castle summer forest pirate sunset candle turtle dragon island coffee butter marble golden banana pencil dolphin captain lantern holiday lobster tulip pasta lemon piano tiger melon music ocean robot train bread apple horse maple beach chair table grape peach mango salad toast cabin comet flute drum pizza'.split(' ').concat('spider panda camel eagle parrot salmon carrot tomato potato onion pepper noodle ramen taco cookie muffin biscuit pancake butter cheese garlic pepper picnic blanket candle mirror window ladder hammer shovel basket bottle bucket pencil crayon paper ribbon button pocket sandal helmet mitten scarf jacket boots glove crown medal ribbon trophy rocket comet meteor crater planet orbit lunar solar thunder storm cloud rain snow frost breeze meadow desert jungle canyon crater lagoon harbor anchor sailor captain pirate treasure castle palace temple tower tunnel bridge cabin cottage market circus parade festival concert guitar banjo cello trumpet tuba flute piano organ opera ballet tango salsa disco radio cinema camera photo poster puzzle riddle marble domino chess bingo lotto joker ace dice card token'.split(' '));
  const W = [...new Set(good)].filter((w) => w.length >= 4 && w.length <= 7 && A.isWord(w));
  const res: any[] = [];
  for (let i = 0; i < A.RACKS; i++) {
    const d = A.deal(i);
    let best: string[] = [];
    const go = (rack: string, path: string[]) => {
      if (path.join('').length > best.join('').length) best = path;
      if (path.length === 4) return;
      for (const w of W) { if (path.includes(w)) continue; const t = A.tilesFor(rack, w); if (t) go(A.advance(rack, t), [...path, w]); }
    };
    go(d.start, []);
    res.push([best.join('').length, i, best.join(' ')]);
  }
  res.sort((a, b) => b[0] - a[0]);
  for (const r of res.slice(0, 15)) console.log(r.join(' | '));
}
// One move left to save the garden, with a single right answer.
if (what === 'cabbage1') {
  const s = sim('cabbage-watch');
  const d = (x: number, y: number) => Math.abs(C.g.row(x) - C.g.row(y)) + Math.abs(C.g.col(x) - C.g.col(y));
  for (let seed = 1; seed <= 300; seed++) {
    const st = (await s.start({ seed, settings: { level: 'easy' } })).state;
    const a = C.acts(st.solution);
    const pre = a.slice(0, -1), [who, to, goat] = a[a.length - 1];
    const b = C.stand(st, pre), r0 = C.charge(st, b), r1 = C.charge(st, C.stand(st, a));
    const l1 = r1.reduce((n, c) => n + d(c.from, c.to), 0);
    if (C.eaten(r0) < 2 || l1 < 8 || d(b.gardeners[who], to) < 2) continue;
    let ways = 0;
    for (const t of C.reach(st, b, who).keys()) for (const gt of [-1, ...C.nudgeable(st, b, who, t)]) if (!C.eaten(C.charge(st, C.stand(st, [...pre, [who, t, gt]])))) ways++;
    if (ways <= 2) console.log(seed, 'eaten', C.eaten(r0), 'run', l1, 'ways', ways, goat >= 0 ? 'nudge' : 'block', JSON.stringify(a));
  }
}
// Short-columned stretches of a deal, for a fixed crop.
if (what === 'sol2') {
  const s = sim('klondike-solitaire');
  for (let seed = 1; seed <= 80; seed++) {
    const r = await s.play(await s.start({ seed, settings: { level: 'easy' } }), (m) => K.ready(m.state));
    if (!K.ready(r.match.state)) continue;
    const tall = (st: any) => Math.max(...st.cols.map((c: any, i: number) => st.down[i] * 0.4 + (c.length - st.down[i])));
    const end = r.match.state;
    if (K.built(end) >= 20 && K.built(end) <= 30 && tall(end) <= 8 && end.stock.length + end.waste.length < 4) console.log('end', seed, K.built(end), tall(end));
    for (let i = 10; i + 7 <= r.log.length; i += 3) {
      const w = r.log.slice(i, i + 7).map((l: any) => l.move);
      if (w.some((m: any) => m[0] !== 'play')) continue;
      const t = Math.max(...r.hist.slice(i, i + 8).map((m: any) => tall(m.state)));
      if (t > 8) continue;
      const home = w.filter((m: any) => m[1][1] >= 8).length, runs = w.filter((m: any) => m[1][2] > 1 && m[1][1] < 7 && r.hist[i].state.cols[m[1][1]].length).length;
      if (home >= 5) console.log('home', seed, i, home, t.toFixed(1));
      if (runs >= 3 && home <= 2) console.log('runs', seed, i, runs, t.toFixed(1));
    }
  }
}
if (what === 'cab') {
  const st = (await sim('cabbage-watch').start({ seed: +arg, settings: { level: 'easy' } })).state;
  const a = C.acts(st.solution), b = C.stand(st, a.slice(0, -1)), e = C.stand(st, a);
  console.log(JSON.stringify({ a, faces: st.faces, before: b, after: e, r0: C.charge(st, b), r1: C.charge(st, e) }));
}
// Goals in a realtime sport where play stayed in the attacking end.
if (what === 'goals') {
  const s = sim(arg ?? 'hockey'), rate = s.m.realtime.rate, back = Math.round((2.4 * rate) / 15);
  for (let seed = 1; seed <= 12; seed++) {
    let r = await s.start({ seed, level: 'easy' });
    const hist = [r];
    for (let i = 0; i < 800 && !r.result; i++) {
      const nx = await s.rules.call('advance', { match: r, inputs: Array.from({ length: 15 }, () => []), bots: ['hard', 'easy'] });
      if (nx.state.scores[0] > r.state.scores[0]) console.log(seed, (nx.step / rate).toFixed(1), nx.state.call, 'minx', Math.min(...hist.slice(-back).map((h) => h.state.ball.x)).toFixed(0), nx.state.scores.join('-'));
      r = nx; hist.push(r);
    }
  }
}
