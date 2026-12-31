import { describe, expect, it } from 'vitest';
import { followSuit, type Play, type PlayingCard, type Suit, trickWinner } from 'zolvery';
import { play } from 'zolvery/test';
import { game, puzzles } from './game';
import {
  beaten,
  best,
  cardOf,
  checked,
  type Deal,
  distinctDays,
  forDay,
  indexOf,
  legal,
  made,
  play as playCard,
  reachable,
  read,
  type State,
  sizeOf,
  start,
  type Table,
  TRIES,
  tableOf,
  trumpIndex,
  write,
} from './rules';
import {
  over as beats,
  choices,
  maskOf,
  rankIndex,
  Solver,
  suitIndex,
  TooLong,
  winnerOf,
} from './solver';

// You hold every spade and partner every diamond, so all five tricks are yours.
const SURE = '5N 0 AKQJT.-.-.- -.-.AKQJT.- -.-.-.AKQJT -.AKQJT.-.-';
const FOUR = '4S 1:AC A9.T.T.QT T.QJ.AKQ.- KJ.K9.J9.- Q.A.-.AKJ9';

const LEVELS = ['easy', 'medium', 'hard'] as const;

function seeded(seed: number) {
  let x = seed;
  return (n: number) => {
    x = (x * 16807) % 2147483647;
    return x % n;
  };
}

const now = (s: State) => tableOf(s.deal, s.played);
const over = (d: Deal, t: Table) => made(d, t) || beaten(d, t);

function finish(s: State, pick: (d: Deal, t: Table) => PlayingCard) {
  for (let t = now(s); !over(s.deal, t); t = now(s)) playCard(s, pick(s.deal, t));
  return made(s.deal, now(s));
}

/** Leads its highest card and wins as cheaply as it can, as the generator checks. */
function naive(d: Deal, t: Table): PlayingCard {
  const trump = trumpIndex(d.trump);
  const trick = t.trick.map((p) => indexOf(p.card));
  const leader = t.trick.length ? t.trick[0].seat : t.turn;
  const open = choices(
    t.hands.map((h) => maskOf(h.map(indexOf))),
    leader,
    trick,
    trump,
  );
  const low = (l: number[]) => l.reduce((a, b) => (rankIndex(b) < rankIndex(a) ? b : a));
  if (!trick.length) return cardOf(open.reduce((a, b) => (rankIndex(b) > rankIndex(a) ? b : a)));
  const w = winnerOf(leader, trick, trump);
  if (w % 2 === 0) return cardOf(low(open));
  const top = trick[(w - leader) & 3];
  const wins = open.filter((c) => beats(c, top, suitIndex(trick[0]), trump));
  return cardOf(low(wins.length ? wins : open));
}

/** The most tricks hands 0 and 2 can take, trying every card. */
function brute(hands: PlayingCard[][], turn: number, trick: Play[], trump: Suit | null): number {
  if (!hands[turn].length) return 0;
  let out = turn % 2 ? 99 : -1;
  for (const card of followSuit(hands[turn], trick)) {
    const next = hands.map((h, i) => (i === turn ? h.filter((c) => c !== card) : h));
    const plays = [...trick, { seat: turn, card }];
    let v: number;
    if (plays.length < 4) v = brute(next, (turn + 1) % 4, plays, trump);
    else {
      const w = trickWinner(plays, { trump })!.seat;
      v = (w % 2 ? 0 : 1) + brute(next, w, [], trump);
    }
    out = turn % 2 ? Math.min(out, v) : Math.max(out, v);
  }
  return out;
}

describe('six tricks', () => {
  it('reads and writes deals', () => {
    const d = read(FOUR);
    expect(d).toMatchObject({ target: 4, trump: 'S', leader: 1, opening: 'AC' });
    expect(write(d)).toBe(FOUR);
    expect(write(read(puzzles.get('hard', 3)))).toBe(puzzles.get('hard', 3));
    expect(() => read('nonsense')).toThrow(/form/);
    expect(() => read(SURE.replace('AKQJT', 'AKQJ'))).toThrow(/five or six/);
    expect(() => read(SURE.replace('AKQJT', 'AKQJJ'))).toThrow(/once/);
    expect(() => read(SURE.replace('AKQJT', 'AKQJ9'))).toThrow(/tens to aces/);
    expect(() => read(SURE.replace('5N', '6N'))).toThrow(/at most 5/);
    expect(() => read(SURE.replace(' 0 ', ' 1:AS '))).toThrow(/opening/);
    expect(() => checked(read(SURE.replace(' 0 ', ' 1:AC ')))).toThrow(/can't make 5/);
  });

  it('solves small endings exactly', () => {
    const rand = seeded(7);
    const trumps: (Suit | null)[] = [null, 'S', 'H', 'D'];
    for (let i = 0; i < 16; i++) {
      const deck = [...Array(24).keys()].map(cardOf);
      for (let k = 23; k > 0; k--) {
        const j = rand(k + 1);
        [deck[k], deck[j]] = [deck[j], deck[k]];
      }
      const hands = [0, 1, 2, 3].map((h) => deck.slice(h * 3, h * 3 + 3));
      const trump = trumps[i % 4];
      const leader = (i >> 2) % 4;
      const solver = new Solver(trumpIndex(trump));
      const masks = hands.map((h) => maskOf(h.map(indexOf)));
      expect(solver.most(masks, leader, [])).toBe(brute(hands, leader, [], trump));
      // Partway through a trick.
      const card = hands[leader][0];
      const rest = hands.map((h) => h.filter((c) => c !== card));
      const trick = [{ seat: leader, card }];
      expect(
        solver.most(
          rest.map((h) => maskOf(h.map(indexOf))),
          leader,
          [indexOf(card)],
        ),
      ).toBe(brute(rest, (leader + 1) % 4, trick, trump));
    }
    expect(() => new Solver(-1, 5).makes([63, 63 << 6, 0x3f000, 0xfc0000], 0, [], 3)).toThrow(
      TooLong,
    );
  });

  it('keeps a long supply of distinct daily deals', () => {
    const days = distinctDays(puzzles);
    expect(days).toBeGreaterThanOrEqual(700);
    const seen = new Set<string>();
    const two = (n: number) => String(n).padStart(2, '0');
    let i = 0;
    for (let m = 0; i < days; m++) {
      const lengths = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
      for (let d = 1; d <= lengths[m % 12] && i < days; d++, i++)
        seen.add(forDay(puzzles, `${2029 + Math.floor(m / 12)}-${two((m % 12) + 1)}-${two(d)}`));
    }
    expect(seen.size).toBe(days);
    expect(sizeOf(read(forDay(puzzles, '2027-01-04')))).toBe(5); // Monday
    expect(sizeOf(read(forDay(puzzles, '2027-01-09')))).toBe(6); // Saturday
  });

  it('rewards thought over simple play', () => {
    const rand = seeded(11);
    let wins = 0;
    let lucky = 0;
    let played = 0;
    for (const level of LEVELS)
      for (let i = 0; i < 4; i++) {
        const d = checked(read(puzzles.get(level, i * 37)));
        expect(d.target).toBeGreaterThanOrEqual(3);
        expect(finish(start(d, null), naive)).toBe(false);
        if (finish(start(d, null), (x, t) => best(x, t).card)) wins++;
        if (finish(start(d, null), (_, t) => legal(t)[rand(legal(t).length)])) lucky++;
        played++;
      }
    expect(wins).toBe(played);
    expect(lucky).toBeLessThanOrEqual(3);
  });

  it('defends without a slip', () => {
    const d = read(puzzles.get('medium', 5));
    const s = start(d, null);
    const t = now(s);
    const slip = legal(t).find((c) => !reachable(d, tableOf(d, [...s.played, c])))!;
    playCard(s, slip);
    const after = now(s);
    expect(after.turn % 2 === 0 || beaten(d, after)).toBe(true);
    expect(reachable(d, after)).toBe(false);
  });

  it('refuses cards out of turn or out of suit', async () => {
    const m = await play(game, { content: FOUR });
    expect(m.state.played).toEqual(['AC']);
    expect(await m.refused(['play', 'AS'])).toMatch(/partner/);
    expect(await m.refused(['retry'])).toMatch(/first/);
    expect(await m.refused(['hint'])).toMatch(/practice/);
    expect(await m.refused(['play', 'KH'])).toMatch(/Follow suit with clubs/);
  });

  it('ranks a deal made on the second try', async () => {
    const m = await play(game, { content: SURE, daily: true });
    await m.move(['play', 'AS']);
    await m.move(['retry']);
    expect(m.state).toMatchObject({ tries: 2, played: [] });
    for (const r of 'AKQJT') {
      await m.move(['play', `${r}S` as PlayingCard]);
      await m.move(['play', `${r}D` as PlayingCard]);
    }
    expect(m.result).toEqual({ winners: [0], label: 'Made in 2 tries' });
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);
  });

  it('shows a winning line after the last try', async () => {
    const text = puzzles.get('easy', 0);
    const d = read(text);
    const m = await play(game, { content: text, daily: true });
    for (let i = 1; i <= TRIES; i++) {
      if (i > 1) await m.move(['retry']);
      for (let t = now(m.state); !over(d, t); t = now(m.state)) await m.move(['play', naive(d, t)]);
      expect(m.state.line === null).toBe(i < TRIES);
    }
    expect(m.result).toEqual({ winners: [], label: 'Out of tries' });
    expect(made(d, tableOf(d, m.state.line!))).toBe(true);
    expect(await m.entries()).toHaveLength(0);
  });

  it('gives hints in practice', async () => {
    const m = await play(game, { daily: false, settings: { level: 'easy' }, seed: 'hint' });
    const d = m.state.deal;
    expect(sizeOf(d)).toBe(5);
    await m.move(['hint']);
    expect(legal(now(m.state))).toContain(m.state.hint);
    const slip = legal(now(m.state)).find((c) => !reachable(d, tableOf(d, [...m.state.played, c])));
    if (slip) {
      await m.move(['play', slip]);
      expect(m.state.hint).toBeNull();
      if (!beaten(d, now(m.state))) {
        await m.move(['hint']);
        expect(m.state).toMatchObject({ hint: null, lost: true });
      }
    }
  });

  it('lets a bot finish', async () => {
    const m = await play(game, { daily: false });
    await m.autoplay();
    expect(m.result?.winners).toEqual([0]);
  });
});
