// Pure decisions behind the game page.
import type { GameDetail } from 'zolvery/platform';
import {
  fits,
  type Manifest,
  type MatchSeat,
  type Observation,
  type Period,
  playsLocally,
  resolveSettings,
  type Settings,
  type Strength,
} from 'zolvery/runtime';
import type { TableSetup } from '../app/features';

export type Opponent = Strength | 'person';

export const OPPONENTS: readonly { value: Opponent; label: string }[] = [
  { value: 'easy', label: 'Easy bot' },
  { value: 'medium', label: 'Medium bot' },
  { value: 'hard', label: 'Hard bot' },
  { value: 'person', label: 'Same device' },
];

export interface Choices {
  count: number;
  opponent: Opponent;
  settings: Settings;
}

/** Opponents for one person. `online` tables can't share a device. */
export const opponentsFor = (m: Manifest, online = false) =>
  OPPONENTS.filter((o) => (o.value === 'person' ? m.shared && !online : m.hasBot));

/** Seat counts one person can fill. */
export function countsFor(m: Manifest, online = false): number[] {
  const { min, max } = m.seats;
  const top = opponentsFor(m, online).length ? max : min;
  return Array.from({ length: top - min + 1 }, (_, i) => min + i);
}

/** Why this game can't be played on one device, or null when it can. */
export function localBlock({ manifest: m, rules }: Pick<GameDetail, 'manifest' | 'rules'>) {
  if (m.seats.min > 1 && !opponentsFor(m).length)
    return {
      title: 'This game needs other players',
      body: `Each of the ${m.seats.min} players needs a device of their own.`,
    };
  if (!rules || !playsLocally(m))
    return { title: 'Sign in to play', body: 'This game is played online.', signIn: true };
  return null;
}

/** Whether a listed game can be played on one device. */
export const canPractice = (g: Pick<GameDetail, 'manifest'>) =>
  !localBlock({ manifest: g.manifest, rules: 'unknown' });

/** Valid choices for a game, keeping whatever of `saved` still fits. */
export function choicesFor(m: Manifest, saved?: Partial<Choices> | null, online = false): Choices {
  const counts = countsFor(m, online);
  const opponents = opponentsFor(m, online).map((o) => o.value);
  const settings = resolveSettings(m.settings);
  for (const [id, def] of Object.entries(m.settings)) {
    const v = saved?.settings?.[id];
    if (fits(def, v)) settings[id] = v;
  }
  const usual = Math.max(m.seats.min, Math.min(2, counts[counts.length - 1]));
  return {
    count: saved?.count !== undefined && counts.includes(saved.count) ? saved.count : usual,
    opponent:
      saved?.opponent && opponents.includes(saved.opponent)
        ? saved.opponent
        : m.hasBot
          ? 'medium'
          : 'person',
    settings,
  };
}

export function setupFor({ count, opponent, settings }: Choices): TableSetup {
  const seats = Array.from({ length: count }, (_, i): MatchSeat => {
    if (opponent === 'person') return { name: count === 1 ? 'You' : `Player ${i + 1}`, bot: null };
    if (i === 0) return { name: 'You', bot: null };
    return { name: count > 2 ? `Bot ${i}` : 'Bot', bot: opponent };
  });
  return { seats, settings };
}

const list = new Intl.ListFormat('en', { type: 'conjunction' });

export function verdict({ result, seats }: Observation): string {
  if (!result) return '';
  if (result.label) return result.label;
  const { winners, forfeit } = result;
  const mine = seats.filter((s) => s.local);
  const me = mine.length === 1 ? mine[0].seat : -1;
  const name = (s: number) => (s === me ? 'You' : seats[s].name);
  if (forfeit !== undefined) {
    if (forfeit === me || winners.length !== 1) return `${name(forfeit)} forfeited`;
    return `${name(winners[0])} won by forfeit`;
  }
  if (seats.length === 1) return winners.length ? 'You did it' : 'Game over';
  if (!winners.length || winners.length === seats.length) return "It's a draw";
  // The player comes first: "You and Bo".
  const names = list.format([...winners].sort((a, b) => +(b === me) - +(a === me)).map(name));
  return winners.length > 1 ? `${names} tied for first` : `${names} won`;
}

export function players({ seats: { min, max } }: Pick<Manifest, 'seats'>): string {
  if (min !== max) return `${min}–${max} players`;
  return min === 1 ? '1 player' : `${min} players`;
}

export function periodName(p: Period): string {
  if (typeof p === 'object') return 'Season';
  return { day: 'Daily', week: 'Weekly', month: 'Monthly', all: 'All time' }[p];
}

/** "6h 12m" or "12m". */
export function timeLeft(ms: number): string {
  const mins = Math.max(1, Math.ceil(ms / 60_000));
  const h = Math.floor(mins / 60);
  return h ? `${h}h ${mins % 60}m` : `${mins}m`;
}

/** The game page, optionally opened in one mode. */
export const playPath = (slug: string, mode?: string) =>
  `/play/${encodeURIComponent(slug)}${mode ? `?mode=${encodeURIComponent(mode)}` : ''}`;
export const embedPath = (slug: string) => `/embed/${encodeURIComponent(slug)}`;

const attr = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const embedCode = (origin: string, slug: string, name: string) =>
  `<iframe src="${attr(origin + embedPath(slug))}" title="${attr(name)}" width="100%" height="640" style="border:0" loading="lazy"></iframe>`;
