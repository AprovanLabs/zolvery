// Proves in the rules that generated content can be played. The server and the
// build share this.
import type { CodeProof } from 'zolvery/platform';
import {
  ExecError,
  type LoggedMove,
  type Manifest,
  type Match,
  type Move,
  playBots,
  type Rules,
  RulesError,
  replayMoves,
} from 'zolvery/runtime';
import { BadAnswer } from '../assist/prompt';
import { BUDGET } from '../core/config';

export { trialConfig } from '../matches/content';

/** How content is proven playable. */
export interface Proof {
  proof: CodeProof;
  /** Moves for seat 0 that solve it, in place of the bot. */
  moves?: Move[];
  /** Replays the solution a `stepPuzzle` or `sheetPuzzle` keeps, and reads the entries. */
  thorough?: boolean;
}

const message = (e: unknown) => String((e as Error)?.message ?? e).slice(0, 500);

/** Moves that play the solution kept in the state of a `stepPuzzle` or `sheetPuzzle`. */
export function storedMoves(manifest: Pick<Manifest, 'moves'>, m: Match): Move[] | null {
  const s = m.state as any;
  if (!s || typeof s !== 'object' || !Array.isArray(s.solution)) return null;
  const has = (name: string) => manifest.moves.includes(name);
  if (has('step') && Array.isArray(s.steps)) {
    const out: Move[] = [];
    for (let i = 0; i < s.solution.length; i += 100)
      out.push(['step', [[i, s.solution.slice(i, i + 100)]]]);
    return out;
  }
  if (has('fill') && Array.isArray(s.cells) && Array.isArray(s.wrong)) {
    const fixed = new Set<number>(s.fixed ?? []);
    const fills = (s.solution as number[]).flatMap((v, i) =>
      v && v !== s.cells[i] && !fixed.has(i) ? [[i, v]] : [],
    );
    return fills.length ? [['fill', fills]] : null;
  }
  return null;
}

const byBots = (rules: Rules, m: Match) =>
  playBots(
    rules,
    { ...m, seats: m.seats.map((s) => ({ ...s, bot: 'medium' })) },
    undefined,
    BUDGET.generate.moves,
  ).catch((e) => {
    throw e instanceof RulesError || e instanceof ExecError ? e : new BadAnswer(message(e));
  });

/** Throws a `BadAnswer` unless the started match `m` passes `how`. */
export async function prove(
  rules: Rules,
  manifest: Pick<Manifest, 'moves'>,
  m: Match,
  { proof, moves, thorough = false }: Proof,
) {
  if (m.result) throw new BadAnswer('The match is over before it starts');
  if (!m.turn.length) throw new BadAnswer('Nobody can move');
  for (let seat = 0; seat < m.seats.length; seat++) await rules.call('view', { match: m, seat });
  if (proof === 'start') return;
  const given = moves ?? (thorough ? storedMoves(manifest, m) : null);
  let end: Match;
  if (given) {
    const log: LoggedMove[] = given
      .slice(0, BUDGET.generate.moves)
      .map((move) => ({ seat: 0, move }));
    const r = await replayMoves(rules, m, log);
    end = r.match;
    if (r.refused !== undefined) {
      // A custom `write` may need other fills, which the bot knows.
      if (moves) throw new BadAnswer(`The solution was refused: ${r.refused}`);
      end = await byBots(rules, m);
    } else if (!end.result && !moves && manifest.moves.includes('finish')) {
      const done = await rules.call('move', { match: end, seat: 0, move: ['finish'] });
      if (done.ok) end = done.match;
    }
  } else end = await byBots(rules, m);
  const who = given ? 'The solution' : "The game's bot";
  if (!end.result) throw new BadAnswer(`${who} couldn't finish it`);
  const won = end.result.winners.includes(0) || (thorough && end.result.coop === 'won');
  if (proof === 'win' && !won) throw new BadAnswer(`${who} couldn't solve it`);
  if (thorough) await rules.call('entries', { match: end });
}
