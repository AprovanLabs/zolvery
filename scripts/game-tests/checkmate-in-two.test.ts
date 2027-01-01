import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CHESS_ART, chessPosition, puzzleBank } from 'zolvery';
import { distinctDays, forDay, readPuzzle, solves } from '../../games/checkmate-in-two/rules';
import { search } from '../../games/checkmate-in-two/supply';
import { ART } from '../../games/chess/art';
import { moveName, Position } from '../../games/chess/chess';
import { generate, same } from '../puzzles/checkmate-in-two/make';

const bank = puzzleBank(readFileSync('games/checkmate-in-two/puzzles.txt', 'utf8'));
const LEVELS = ['easy', 'medium', 'hard'] as const;
const all = LEVELS.flatMap((l) =>
  Array.from({ length: bank.count(l) }, (_, i) => {
    const [text, line] = bank.get(l, i).split('=');
    return { puzzle: readPuzzle(text), line: line.split(' ') };
  }),
);

describe('shared chess', () => {
  it('draws the same pieces as Chess', () => {
    expect(CHESS_ART).toEqual(ART);
  });

  it('allows the same moves as Chess', () => {
    const starts = [
      'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
      'rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 3',
      'n1n5/PPPk4/8/8/8/8/4Kppp/5N1N b - - 0 1',
      ...all.filter((_, i) => i % 20 === 0).map((p) => p.puzzle.fen),
    ];
    let seed = 7;
    for (const fen of starts) {
      const ours = chessPosition(fen);
      const theirs = new Position(fen);
      for (let ply = 0; ply < 30; ply++) {
        const legal = theirs.legal();
        expect(ours.moves().map((m) => m.name)).toEqual(legal.map(moveName));
        expect(ours.fen()).toBe(theirs.fen());
        expect(ours.inCheck()).toBe(theirs.inCheck());
        if (!legal.length) break;
        seed = (seed * 16807) % 2147483647;
        const m = legal[seed % legal.length];
        theirs.make(m);
        ours.play(moveName(m));
      }
    }
  });
});

describe('checkmate in two', () => {
  it('has distinct puzzles that all end in checkmate', () => {
    expect(new Set(all.map((p) => same(p.puzzle.fen))).size).toBe(all.length);
    for (const { puzzle, line } of all) expect(solves(puzzle, line), puzzle.fen).toBe(true);
  });

  it('has exactly one solution to each sampled puzzle', () => {
    for (const { puzzle, line } of all.filter((_, i) => i % 6 === 0)) {
      const found = search(puzzle, 400_000);
      expect(found?.[0], puzzle.fen).toBe(line[0]);
    }
  });

  it('repeats no daily puzzle early', () => {
    const days = distinctDays(bank);
    const seen = new Set<string>();
    for (let i = 0; i < days; i++)
      seen.add(forDay(bank, new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10)));
    expect(seen.size).toBe(days);
  });

  it('generates the same puzzle from the same seed', () => {
    for (const level of LEVELS) {
      const text = generate('a', level);
      expect(generate('a', level)).toBe(text);
      expect(generate('b', level)).not.toBe(text);
      const [p, line] = text.split('=');
      expect(solves(readPuzzle(p), line.split(' '))).toBe(true);
    }
  });
});
