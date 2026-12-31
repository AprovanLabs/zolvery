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
const FRAME_MS = 20_000;
/** Moves played one after another to see whether the layout stays put. */
const STEPS = 6;

/** Moves that lead to the middle of a match, and a few more for a short one. */
async function midway(rules: Rules, config: MatchConfig) {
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
  if (!match.result) return { moves, half: moves.length };
  const half = moves.length >> 1;
  return { moves: moves.slice(0, Math.max(half, Math.min(STEPS, moves.length - 1))), half };
}

function measure(
  src: string,
  host: LocalHost,
  { width, height }: { width: number; height: number },
  middle: number,
  steps = 0,
) {
  const out: Found[] = [];
  const looks = (middle ? 2 : 1) + (steps ? 1 : 0);
  let at = 0;
  let done: (f: Found[]) => void;
  const work = new Promise<Found[]>((ok) => {
    done = ok;
  });
  const debug = async (op: string, args: Record<string, unknown>) => {
    if (op === 'step') {
      if (at < steps) await host.history!.seek(++at);
      return {};
    }
    if (op === 'next') {
      if (out.length >= looks) return { go: false };
      if (out.length === 2) {
        await host.history!.seek(0);
        return { go: true, wait: 400, steps, gap: 300 };
      }
      if (out.length) await host.history!.seek(middle);
      return { go: true, wait: 400 };
    }
    if (op === 'found') {
      out.push(readFound(args.found));
      if (out.length >= looks) setTimeout(() => done(out));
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
  const none = { moves: [] as LoggedMove[], half: 0 };
  const { moves, half } = play
    ? { moves: play.moves.slice(0, play.moves.length >> 1), half: play.moves.length >> 1 }
    : m.hasBot
      ? await midway(rules, config).catch(() => none)
      : none;
  const options = { history: true, everySeat: true, botDelayMs: 600_000 };
  const seen: { where: string; found: Found }[] = [];
  for (const size of SIZES) {
    let host: LocalHost | undefined;
    try {
      // A playthrough of an earlier version may no longer fit.
      host = await createLocalHost(rules, m, used, { ...options, replay: moves }).catch(() =>
        createLocalHost(rules, m, config, options),
      );
      const middle = Math.min(half, host.log.length);
      // One run of moves is enough to notice a restless layout.
      const steps =
        size.width === PHONE && middle && host.log.length >= 4
          ? Math.min(STEPS, host.log.length)
          : 0;
      await host.history!.seek(0);
      const [start, mid, run] = await measure(build.frame, host, size, middle, steps);
      seen.push({ where: `${size.name}, start`, found: start });
      if (mid) seen.push({ where: `${size.name}, mid-game`, found: mid });
      if (run) seen.push({ where: `${size.name}, first moves`, found: run });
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
