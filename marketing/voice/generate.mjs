// Writes test commands with a general model from another family.
// node marketing/voice/generate.mjs turns.json cases.json [model]
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { chat } from './decide.mjs';

const [inp, out, model = 'anthropic/claude-sonnet-5.6'] = process.argv.slice(2);
const turns = JSON.parse(readFileSync(inp, 'utf8'));
const N = +(process.env.N ?? 4);

const prompt = (t) => `You are helping test voice control for the game "${t.game}".
Rules: ${t.rules || t.description || ''}
Situation: ${t.context || '(see the actions)'}
${t.img ? 'The attached screenshot shows what the player sees. Each action below is one control on screen, with its center in pixels (x, y) in a 430x900 image.' : 'Each action below is one complete legal move. Details in parentheses are background facts.'}

Available actions:
${t.moves.map((m, i) => `${i}: ${m.gen ?? m.text}${m.x !== undefined ? ` @(${m.x},${m.y})` : ''}`).join('\n')}

Write things a real person playing hands-free might say out loud. Sound like casual speech, mostly 2 to 8 words, lowercase without punctuation. Vary the style a lot: terse, chatty, with filler, using synonyms and the game's own everyday vocabulary. Do not copy the action text word for word when a natural paraphrase exists. Prefer actions a player would plausibly take over side buttons like help or settings.

Return JSON only: {"cases":[{"kind":"clear","say":"...","want":[3]}, ...]}
- ${N} "clear" cases, each for a different action. A person who knows the game and sees this position would pick exactly that action. If several actions do exactly the same thing, list all of them in want. Mix direct naming with indirect phrasing (by position, by effect, by relative size) where that is natural and unambiguous. If the only unambiguous way is a coordinate or a number, use that.
- 1 "ambiguous" case: a command that fits two or more different actions equally well. Put those in want. Skip it if impossible.
- 1 "none" case, want []. Alternate between: asking for a move that is plausible in this game but not available now; asking the assistant to choose for you ("make the best move"); unrelated talk to someone else in the room; thinking aloud or a question about the game. Use type number ${(t.k % 4) + 1} of those four.`;

async function one(t, k) {
  t.k = k;
  const content = [{ type: 'text', text: prompt(t) }];
  if (t.img) content.push({ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + readFileSync(t.img).toString('base64') } });
  for (let a = 0; a < 3; a++) {
    try {
      const r = await chat(model, [{ role: 'user', content }], { max_tokens: 6000, reasoning: { effort: 'low' } });
      cost += r.usage?.cost ?? 0;
      const txt = r.choices[0].message.content;
      const j = JSON.parse(txt.slice(txt.indexOf('{'), txt.lastIndexOf('}') + 1));
      return j.cases.filter((c) => c.say && ['clear', 'ambiguous', 'none'].includes(c.kind) && Array.isArray(c.want) && c.want.every((w) => Number.isInteger(w) && t.moves[w]) && (c.kind === 'none' ? !c.want.length : c.kind === 'ambiguous' ? c.want.length > 1 : c.want.length > 0))
        .map((c) => ({ turn: t.id, kind: c.kind, say: c.say, want: c.want }));
    } catch (e) { console.error(t.id, e.message.slice(0, 150)); }
  }
  return [];
}
let cost = 0;
const q = turns.map((t, k) => [t, k]), res = [];
await Promise.all(Array.from({ length: 6 }, async () => { while (q.length) { const [t, k] = q.shift(); res[k] = await one(t, k); } }));
const all = res.flat();
writeFileSync(out, JSON.stringify(all, null, 0).replace(/\},\{/g, '},\n{'));
console.log(all.length, 'cases, $' + cost.toFixed(3));
