// The stricter checks a game passes before review. Only clear failures block.
import type { Json, Strength } from '../api';
import type { PackedGame } from '../compile';
import { needsPlaythrough, type Playthrough, REVIEW_LIMITS } from '../platform/review';
import { isSeed } from '../runtime/chance';
import { check, checkMove, copy, isDay, isInt, isObject, resolveSettings } from '../runtime/check';
import { addDays } from '../runtime/day';
import { isRegroup, resolveGroup, sampleGroups, usualName } from '../runtime/group';
import { counts } from '../runtime/manifest';
import type { LoggedMove, Manifest, Match, MatchConfig } from '../runtime/protocol';
import { type Executor, type Rules, RulesError, replayMoves, sandboxRules } from '../runtime/rules';
import { deriveSeed } from '../runtime/seed';

/** Thrown by a check that advises without blocking. */
export class Warning extends Error {}
export const warn = (message: string): never => {
  throw new Warning(message);
};

export interface ScanOptions {
  /** Names of other listed games. */
  taken?: readonly string[];
  /** True when the game was remixed from another. */
  remix?: boolean;
  /** Uploaded daily content, soonest first. */
  content?: readonly { day: string; content: Json }[];
  playthrough?: Playthrough | null;
  /** False when the caller can't know about uploads or playthroughs, as in a dry run. */
  known?: boolean;
  /** Matches bots try to finish. */
  matches?: number;
  /** Wall-clock time for these checks. */
  ms?: number;
  /** Work allowed for one call to the rules. Half of it should be enough. */
  ticks?: number;
}

export interface ScanTools {
  step(
    id: string,
    title: string,
    work: () => Promise<string | false | undefined>,
  ): Promise<boolean>;
  play(start: Match, deadline: number, strength: Strength): Promise<Match>;
  outOfTime(e: unknown): boolean;
  kindOf(e: unknown): string | undefined;
  /** The game's source files. */
  files?: Record<string, unknown>;
}

export const SCAN_MATCHES = 20;
const SCAN_MS = 12_000;
/** Matches that satisfy the check when long games run out of time. */
const FEW = 5;
const FIRST_DAY = '2026-03-01';
const DAYS = 7;

const LINK =
  /\b(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(?:com|net|org|io|gg|xyz|ru|ly|app|dev|co)\b(?:\/\S*)?/i;
// Control characters, zero-width and direction marks, and tag characters.
// Joiners inside emoji are fine.
const HIDDEN =
  /(?![\t\n\r])[\p{Cc}\u00ad\u061c\u115f\u1160\u180e\u200b\u200c\u200e\u200f\u202a-\u202e\u2060-\u206f\u3164\ufeff\uffa0\ufff9-\ufffb\u{e0000}-\u{e007f}]/u;

const OWN_AUDIO =
  /\b(?:webkit)?AudioContext\b|\bnew\s+Audio\s*\(|<audio\b|createElement\(\s*['"`]audio['"`]/;

const OWN_SWITCH =
  /^(?:(?:game|play|enable|toggle)[ _-]?)?(?:sounds?(?:[ _-]?effects)?|sfx|audio|(?:un)?mute[d]?)(?:[ _-]?(?:on|off))?$/i;

const plainName = (s: string) =>
  s
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');

/** Checks a recorded playthrough from a client. */
export function readPlaythrough(value: unknown, m: Manifest): Playthrough {
  check(
    isObject(value) && isObject(value.config) && Array.isArray(value.moves),
    'Invalid playthrough',
  );
  const c = value.config;
  check(isSeed(c.seed) && isDay(c.day), 'Invalid playthrough');
  check(
    Array.isArray(c.seats) && isInt(c.seats.length, m.seats.min, m.seats.max),
    'The playthrough has the wrong number of seats',
  );
  check(
    value.moves.length > 0 && value.moves.length <= REVIEW_LIMITS.moves,
    `A playthrough has between 1 and ${REVIEW_LIMITS.moves} moves`,
  );
  const n: number = c.seats.length;
  const config: MatchConfig = {
    seed: c.seed,
    day: c.day,
    seats: Array.from({ length: n }, (_, i) => ({ name: `Player ${i + 1}`, bot: null })),
    settings: resolveSettings(m.settings, isObject(c.settings) ? c.settings : {}),
  };
  if (m.group && c.group !== undefined) {
    const g = resolveGroup(m.group, c.group);
    config.group = { ...g, players: g.players.map((p) => ({ ...p, name: usualName(p.id) })) };
  }
  if (typeof c.daily === 'boolean') config.daily = c.daily;
  if (c.content !== undefined && c.content !== null) config.content = copy(c.content, 'Content');
  const moves = value.moves.map((x: any): LoggedMove => {
    check(isObject(x) && isInt(x.seat, 0, n - 1), 'Invalid playthrough');
    const move = checkMove(x.move);
    const list = m.group && isRegroup(move) ? move[1]?.group?.players : undefined;
    if (Array.isArray(list))
      move[1].group.players = list.map((p: any) => (isObject(p) ? { id: p.id } : {}));
    return { seat: x.seat, move };
  });
  return { config, moves };
}

async function replay(rules: Rules, start: Match, moves: LoggedMove[], deadline: number) {
  const out = await replayMoves(rules, start, moves, () => {
    if (Date.now() > deadline) throw new RulesError('The playthrough took too long to replay');
  });
  if (out.refused !== undefined)
    throw new RulesError(`Move ${out.played + 1} no longer works: ${out.refused.slice(0, 200)}`);
  return out.match;
}

/** Runs the checks for submission on a game that passed the ordinary ones. */
export async function scanGame(
  game: PackedGame,
  executor: Executor,
  o: ScanOptions,
  { step, play, outOfTime, kindOf, files = {} }: ScanTools,
) {
  const m = game.manifest;
  const known = o.known !== false;
  const deadline = Date.now() + (o.ms ?? SCAN_MS);
  const rules = sandboxRules(executor, game.rules);
  const uploaded = o.content ?? [];
  const needsContent = !!m.daily && !m.daily.generated && !m.daily.optional;
  const guide = game.guide?.trim() ?? '';

  const config = async (i: number, seats = m.seats.min): Promise<MatchConfig> => {
    const day = addDays(FIRST_DAY, i);
    const c: MatchConfig = {
      seed: await deriveSeed('zolvery-scan', String(i)),
      day,
      seats: Array.from({ length: seats }, (_, s) => ({ name: `P${s + 1}`, bot: null })),
    };
    if (needsContent) {
      const u = uploaded[i % uploaded.length];
      return { ...c, day: u.day, content: u.content, daily: true };
    }
    if (m.daily?.optional && (!m.daily.generated || seats > 1)) c.daily = false;
    if (m.group && i > 0) {
      const all = sampleGroups(m.group);
      c.group = all[(i - 1) % all.length];
    }
    return c;
  };

  const fits = await step('fit', 'Fits the catalog', async () => {
    if (m.realtime)
      throw new Error(
        "Real-time action games aren't listed for now. You can still share this one privately.",
      );
    return undefined;
  });
  if (!fits) return;

  await step('listing', 'Listing', async () => {
    const missing = [
      !game.icon && 'an icon (icon.svg, icon.png, or icon.webp)',
      !m.description.trim() && 'a description in defineGame',
      !guide && 'rules in rules.md',
    ].filter(Boolean);
    if (missing.length) throw new Error(`Add ${missing.join(', ')}`);
    return undefined;
  });

  await step('text', 'Name and text', async () => {
    const texts: [string, string][] = [
      ['The name', m.name],
      ['The description', m.description],
      ...m.boards.map((b): [string, string] => [`The leaderboard "${b.title}"`, b.title]),
    ];
    for (const [what, t] of texts) {
      if (HIDDEN.test(t)) throw new Error(`${what} has hidden characters`);
      if (LINK.test(t)) throw new Error(`${what} can't contain a link`);
    }
    if (HIDDEN.test(guide)) throw new Error('rules.md has hidden characters');
    if (LINK.test(guide)) warn('rules.md links to another site. Keep links only for credits.');
    return undefined;
  });

  await step('name', 'Original name', async () => {
    const same = o.taken?.find((t) => plainName(t) === plainName(m.name));
    if (!same) return undefined;
    if (o.remix)
      warn(`"${same}" is already listed. A name of its own helps players tell them apart.`);
    throw new Error(`"${same}" is already listed. Choose another name.`);
  });

  const noisy = Object.entries(files).find(
    ([path, body]) =>
      /\.(mp3|wav|ogg)$/i.test(path) ||
      (/\.[jt]sx?$/.test(path) &&
        !/\.test\./.test(path) &&
        typeof body === 'string' &&
        OWN_AUDIO.test(body)),
  );
  const own = Object.entries(m.settings).find(
    ([key, s]) => OWN_SWITCH.test(key) || OWN_SWITCH.test(s.label),
  );
  if (noisy || own)
    await step('sound', 'Sound', async () =>
      warn(
        noisy
          ? `${noisy[0]} brings its own audio, which ignores the player's sound setting. Use playSound or useSound from the kit.`
          : `Remove the setting "${own![1].label}". Players turn sound on or off once for every game.`,
      ),
    );

  if (m.daily) {
    await step('daily', 'Daily puzzles', async () => {
      if (needsContent && !uploaded.length) {
        if (!known) return false;
        throw new Error('Add daily content for today or a later day first');
      }
      // Chance in a game that shares only the seed may come after the start.
      const varies = m.daily!.generated && !m.daily!.seeded;
      if (varies) {
        const seen = new Set<string>();
        for (let i = 0; i < DAYS; i++) {
          const c = { ...(await config(i, m.daily!.optional ? 1 : m.seats.min)), daily: true };
          const match = await rules.call('start', c);
          seen.add(JSON.stringify([match.content, match.state]));
        }
        if (seen.size === 1) warn(`The next ${DAYS} days all start the same way`);
        else if (seen.size < DAYS - 2) warn(`Only ${seen.size} different puzzles in ${DAYS} days`);
      }
      if (!m.boards.some((b) => b.period === 'day' && counts(b, 'daily')))
        warn("No daily leaderboard. Add a board with period: 'day'.");
      if (varies) return `Varied across ${DAYS} days`;
      return m.daily!.generated ? undefined : `${uploaded.length} days uploaded`;
    });
  }

  const playable = !needsContent || uploaded.length > 0;
  let sample: Match | null = null;

  if (needsPlaythrough(m)) {
    await step('playthrough', 'Recorded playthrough', async () => {
      if (!o.playthrough) {
        if (!known) warn('Games without a bot need one full match played in the browser');
        throw new Error('Play one full match so we can check that the game ends');
      }
      const p = readPlaythrough(o.playthrough, m);
      sample = await rules.call('start', p.config);
      const end = await replay(rules, sample, p.moves, deadline);
      if (!end.result) throw new Error("The recorded match doesn't reach the end");
      await rules.call('entries', { match: end });
      await rules.call('view', { match: end, seat: 0 });
      return `${p.moves.length} moves`;
    });
  } else {
    await step('seeds', 'Many matches finish', async () => {
      if (!playable) return false;
      const want = o.matches ?? SCAN_MATCHES;
      const levels: Strength[] = ['medium', 'easy', 'hard'];
      let done = 0;
      for (; done < want; done++) {
        const seats = done % 4 === 3 ? m.seats.max : m.seats.min;
        try {
          const start = await rules.call('start', await config(done, seats));
          sample ??= start;
          const end = await play(start, deadline, levels[done % 3]);
          await rules.call('entries', { match: end });
          if (done === 0) await rules.call('view', { match: end, seat: 0 });
        } catch (e) {
          if (outOfTime(e)) break;
          if (kindOf(e) === 'busy') throw e;
          throw Object.assign(new Error(`Match ${done + 1}: ${(e as Error).message}`), {
            kind: kindOf(e),
          });
        }
      }
      if (done < Math.min(want, FEW))
        warn(`${done} of ${want} matches finished in the time allowed`);
      return `${done} matches`;
    });
  }

  await step('headroom', 'Room to spare', async () => {
    const start: Match | null = sample;
    if (!start || !o.ticks) return false;
    const half = { ticks: Math.floor(o.ticks / 2) };
    const tight = sandboxRules({ run: (p, a) => executor.run(p, a, half) }, game.rules);
    try {
      const c = o.playthrough ? readPlaythrough(o.playthrough, m).config : await config(0);
      let match = await tight.call('start', c);
      await tight.call('view', { match, seat: 0 });
      for (let i = 0; i < 6 && !match.result; i++) {
        const recorded = o.playthrough?.moves[i];
        const seat = recorded?.seat ?? match.turn[0];
        if (seat === undefined) break;
        const move = recorded?.move ?? (await tight.call('bot', { match, seat, strength: 'hard' }));
        if (!move) break;
        const next = await tight.call('move', { match, seat, move });
        if (!next.ok) break;
        match = next.match;
      }
    } catch (e) {
      if (kindOf(e) === 'budget')
        warn('Some moves use more than half the work allowed. Do less in each move.');
      throw e;
    }
    return undefined;
  });
}
