// @ts-nocheck
// Legal-move turns for the mini mode and watch path.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { sim, catalog } from '../capture/sim';
import { adapters } from './adapters';
import { describe, shown, fromWidget } from './describe.mjs';

export const LEGAL = [...Object.keys(adapters), 'chess', 'four-in-a-row', 'reversi', 'tic-tac-toe'];
export const rulesOf = (slug) => { const f = `${__KIT__}/../games/${slug}/rules.md`; return existsSync(f) ? readFileSync(f, 'utf8').replace(/[#*`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 700) : ''; };

/** The turn seat `me` faces, built only from that seat's view. */
export async function legalTurn(s, slug, match, me = 0) {
  const view = await s.rules.call('view', { match, seat: me });
  const names = match.seats.map((x, i) => (i === me ? 'You' : x.name));
  let t;
  if (adapters[slug]) {
    t = adapters[slug](view, me, names);
    const ok = [];
    for (const m of t.moves) { const r = await s.rules.call('move', { match, seat: me, move: m.move }); if (r.ok) ok.push(m); }
    t.moves = ok;
  } else t = fromWidget(await s.rules.widget(match, view, me), me);
  return { slug, game: s.m.name, source: 'legal', rules: rulesOf(slug), context: t.context, grid: t.grid, moves: describe(t.moves, t.grid) };
}

export async function collect(out, per = 6, seed0 = 1) {
  const turns = [];
  for (const slug of LEGAL) {
    const s = sim(slug);
    let got = 0;
    for (let seed = seed0; got < per && seed < seed0 + 20; seed++) {
      const r = await s.play(await s.start({ seed, count: slug === 'liars-dice' ? 3 : undefined }), undefined, 120, (m, seat) => s.bot(m, seat, 'easy'));
      const mine = r.log.map((l, i) => (l.seat === 0 ? i : -1)).filter((i) => i >= 0);
      for (let k = 0; k < 3 && got < per; k++) {
        const i = mine[Math.floor(((k + (seed % 3) / 3) / 3) * mine.length)];
        if (i === undefined) continue;
        const t = await legalTurn(s, slug, r.hist[i]);
        if (t.moves.length < 2) continue;
        turns.push({ id: `${slug}:${seed}:${i}`, ...t });
        got++;
      }
    }
    console.log(slug, got);
  }
  writeFileSync(out, JSON.stringify(turns));
}
if (process.argv[2] === 'collect') await collect(process.argv[3], +(process.argv[4] ?? 6), +(process.argv[5] ?? 1));

// node marketing/voice/run.mjs legal play <slug> "command" ...   SEED, AHEAD
if (process.argv[2] === 'play') {
  const { setup, open, quit, sleep } = await import('./harness.mjs');
  const { decide, fixed } = await import('./decide.mjs');
  const [, , , slug, ...cmds] = process.argv;
  await setup();
  const s = sim(slug);
  const c = await open(slug, { seed: +(process.env.SEED ?? 3) });
  await c.ahead(+(process.env.AHEAD ?? 0));
  for (const heard of cmds) {
    await c.wait(); await sleep(600);
    const t = await legalTurn(s, slug, await c.page.evaluate(() => window.cap.host.match));
    if (heard === '?') { console.log(t.context + '\n' + t.moves.map((m) => m.text).join('\n')); continue; }
    const f = fixed(heard);
    if (f) { console.log(`"${heard}" -> fixed: ${f}`); continue; }
    if (!t.moves.length) { console.log('nothing to do'); break; }
    const d = await decide(t, heard);
    const m = t.moves[d.pick];
    let did = '';
    const names = shown(t.moves);
    if (d.status === 'go') { const r = await c.page.evaluate((mv) => window.cap.host.move(mv), m.move); did = r?.ok === false ? 'refused' : 'moved'; }
    console.log(`"${heard}" -> ${d.status} ${names[d.pick] ?? ''} [${d.icon}] p=${d.p.toFixed(2)} ${Math.round(d.ms)}ms ${did}${d.status === 'ask' ? ' options: ' + d.options.map((i) => names[i]).join(' | ') : ''}`);
  }
  await c.close(); await quit(); process.exit(0);
}
