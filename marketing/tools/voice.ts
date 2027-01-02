// Tries spoken commands in a game and prints what voice control does with each.
// pnpm marketing tool voice <slug> "<command>" "<command>" ... [--yes] ['{"open":{},"log":[]}']
// A command ending in "~" stays on its countdown, so the next can cancel it.
// SHOTS=<dir> saves a screenshot after each command.
import { tryVoice, quit } from 'kit';
import { dir } from '../kit/env.mjs';
const [slug, ...rest] = process.argv.slice(2);
const o = JSON.parse(rest.find((x) => x.startsWith('{')) ?? '{}');
const lines = rest.filter((x) => !x.startsWith('{')).map((x) => (x.endsWith('~') ? { say: x.slice(0, -1), hold: 0.5 } : { say: x }));
try { await tryVoice(slug, { answers: '', ...o, lines }, process.env.SHOTS && dir(process.env.SHOTS)); } finally { await quit(); }
process.exit(0);
