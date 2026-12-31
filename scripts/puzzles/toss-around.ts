// Builds games/toss-around/prompts.txt. Each deck holds the hand-written cards
// with off-limits words, then more everyday words from the shared supply.
import { readFileSync } from 'node:fs';
import { type PromptDeck, type PromptEntry, promptKey } from '../../packages/kit/src/play/party';
import { partyDecks, writeBank } from './party/source';

const HINTS: Record<string, string> = {
  animals: 'Creatures great and small',
  food: 'Meals, snacks, and ingredients',
  treats: 'Desserts, candy, and drinks',
  home: 'Things you find at home',
  clothes: 'Things you wear',
  jobs: 'What people do all day',
  sports: 'Sports, toys, and games',
  outdoors: 'Weather, plants, and the sky',
  travel: 'Ways to go and places to be',
  fun: 'Parties, music, and make-believe',
};
const MORE: Record<string, string[]> = {
  animals: ['animals'],
  food: ['food'],
  treats: ['treats'],
  home: ['home'],
  clothes: ['clothes'],
  jobs: ['jobs'],
  sports: ['sports', 'toys'],
  outdoors: ['outdoors'],
  travel: ['vehicles'],
};

const decks: (PromptDeck & { prompts: (string | PromptEntry)[] })[] = [];
const taken = new Set<string>();
for (const raw of readFileSync('scripts/puzzles/toss-around.txt', 'utf8').split('\n')) {
  const line = raw.trim();
  if (!line || line.startsWith('//')) continue;
  if (line.startsWith('==')) {
    const [id, name, , figure] = line
      .slice(2)
      .split('|')
      .map((x) => x.trim());
    decks.push({ id, name, hint: HINTS[id], figure, prompts: [] });
    continue;
  }
  const [text, rest] = line.split('|');
  const off = rest.split(',').map((x) => x.trim());
  if (off.length !== 4 || new Set(off).size !== 4)
    throw new Error(`${text} needs four different off-limits words`);
  if (taken.has(promptKey(text))) throw new Error(`${text} is listed twice`);
  taken.add(promptKey(text));
  decks[decks.length - 1].prompts.push({ text, pair: off.join(',') });
}
for (const d of decks) {
  if (!MORE[d.id]) continue;
  for (const s of partyDecks({ use: 'describe', decks: MORE[d.id], levels: [1, 2], longest: 24 }))
    for (const p of s.prompts as string[]) {
      if (taken.has(promptKey(p))) continue;
      taken.add(promptKey(p));
      d.prompts.push(p);
    }
}
writeBank('toss-around', decks);
