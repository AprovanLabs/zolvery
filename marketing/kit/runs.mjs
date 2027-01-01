// Recorded answers from the AI game builder. Each specs/<set>/runs/runs.json maps an id to
// { prompt, summary, ms, from? }, and the folder named after the id holds the files it wrote.
// A run with `from` edits an earlier one and stores only the files it changed.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { KIT, json } from './env.mjs';

let all;
export function runs() {
  if (all) return all;
  all = {};
  for (const set of readdirSync(`${KIT}/specs`)) {
    const d = `${KIT}/specs/${set}/runs`;
    if (!existsSync(`${d}/runs.json`)) continue;
    for (const [id, r] of Object.entries(json(`${d}/runs.json`))) {
      const own = Object.fromEntries(readdirSync(`${d}/${id}`).sort().map((f) => [f, readFileSync(`${d}/${id}/${f}`, 'utf8')]));
      all[id] = { id, ...r, changed: Object.keys(own), files: { ...(r.from ? all[r.from].files : {}), ...own } };
    }
  }
  return all;
}
export const prompt = (id) => runs()[id].prompt;
