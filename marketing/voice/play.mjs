// Plays a few spoken-style commands against real games, end to end.
// node marketing/voice/play.mjs <slug> "command" "command" ...
import { setup, open, quit, rulesText, sleep } from './harness.mjs';
import { describe, shown, fromControls } from './describe.mjs';
import { decide, fixed } from './decide.mjs';

const [slug, ...cmds] = process.argv.slice(2);
await setup();
const c = await open(slug, { seed: +(process.env.SEED ?? 3) });
await c.wait();
const rules = rulesText(slug).replace(/[#*`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 700);
for (const heard of cmds) {
  await c.wait(); await sleep(600);
  const r = await c.read(), t = fromControls(r), moves = describe(t.moves);
  if (heard === '?') { console.log(moves.map((m) => m.text).join('\n')); continue; }
  const f = fixed(heard);
  if (f) { console.log(`"${heard}" -> fixed: ${f}`); continue; }
  if (!moves.length) { console.log('nothing to do'); break; }
  const d = await decide({ game: c.g.manifest.name, rules, context: t.context, moves }, heard);
  const before = (await c.obs()).seq;
  const m = moves[d.pick];
  let did = '';
  const names = shown(moves);
  if (d.status === 'go') { await c.tap(m.i); did = (await c.obs()).seq > before ? 'moved' : 'selected'; }
  console.log(`"${heard}" -> ${d.status} ${names[d.pick] ?? ''} [${d.icon}] p=${d.p.toFixed(2)} ${Math.round(d.ms)}ms ${did}${d.status === 'ask' ? ' options: ' + d.options.map((i) => names[i]).join(' | ') : ''}`);
}
await c.close(); await quit(); process.exit(0);
