// A stand-in for development that matches shared words.
import { plainWords, type VoiceAsk, type VoiceScores } from 'zolvery/voice';
import type { PaidModel } from './models';

const FILLER = new Set('a an the to on in of at and my i it um uh please with'.split(' '));
const words = (s: string) =>
  plainWords(s)
    .split(' ')
    .filter((w) => w && !FILLER.has(w));

export function matchWords({ heard, choices }: VoiceAsk): VoiceScores {
  const said = [...new Set(words(heard))];
  const hits = choices.map((c) => {
    const [label, ...rest] = c.split(' (');
    const main = new Set(words(label));
    const more = new Set(words(rest.join(' ')));
    return said.reduce((n, w) => n + (main.has(w) ? 1 : more.has(w) ? 0.6 : 0), 0);
  });
  const best = Math.max(0, ...hits);
  if (!best) return { choices: hits.map(() => 0), none: 1, sure: 0 };
  const near = hits.map((h) => (h >= best * 0.8 ? 1 : 0) as number);
  const n = near.reduce((a, b) => a + b, 0);
  return { choices: near.map((x) => (x ? 0.95 / n : 0)), none: 0.05, sure: n === 1 ? 1 : 0 };
}

export const fakeDecisions = (): PaidModel => ({
  model: 'stand-in',
  reader: 'typesafe',
  quote: () => 200,
  score: async (ask) => ({ scores: matchWords(ask), cost: 100 }),
});
