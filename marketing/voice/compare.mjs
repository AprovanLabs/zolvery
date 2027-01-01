// Compares decision models on one lean prompt. node compare.mjs turns.json cases.json model
import { readFileSync } from 'node:fs';
import { decisions } from './decide.mjs';
const [tf, cf, model] = process.argv.slice(2);
const T = Object.fromEntries(JSON.parse(readFileSync(tf, 'utf8')).map((t) => [t.id, t]));
const C = JSON.parse(readFileSync(cf, 'utf8')).filter((c) => c.kind !== 'ambiguous');
const q = [...C], R = [];
await Promise.all(Array.from({ length: 8 }, async () => {
  while (q.length) {
    const c = q.shift(), t = T[c.turn];
    const cr = {}; t.moves.forEach((m, i) => (cr['m' + i] = m.text));
    const state = `Game: ${t.game}. ${(t.context || '').slice(0, 300)}\nThe player said: "${c.say}"`;
    const ins = 'Which action matches what the player said?';
    try {
      const r = await decisions(state, { a: { type: 'choice', instructions: ins, criteria: cr }, b: { type: 'choice', instructions: ins, criteria: { ...cr, none: 'None of these' } }, v: { type: 'noul', instructions: 'Is the player asking for one of these actions? ' + t.moves.map((m) => m.label).join(' / ') } }, model);
      const ix = (x) => (x.choice === 'none' ? -1 : +x.choice.slice(1));
      R.push({ ...c, a: ix(r.answers.a), b: ix(r.answers.b), v: r.answers.v.noul, ms: r.ms, cost: r.usage?.cost ?? 0 });
    } catch (e) { console.error(e.message.slice(0, 100)); }
  }
}));
const cl = R.filter((r) => r.kind === 'clear'), no = R.filter((r) => r.kind === 'none');
const p = (x, y) => (100 * x / y).toFixed(1);
const ms = R.map((r) => r.ms).sort((a, b) => a - b);
console.log(JSON.stringify({ model, n: R.length, forced: p(cl.filter((r) => r.want.includes(r.a)).length, cl.length), withNone: p(cl.filter((r) => r.want.includes(r.b)).length, cl.length), rejected: p(no.filter((r) => r.b < 0).length, no.length), rejectedV: p(no.filter((r) => r.v < 0.5).length, no.length), keptV: p(cl.filter((r) => r.v >= 0.5).length, cl.length), p50: Math.round(ms[ms.length >> 1]) }));
