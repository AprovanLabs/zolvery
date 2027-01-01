import {
  awaitingVotes,
  type Ballot,
  castVote,
  hasVoted,
  privateVotes,
  type Random,
  type Result,
  refuse,
  type Seat,
  seatOrder,
  votesBySeat,
} from 'zolvery';

export const CARDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
export const SQUIRE = 1;
export const KING = 10;
export const ROUNDS = 3;
/** Clashes in a round, and cards set aside for it. */
export const CLASHES = 3;
export const TOTAL = ROUNDS * CLASHES;
/**
 * Points for winning a round's first clash. Each later clash in the round is
 * worth one more. Every match shuffles the rounds.
 */
export const PRIZES = [1, 2, 3];
const DRAFTS = 6;
export const SEATS = seatOrder(2);

/** Whether card `a` beats card `b`. The Squire unhorses the King. */
export const wins = (a: number, b: number) =>
  a === SQUIRE && b === KING ? true : a === KING && b === SQUIRE ? false : a > b;

export const roundOf = (clash: number) => Math.floor(clash / CLASHES);

/** What winning clash `k` is worth by itself. */
export const prizeAt = (prizes: readonly number[], k: number) =>
  k < TOTAL ? prizes[roundOf(k)] + (k % CLASHES) : 0;

/** What each clash of round `r` is worth. */
export const prizesIn = (prizes: readonly number[], r: number) =>
  [0, 1, 2].map((i) => prizeAt(prizes, r * CLASHES + i));

/** A player's plan: three cards for each round and one held back. */
export interface Lineup {
  rounds: number[][];
  spare: number;
}

/** The cards on the table in one clash. */
export interface Clash {
  /** The card each seat played. */
  cards: number[];
  /** The spare each seat sent in, which takes its card's place. */
  spares: (number | null)[];
}

export interface Fought extends Clash {
  winner: Seat | null;
  /** Points at stake, including any carried over from ties. */
  points: number;
}

export interface State {
  prizes: number[];
  /** Suggested lineups for each seat to start from. */
  drafts: Lineup[][];
  lineups: Ballot<Lineup>[];
  picks: Ballot<number>[];
  /** A revealed clash waiting on whether to send in a spare. */
  open: Clash | null;
  asking: Seat[];
  answers: Ballot<boolean>[];
  fought: Fought[];
}

export interface View {
  prizes: number[];
  /** Whether both lineups are in. */
  started: boolean;
  /** Which seats have made the choice now due. */
  ready: boolean[];
  open: Clash | null;
  asking: Seat[];
  fought: Fought[];
  mine: {
    /** Null until this seat has chosen. */
    lineup: Lineup | null;
    /** Suggestions to choose from before then. */
    drafts: Lineup[];
    pick: number | null;
    answer: boolean | null;
  } | null;
  /** Both lineups, once the match is over. */
  lineups: Lineup[] | null;
}

export const top = (c: Clash, seat: Seat) => c.spares[seat] ?? c.cards[seat];

/** Once a spare rides in, only the higher number counts. */
export const spareWins = (spare: number, over: number) => spare > over;

export function leader(c: Clash): Seat | null {
  const a = top(c, 0);
  const b = top(c, 1);
  const beat = c.spares[0] === null && c.spares[1] === null ? wins : spareWins;
  return beat(a, b) ? 0 : beat(b, a) ? 1 : null;
}

export function scores(fought: readonly Fought[]): number[] {
  const out = [0, 0];
  for (const f of fought) if (f.winner !== null) out[f.winner] += f.points;
  return out;
}

/** Points carried over from ties. */
export function carried(fought: readonly Fought[]): number {
  const last = fought[fought.length - 1];
  return last && last.winner === null ? last.points : 0;
}

/** Points riding on the clash after `fought`. */
export const stake = (prizes: readonly number[], fought: readonly Fought[]) =>
  carried(fought) + prizeAt(prizes, fought.length);

export const spareUsed = (fought: readonly Clash[], seat: Seat) =>
  fought.some((f) => f.spares[seat] !== null);

/** Every card `seat` has shown. */
export function shown(clashes: readonly Clash[], seat: Seat): number[] {
  const out: number[] = [];
  for (const c of clashes) {
    out.push(c.cards[seat]);
    if (c.spares[seat] !== null) out.push(c.spares[seat]!);
  }
  return out;
}

/** Cards left in a lineup for the clash after `fought`. */
export function handOf(lineup: Lineup, fought: readonly Clash[], seat: Seat): number[] {
  const r = roundOf(fought.length);
  if (r >= ROUNDS) return [];
  const gone = fought.slice(r * CLASHES).map((f) => f.cards[seat]);
  return lineup.rounds[r].filter((c) => !gone.includes(c));
}

/** How strong a card is, counting the Squire's upset. */
export const worth = (c: number) => (c === SQUIRE ? 2.5 : c === KING ? 9.5 : c);

/**
 * Lineups that hold up against each other, found by letting plans compete.
 * Each digit counts from the strongest of nine cards. The first three go to
 * the richest round and the last three to the poorest.
 */
const PLANS = [
  '018345267',
  '158067234',
  '138047256',
  '178036245',
  '148056237',
  '017358246',
  '014578236',
  '015238467',
  '137028456',
  '013568247',
  '058127346',
  '018567234',
  '168027345',
  '038147256',
  '158034267',
  '136078245',
  '048125367',
  '016258347',
  '138025467',
  '018456237',
  '148023567',
  '458013267',
  '078134256',
  '568017234',
];

/** A sensible lineup, varied by `random`. */
export function suggest(prizes: readonly number[], random: Random): Lineup {
  const spare = random.pick([6, 7, 7, 8, 8, 9, 9, 10]);
  const rest = CARDS.filter((c) => c !== spare).reverse();
  const plan = random.pick(PLANS);
  const byPrize = [0, 1, 2].sort((a, b) => prizes[b] - prizes[a]);
  const rounds: number[][] = [[], [], []];
  byPrize.forEach((r, i) => {
    for (let k = 0; k < CLASHES; k++) rounds[r].push(rest[Number(plan[i * CLASHES + k])]);
  });
  return tidy({ rounds, spare });
}

export const tidy = (l: Lineup): Lineup => ({
  rounds: l.rounds.map((r) => r.slice().sort((a, b) => a - b)),
  spare: l.spare,
});

export const start = (random: Random): State => {
  const prizes = random.shuffle(PRIZES);
  return {
    prizes,
    drafts: SEATS.map(() => Array.from({ length: DRAFTS }, () => suggest(prizes, random))),
    lineups: [],
    picks: [],
    open: null,
    asking: [],
    answers: [],
    fought: [],
  };
};

const started = (s: State) => s.lineups.length === 2;
const over = (s: State) => s.fought.length === TOTAL;
const lineupOf = (s: State, seat: Seat) => votesBySeat(s.lineups, 2)[seat]!;

export function acting(s: State): Seat[] {
  if (over(s)) return [];
  if (!started(s)) return awaitingVotes(s.lineups, SEATS);
  if (s.open) return awaitingVotes(s.answers, s.asking);
  return awaitingVotes(s.picks, SEATS);
}

export function arrange(s: State, seat: Seat, l: Lineup) {
  if (started(s) || hasVoted(s.lineups, seat)) refuse('Your lineup is set');
  if (
    !l ||
    !Array.isArray(l.rounds) ||
    l.rounds.length !== ROUNDS ||
    !l.rounds.every((r) => Array.isArray(r) && r.length === CLASHES)
  )
    refuse('Give each round three cards');
  const all = [...l.rounds.flat(), l.spare];
  if (!CARDS.every((c) => all.includes(c))) refuse('Use each card once');
  castVote(s.lineups, seat, tidy(l));
  s.drafts[seat] = [];
}

/** Asks whoever is behind and holds a spare that would win. */
function offer(s: State) {
  const c = s.open!;
  const lead = leader(c);
  s.answers = [];
  s.asking = SEATS.filter((p) => {
    if (p === lead || c.spares[p] !== null || spareUsed(s.fought, p)) return false;
    return spareWins(lineupOf(s, p).spare, top(c, 1 - p));
  });
  if (!s.asking.length) settle(s);
}

function reveal(s: State, cards: number[]) {
  s.picks = [];
  s.open = { cards, spares: [null, null] };
  offer(s);
}

function settle(s: State) {
  const c = s.open!;
  s.fought.push({ ...c, winner: leader(c), points: stake(s.prizes, s.fought) });
  s.open = null;
  s.asking = [];
  s.answers = [];
  // The last card of a round plays itself.
  if (s.fought.length % CLASHES === CLASHES - 1)
    reveal(
      s,
      SEATS.map((p) => handOf(lineupOf(s, p), s.fought, p)[0]),
    );
}

export function play(s: State, seat: Seat, card: number) {
  if (!started(s) || s.open || over(s)) refuse('Not now');
  if (!handOf(lineupOf(s, seat), s.fought, seat).includes(card))
    refuse("That card isn't in this round");
  castVote(s.picks, seat, card);
  if (s.picks.length === 2) reveal(s, votesBySeat(s.picks, 2) as number[]);
}

export function sendSpare(s: State, seat: Seat, yes: boolean) {
  if (!s.open || !s.asking.includes(seat)) refuse("You can't use your spare now");
  if (typeof yes !== 'boolean') refuse('Use your spare or keep it');
  castVote(s.answers, seat, yes);
  if (s.answers.length < s.asking.length) return;
  const said = votesBySeat(s.answers, 2);
  const senders = SEATS.filter((p) => said[p]);
  if (!senders.length) return settle(s);
  for (const p of senders) s.open.spares[p] = lineupOf(s, p).spare;
  offer(s);
}

export function outcome(s: State): Result | null {
  if (!over(s)) return null;
  const [a, b] = scores(s.fought);
  return { winners: a === b ? [] : [a > b ? 0 : 1] };
}

export function see(s: State, seat: Seat | null): View {
  const on = started(s);
  const due: Ballot<unknown>[] = !on ? s.lineups : s.open ? s.answers : s.picks;
  const set = privateVotes(s.lineups, seat)[0]?.vote ?? null;
  return {
    prizes: s.prizes,
    started: on,
    ready: SEATS.map((p) => hasVoted(due, p)),
    open: s.open,
    asking: s.asking,
    fought: s.fought,
    mine:
      seat === null
        ? null
        : {
            lineup: set,
            drafts: s.drafts[seat],
            pick: privateVotes(s.picks, seat)[0]?.vote ?? null,
            answer: privateVotes(s.answers, seat)[0]?.vote ?? null,
          },
    lineups: over(s) ? (votesBySeat(s.lineups, 2) as Lineup[]) : null,
  };
}
