import { expect, it } from 'vitest';
import { IS, locate, type Sighting } from 'zolvery/locate';
import { describeMini, directRules, type MiniFrame, tryMini } from 'zolvery/runtime';
import { choicesOf, exactChoice } from '../apps/web/src/voice/choices';
import { game as thorns } from '../games/hide-the-thorns/game';
import thornsMini from '../games/hide-the-thorns/mini';
import { game as marrow } from '../games/the-missing-marrow/game';
import marrowMini from '../games/the-missing-marrow/mini';
import { nameOf, STALLS, VILLAGERS } from '../games/the-missing-marrow/rules';
import summary from '../games/the-missing-marrow/summary';
import { commonAliases, iconOf } from '../packages/kit/src/runtime/mini/facts';

const names = ['Ann', 'Sam', 'Theo', 'Priya', 'Maya', 'Omar'];

async function opening(rules: ReturnType<typeof directRules>) {
  const m = await rules.call('describe', {});
  const frames: MiniFrame[] = [];
  await tryMini(rules, m, {
    seed: '5a'.repeat(32),
    day: '2027-01-01',
    moves: 1,
    sample: 0,
    watch: false,
    each: (f) => frames.push(f),
  });
  const frame = frames[0];
  return { frame, d: describeMini(frame, { names }) };
}

/** Groups of buttons, one group under another. */
function screen(groups: [string, string[]][]): Sighting {
  return {
    w: 800,
    h: 600,
    groups: groups.map(([label]) => ({ kind: 'other', label, cols: 0 })),
    spots: groups
      .flatMap(([, labels], group) => labels.map((label, i) => ({ label, group, i })))
      .map(({ label, group, i }) => ({
        kind: 'control',
        id: '',
        label,
        text: '',
        group,
        within: -1,
        is: IS.control | IS.live,
        x: i * 60,
        y: group * 100,
        w: 50,
        h: 50,
      })),
  };
}

it('tells folding paper from folding a hand of cards', () => {
  for (const t of ['Fold', 'Fold this hand', 'Fold now', 'Fold to the bet'])
    for (const cards of [true, false]) {
      expect(iconOf({ label: t, cards })).toBe('pass');
      expect(commonAliases(t, cards)).toContain('give up');
    }
  for (const t of ['Fold the left 2 columns over', 'Fold in half', 'Fold the paper'])
    for (const cards of [true, false]) {
      expect(iconOf({ label: t, move: 'fold', cards })).toBe('move');
      expect(commonAliases(t, cards)).toEqual([]);
    }
});

it('names the folds of Hide the Thorns as the game does', async () => {
  const { frame, d } = await opening(
    directRules(thorns, undefined, undefined, undefined, thornsMini),
  );
  const folds = d.actions.filter((a) => a.move?.[0] === 'step');
  expect(folds.length).toBeGreaterThan(0);
  const list = choicesOf({ frame, seen: d, told: d });
  for (const a of folds) {
    expect(a.label).toMatch(/^Fold the /);
    expect(a.aliases).not.toContain('give up');
    expect(a.aliases).not.toContain('drop out');
    expect(exactChoice(list, a.label.toLowerCase())?.move).toEqual(a.move);
  }
  expect(exactChoice(list, 'give up')).toBeNull();
});

it('points out every step of a move in The Missing Marrow', async () => {
  const { frame, d } = await opening(
    directRules(marrow, summary, undefined, undefined, marrowMini),
  );
  const rivals = names.slice(0, frame.seats).filter((_, s) => s !== frame.me);
  const card = (c: string) => `${c}, may be hidden`;
  const seen = screen([
    ['Stalls around the green', STALLS.map(card)],
    ['Villagers', VILLAGERS.map(card)],
    ['Ask a player', rivals.map((r) => `Ask ${r}`)],
    ['', ['Solve']],
  ]);
  const find = locate(frame, d, seen);
  const shown = (a: (typeof d.actions)[number]) =>
    find(a, a.targets)?.at.map(([i]) => seen.spots[i].label);

  const asks = d.actions.filter((a) => a.move?.[0] === 'ask');
  const guesses = d.actions.filter((a) => a.move?.[0] === 'guess');
  expect(asks.length).toBeGreaterThan(0);
  expect(guesses.length).toBeGreaterThan(0);
  for (const a of asks) {
    const [stall, who, to] = a.move![1] as number[];
    expect(shown(a)).toEqual([card(nameOf(stall)), card(nameOf(who)), `Ask ${names[to]}`]);
    expect(find(a, a.targets)?.partial).toBeUndefined();
  }
  for (const a of guesses) {
    const [stall, who] = a.move![1] as number[];
    expect(shown(a)).toEqual(['Solve', card(nameOf(stall)), card(nameOf(who))]);
  }

  // Without a control for each rival, the outline stays partial.
  const fewer = locate(frame, d, { ...seen, spots: seen.spots.filter((s) => s.group < 2) });
  expect(fewer(asks[0], asks[0].targets)?.partial).toBe(true);
});
