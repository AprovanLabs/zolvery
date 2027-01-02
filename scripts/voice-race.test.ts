// What voice control reads of the moves in a race.
import { describe, expect, it } from 'vitest';
import { describeMini, directRules, type Match, observe, observedMini } from 'zolvery/runtime';
import { choicesOf, seatNames, situationOf } from '../apps/web/src/voice/choices';
import { game as ur } from '../games/royal-game-of-ur/game';
import urMini from '../games/royal-game-of-ur/mini';
import { game as uckers } from '../games/uckers/game';
import uckersMini from '../games/uckers/mini';
import { type MiniRaceMove, raceWords } from '../packages/kit/src/mini/race';

const facts = (moves: MiniRaceMove[]) =>
  raceWords({ voice: true }, moves).map((w) => w.about ?? []);

async function open(game: any, mini: any) {
  const rules = directRules(game, undefined, undefined, undefined, mini);
  const m = await rules.call('describe', {});
  const match: Match = await rules.call('start', {
    seed: '5a'.repeat(32),
    day: '2027-01-01',
    daily: false,
    seats: [1, 2].map((i) => ({ name: `Player ${i}`, bot: null })),
  });
  const look = async (voice = true) => {
    const me = match.turn[0];
    const seen = await observe(rules, match, me, [me]);
    const { frame } = await observedMini(rules, m, seen, { voice });
    const d = describeMini(frame, { names: seatNames(2), people: true });
    const moment = { frame, seen: d, told: d };
    const texts = choicesOf(moment).map((c) => c.text);
    return { d, texts, situation: situationOf(moment) };
  };
  return { rules, match, look };
}

async function arranged(mine: number[], theirs: number[], dice: number[]) {
  const g = await open(uckers, uckersMini);
  const four = (l: number[]) => [0, 1, 2, 3].map((i) => l[i] ?? -1);
  Object.assign(g.match.state as object, {
    at: [...four(mine), ...four(theirs)],
    turn: 0,
    dice,
    passed: [],
    spent: [],
    last: null,
  });
  g.match.turn = [0];
  return g;
}

describe('races by voice', () => {
  it('ranks only the pieces on the board', () => {
    const [enter, back, mid, front] = facts([
      { step: -1, enters: true },
      { step: 2 },
      { step: 5 },
      { step: 9 },
    ]);
    expect(enter).toEqual(['brings a new piece into play']);
    expect(back[0]).toMatch(/rearmost/);
    expect(mid[0]).toMatch(/middle/);
    expect(front[0]).toMatch(/leading/);
    expect(facts([{ step: 3 }, { step: 3 }])).toEqual([[], []]);
  });

  it('says how far each move goes', async () => {
    const { look } = await arranged([3, 12], [], [4, 6]);
    const { d, texts, situation } = await look();
    const find = (t: string) => texts.find((x) => x.includes(t))!;
    expect(find('square 4 to square 8')).toMatch(/moves 4 forward.*rearmost/);
    expect(find('square 13 to square 23')).toMatch(
      /moves 10 forward, both dice, the total of 4 and 6.*leading/,
    );
    expect(find('Launch')).toMatch(/brings a new piece into play; uses the 6/);
    expect(find('Launch')).not.toMatch(/rearmost/);
    // Every move earns the extra roll, so it tells none apart.
    expect(texts.join()).not.toMatch(/another roll/);
    expect(texts.join()).not.toMatch(/from the left|furthest forward/);
    for (const a of d.actions) expect(a.targets).toHaveLength(2);
    expect(situation).toContain('Square 13, your piece');
    expect(situation).not.toContain('empty');
  });

  it('tells a whole stack from one piece of it', async () => {
    const { look } = await arranged([10, 10, 24], [], [2, 2]);
    const { texts } = await look();
    expect(texts.find((x) => x.startsWith('Move stack'))).toMatch(/both together/);
    expect(texts.find((x) => x.startsWith('Move piece on square 11'))).toMatch(/splits the stack/);
  });

  it('leaves the widget as it was', async () => {
    const { look } = await arranged([3, 12], [], [4, 6]);
    const { d, texts } = await look(false);
    expect(d.groups.some((g) => g.kind === 'choices')).toBe(true);
    expect(texts.join()).not.toMatch(/forward/);
  });

  it('reads both ends of a move in the Royal Game of Ur', async () => {
    const { rules, match, look } = await open(ur, urMini);
    for (let n = 0; n < 60; n++) {
      const { d, texts } = await look();
      if (texts.some((t) => /rearmost/.test(t)) && texts.some((t) => t.startsWith('Enter'))) {
        expect(texts.find((t) => t.startsWith('Enter'))).not.toMatch(/rearmost/);
        for (const a of d.actions) expect(a.targets).toHaveLength(2);
        return;
      }
      const seat = match.turn[0];
      const move = await rules.call('bot', { match, seat, strength: 'medium' });
      const r = await rules.call('move', { match, seat, move: move! });
      if (!r.ok) break;
      Object.assign(match, r.match);
    }
    throw new Error('No such turn came up');
  });
});
