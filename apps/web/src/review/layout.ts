// Checking a game's layout in this browser.
import {
  type CheckResult,
  LAYOUT_CHECKS,
  type Playthrough,
  type ScanBuild,
} from 'zolvery/platform';
import {
  createLocalHost,
  deriveSeed,
  type LocalHost,
  type LoggedMove,
  type MatchConfig,
  type Rules,
} from 'zolvery/runtime';
import { offscreen } from '../app/GameFrame';
import { localRules } from '../app/local';
import { type Found, needsContent, readFound, summarize, trial } from './model';

export const PHONE = 360;
export const DESKTOP = 900;
const SIZES = [
  { name: 'Phone', width: PHONE, height: 640 },
  { name: 'Desktop', width: DESKTOP, height: 760 },
];
const MOST = 60;
const THINK_MS = 3000;
const FRAME_MS = 15_000;

/** Moves that lead to the middle of a match. */
async function midway(rules: Rules, config: MatchConfig): Promise<LoggedMove[]> {
  let match = await rules.call('start', config);
  const moves: LoggedMove[] = [];
  const until = Date.now() + THINK_MS;
  while (!match.result && moves.length < MOST && Date.now() < until) {
    const seat = match.turn[0];
    if (seat === undefined) break;
    const move = await rules.call('bot', { match, seat, strength: 'medium' });
    if (!move) break;
    const step = await rules.call('move', { match, seat, move });
    if (!step.ok) break;
    match = step.match;
    moves.push({ seat, move });
  }
  return match.result ? moves.slice(0, moves.length >> 1) : moves;
}

function measure(
  src: string,
  host: LocalHost,
  { width, height }: { width: number; height: number },
  middle: number,
) {
  const out: Found[] = [];
  let done: (f: Found[]) => void;
  const work = new Promise<Found[]>((ok) => {
    done = ok;
  });
  const debug = async (op: string, args: Record<string, unknown>) => {
    if (op === 'next') {
      if (out.length >= (middle ? 2 : 1)) return { go: false };
      if (out.length) await host.history!.seek(middle);
      return { go: true, wait: 400 };
    }
    if (op === 'found') {
      out.push(readFound(args.found));
      if (out.length >= (middle ? 2 : 1)) setTimeout(() => done(out));
    }
    return {};
  };
  return offscreen(src, host, work, FRAME_MS, { width, height, debug });
}

const skipped = (detail: string): CheckResult[] => [
  { id: 'board', title: LAYOUT_CHECKS.board, status: 'skip', detail },
];

/** Renders the game at phone and desktop sizes, at the start and mid-game. */
export async function scanLayout(build: ScanBuild, day: string): Promise<CheckResult[]> {
  const m = build.manifest;
  if (m.realtime) return skipped('Real-time games are checked by playing them');
  if (needsContent(m) && !build.content) return skipped('Needs daily content first');
  const rules = localRules(build.rules);
  const config = trial(m, await deriveSeed('zolvery-layout', '1'), day, build.content);
  const play: Playthrough | null = m.hasBot ? null : build.playthrough;
  const used = play?.config ?? config;
  const moves = play
    ? play.moves.slice(0, play.moves.length >> 1)
    : m.hasBot
      ? await midway(rules, config).catch(() => [])
      : [];
  const options = { history: true, everySeat: true, botDelayMs: 600_000 };
  const seen: { where: string; found: Found }[] = [];
  for (const size of SIZES) {
    let host: LocalHost | undefined;
    try {
      // A playthrough of an earlier version may no longer fit.
      host = await createLocalHost(rules, m, used, { ...options, replay: moves }).catch(() =>
        createLocalHost(rules, m, config, options),
      );
      const middle = host.log.length;
      await host.history!.seek(0);
      const [start, mid] = await measure(build.frame, host, size, middle);
      seen.push({ where: `${size.name}, start`, found: start });
      if (mid) seen.push({ where: `${size.name}, mid-game`, found: mid });
    } catch (e) {
      return [
        {
          id: 'errors',
          title: LAYOUT_CHECKS.errors,
          status: 'warn',
          detail: `${size.name}: ${(e as Error).message}`.slice(0, 300),
        },
      ];
    } finally {
      host?.close();
    }
  }
  return summarize(seen);
}
