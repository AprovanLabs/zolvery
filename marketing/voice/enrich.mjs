// Has a model add accessibility metadata to screen controls, as the game builder would.
// node marketing/voice/enrich.mjs turns.json out.json [model]
import { readFileSync, writeFileSync } from 'node:fs';
import { chat, ICONS } from './decide.mjs';
import { describe } from './describe.mjs';
const [inp, out, model = 'openai/gpt-6.1-terra'] = process.argv.slice(2);
const turns = JSON.parse(readFileSync(inp, 'utf8'));
let cost = 0;
async function one(t) {
  const text = `You are the developer of the game "${t.game}" adding accessibility metadata for voice control and screen readers.
Rules: ${t.rules}
Text on screen: ${t.context}
The screenshot is 430x900. Controls available now, with center (x,y):
${t.moves.map((m, i) => `${i}: ${m.gen} @(${m.x},${m.y})`).join('\n')}

Return JSON only: {"state": "one or two sentences on the situation and what the player must do now", "moves": [{"label": "...", "aliases": ["..."], "about": ["..."], "icon": "..."}]} with exactly ${t.moves.length} moves in the same order.
- label: 2 to 6 words, starting with a verb, naming what pressing this does. Unique among the moves.
- aliases: 2 to 4 other short ways a player might say it, including everyday synonyms and game slang.
- about: 1 to 4 short facts that tell this control apart: visible look such as color or picture, where it is relative to other things, what it will cause. Only facts visible to this player. No strategy advice.
- icon: one of ${Object.keys(ICONS).join(', ')}.`;
  for (let a = 0; a < 3; a++) {
    try {
      const r = await chat(model, [{ role: 'user', content: [{ type: 'text', text }, { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + readFileSync(t.img).toString('base64') } }] }], { max_tokens: 8000, reasoning: { effort: 'low' } });
      cost += r.usage?.cost ?? 0;
      const s = r.choices[0].message.content, j = JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1));
      if (j.moves.length !== t.moves.length) throw new Error('count');
      const moves = describe(t.moves.map((m, i) => { const e = j.moves[i]; return { ...m, orig: m.label, label: e.label, icon: e.icon, aliases: e.aliases, facts: e.about, about: [m.label, ...(m.about ?? []), ...(e.about ?? []), ...(e.aliases?.length ? ['also said: ' + e.aliases.join(', ')] : [])] }; }));
      return { ...t, origContext: t.context, state: j.state, context: `${j.state} | ${t.context}`, moves };
    } catch (e) { console.error(t.id, e.message.slice(0, 120)); }
  }
  return null;
}
const q = turns.map((t, i) => [t, i]), res = [];
await Promise.all(Array.from({ length: 8 }, async () => { while (q.length) { const [t, i] = q.shift(); res[i] = await one(t); } }));
writeFileSync(out, JSON.stringify(res.filter(Boolean)));
console.log(res.filter(Boolean).length, '$' + cost.toFixed(3));
