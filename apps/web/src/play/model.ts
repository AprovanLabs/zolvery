// Pure decisions behind the game page.
import { canPractice, localNeed } from 'zolvery/browse';
import { type GameDetail, groupWords, playerCount, playersOf } from 'zolvery/platform';
import {
  coopHeadline,
  coopVerdict,
  counts,
  fits,
  type Group,
  type GroupLimits,
  isOpen,
  isVersus,
  type Manifest,
  type MatchSeat,
  type Observation,
  ranks,
  resolveGroup,
  resolveSettings,
  type Settings,
  SQUAD,
  type Strength,
  seatCounts,
  squadControl,
  tableMinimum,
  teamOf,
  winningTeam,
} from 'zolvery/runtime';
import type { TableSetup } from '../app/features';
import { names } from '../app/format';

/** The `mode` slots see on the setup screen. */
export const SETUP = 'setup';

export type Opponent = Strength | 'person';

export const LEVELS: readonly { value: Strength; label: string }[] = [
  { value: 'easy', label: 'Easy' },
  { value: 'medium', label: 'Medium' },
  { value: 'hard', label: 'Hard' },
];

export const levelName = (s: Strength) => LEVELS.find((l) => l.value === s)!.label;

const OPPONENTS: readonly Opponent[] = [...LEVELS.map((l) => l.value), 'person'];

export interface Choices {
  count: number;
  opponent: Opponent;
  settings: Settings;
  /** Who plays, in a game with a `group`. */
  group?: Group;
}

/** The group a player chose before, or as much of it as still fits. */
function groupFor(l: GroupLimits, saved?: Group): Group {
  const tries = saved
    ? [saved, { scoring: saved.scoring, players: saved.players }, { scoring: saved.scoring }]
    : [];
  for (const t of tries)
    try {
      return resolveGroup(l, t);
    } catch {}
  return resolveGroup(l);
}

/** Opponents for one person. `online` tables can't share a device. */
export const opponentsFor = (m: Manifest, online = false) =>
  OPPONENTS.filter((o) => (o === 'person' ? m.shared && !online : m.hasBot));

/** Seat counts one person can fill. `every` offers them all, as in a preview. */
export function countsFor(m: Manifest, online = false, every = false): number[] {
  if (!opponentsFor(m, online).length) return [m.seats.min];
  // In a real-time team game, more seats are for more people.
  if (m.teams && isVersus(m) && !every) return [m.seats.min];
  return seatCounts(m);
}

/** "2 v 2" for a game with teams. */
export const sidesOf = (m: Pick<Manifest, 'teams'>, seats: number) =>
  m.teams ? m.teams.map(() => seats / m.teams!.length).join(' v ') : String(seats);

/** Why this game can't be played on one device, or null when it can. */
export function localBlock({ manifest: m, rules }: Pick<GameDetail, 'manifest' | 'rules'>) {
  const need = localNeed(m);
  if (need === 'online')
    return {
      title: 'This game is played online',
      body: 'Open a table and play with others, each on a device of their own.',
    };
  if (need === 'players')
    return {
      title: 'This game needs other players',
      body: `Each of the ${playersOf(m).min} players needs a device of their own.`,
    };
  if (!rules || need === 'content')
    return { title: 'Sign in to play', body: 'This game is played online.', signIn: true };
  return null;
}

export { canPractice };

/** Valid choices for a game, keeping whatever of `saved` still fits. */
export function choicesFor(
  m: Manifest,
  saved?: Partial<Choices> | null,
  online = false,
  every = false,
): Choices {
  const counts = countsFor(m, online, every);
  const opponents = opponentsFor(m, online);
  const settings = resolveSettings(m.settings);
  for (const [id, def] of Object.entries(m.settings)) {
    const v = saved?.settings?.[id];
    if (fits(def, v)) settings[id] = v;
  }
  // Teammates are welcome, but a cooperative game that seats one starts alone.
  const usual = m.coop
    ? m.seats.min
    : Math.max(m.seats.min, Math.min(2, counts[counts.length - 1]));
  return {
    count: saved?.count !== undefined && counts.includes(saved.count) ? saved.count : usual,
    opponent:
      saved?.opponent && opponents.includes(saved.opponent)
        ? saved.opponent
        : m.hasBot
          ? 'medium'
          : 'person',
    settings,
    ...(m.group ? { group: groupFor(m.group, saved?.group) } : {}),
  };
}

export function setupFor({ count, opponent, settings, group }: Choices): TableSetup {
  const seats = Array.from({ length: count }, (_, i): MatchSeat => {
    if (opponent === 'person') return { name: count === 1 ? 'You' : `Player ${i + 1}`, bot: null };
    if (i === 0) return { name: 'You', bot: null };
    return { name: count > 2 ? `Bot ${i}` : 'Bot', bot: opponent };
  });
  return { seats, settings, ...(group ? { group } : {}) };
}

/** The choices behind a table, such as one left unfinished. */
export function choicesOf(m: Manifest, { seats, settings, group }: TableSetup): Choices {
  const bot = seats.find((s) => s.bot)?.bot;
  const opponent = bot ?? (seats.length > 1 ? 'person' : undefined);
  return choicesFor(m, { count: seats.length, opponent, settings, group });
}

/** What setup calls the other seats and how well the computer plays them. */
export function seatWords(m: Manifest, count: number) {
  const many = count > 2;
  if (m.coop)
    return {
      others: many ? 'Teammates' : 'Teammate',
      level: 'Teammate skill',
    };
  const taken = Object.values(m.settings).some((d) => /difficulty/i.test(d.label));
  return {
    others: many ? 'Opponents' : 'Opponent',
    level: taken ? 'Computer level' : 'Difficulty',
  };
}

const company = (m: Manifest, count: number, level: Strength) =>
  m.coop
    ? `${levelName(level)} computer ${count > 2 ? 'teammates' : 'teammate'}`
    : `${levelName(level)} computer`;

/** "6 players in 3 teams". */
const groupOf = (g: Group) =>
  g.players.length && g.teams.length
    ? `${playerCount(g.players.length)} in ${g.teams.length} teams`
    : groupWords(g);

/** A chosen option, with its setting's name where a bare number or switch wouldn't say enough. */
const chosen = (label: string, option: string) =>
  /^(\d+|on|off)$/i.test(option) ? `${label}: ${option.toLowerCase()}` : option;

/** Lowers the capital of a phrase that follows another. Names such as "South America" keep theirs. */
const inList = (t: string) =>
  /^\p{Lu}[^\p{Lu}]*$/u.test(t) ? t.charAt(0).toLowerCase() + t.slice(1) : t;

/**
 * A few phrases on a table, ready to read as one list: "3 players", "hard
 * computer", "one hand". Of the game's own settings it names the first and any
 * other left off its default.
 */
export function summarize(m: Manifest, { count, opponent, settings, group }: Choices): string[] {
  const parts: string[] = [];
  if (group) parts.push(groupOf(group));
  else if (m.squad && m.teams) parts.push(sidesOf(m, m.squad.size * m.teams.length));
  else if (countsFor(m).length > 1)
    parts.push(count === 1 ? 'Solo' : m.teams ? sidesOf(m, count) : playerCount(count));
  if (count > 1) parts.push(opponent === 'person' ? 'Pass and play' : company(m, count, opponent));
  if (m.squad?.choice)
    parts.push(
      squadControl(m.squad, settings) === 'switch' ? 'Switching on' : 'Permanent teammates',
    );
  let first = true;
  for (const [id, def] of Object.entries(m.settings))
    if (def.type === 'choice' && !(m.squad && id === SQUAD)) {
      const o = def.options.find((x) => x.value === settings[id]);
      if (o && (first || o.value !== def.default)) parts.push(chosen(def.label, o.label));
      first = false;
    }
  return parts.map((t, i) => (i ? inList(t) : t));
}

export function verdict({ result, seats, group }: Observation, teams?: readonly string[]): string {
  if (!result) return '';
  if (result.label) return result.label;
  const { winners, forfeit } = result;
  const mine = seats.filter((s) => s.local);
  const me = mine.length === 1 ? mine[0].seat : -1;
  const name = (s: number) => (s === me ? 'You' : seats[s].name);
  const team =
    teams && seats.length > teams.length ? winningTeam(winners, seats.length, teams.length) : -1;
  if (team >= 0) {
    const who =
      me < 0 ? teams![team] : teamOf(me, teams!.length) === team ? 'Your team' : teams![team];
    if (forfeit === undefined) return `${who} won`;
    return who === 'Your team' ? 'Your team won by forfeit' : `${name(forfeit)} forfeited`;
  }
  if (forfeit !== undefined) {
    if (forfeit === me || winners.length !== 1) return `${name(forfeit)} forfeited`;
    return `${name(winners[0])} won by forfeit`;
  }
  // A group around one device shares a single seat.
  if (result.coop)
    return (mine.length ? coopVerdict : coopHeadline)(result, group ? 2 : seats.length);
  if (seats.length === 1) return winners.length ? 'You did it' : 'Game over';
  if (!winners.length || winners.length === seats.length) return "It's a draw";
  // The player comes first: "You and Bo".
  const who = names([...winners].sort((a, b) => +(b === me) - +(a === me)).map(name));
  return winners.length > 1 ? `${who} tied for first` : `${who} won`;
}

/** The game page, optionally opened in one mode. */
export const playPath = (slug: string, mode?: string, more?: Record<string, string>) =>
  `/play/${encodeURIComponent(slug)}${mode ? `?${new URLSearchParams({ mode, ...more })}` : ''}`;
/** The page with a game's full leaderboards. */
export function boardsPage(slug: string, board?: string, vote = false, day?: string) {
  const q = new URLSearchParams();
  if (board) q.set('board', board);
  if (vote) q.set('vote', '1');
  if (day) q.set('day', day);
  return `/boards/${encodeURIComponent(slug)}${q.size ? `?${q}` : ''}`;
}

export const contentPage = (slug: string) => `${boardsPage(slug)}/content`;

export const embedPath = (slug: string) => `/embed/${encodeURIComponent(slug)}`;

const attr = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const embedCode = (origin: string, slug: string, name: string) =>
  `<iframe src="${attr(origin + embedPath(slug))}" title="${attr(name)}" width="100%" height="640" style="border:0" loading="lazy"></iframe>`;

const EVERY: Record<string, string> = {
  day: 'starts over each day',
  week: 'starts over each week',
  month: 'starts over each month',
  all: 'covers all time',
};

/** Which online matches count on a game's leaderboards, as Markdown for the end of its rules. */
export function rankedNote(m: Manifest): string {
  if (!ranks(m, 'online')) return '';
  const boards = m.boards.filter((b) => counts(b, 'online'));
  const lines = boards.map((b) => {
    const facts = [typeof b.period === 'string' && EVERY[b.period]];
    // With more than two players a forfeit leaves no single winner.
    if (b.kind === 'score' && b.forfeits && m.teams?.length === 2) facts.push('counts forfeits');
    else if (b.kind === 'score' && b.forfeits && tableMinimum(m) === 2)
      facts.push(m.seats.max > 2 ? 'counts forfeits between two players' : 'counts forfeits');
    const said = facts.filter(Boolean).join(' and ');
    return `- **${b.title}**${said ? ` ${said}.` : ''}`;
  });
  return [
    '## Leaderboards',
    `Online matches count only at ranked tables. ${canPractice({ manifest: m }) ? "Casual tables and local games don't count." : "Casual tables don't count."}`,
    lines.join('\n'),
  ].join('\n\n');
}

/** How a group changes during a match, as Markdown for the end of its rules. */
export function groupNote({ group: g, settings }: Manifest): string {
  if (!g?.changes) return '';
  const more = (g.anytime ?? []).map((id) => settings[id].label).join(' and ');
  const teams = g.scoring.includes('teams');
  const lines = [];
  if (g.scoring.some((s) => !isOpen(g, s)))
    lines.push(
      `Between turns, open Players (under More in the top bar) to ${teams ? 'add or remove names and players, or switch teams' : 'add or remove players or fix names'}.${more ? ` ${more} can change there too.` : ''}`,
    );
  if (more && isOpen(g, 'together') && g.scoring.includes('together'))
    lines.push(
      `When everyone plays together, ${more} can change in Settings (under More in the top bar).`,
    );
  return lines.length ? `## During a game\n\n${lines.join(' ')}` : '';
}
