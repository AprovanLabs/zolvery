// Spoken words and routes become moves in the path games.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Game, Json, Mini } from 'zolvery';
import { coordsOf, IS, locate, type Sighting } from 'zolvery/locate';
import {
  answerMini,
  createLocalHost,
  describeMini,
  directRules,
  type MiniAnswered,
  miniFrame,
  miniSession,
  showMini,
} from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { areaFollow, areaReading, openGuesses } from '../apps/web/src/voice/answers';
import { readLetters, readRoute, readWord } from '../apps/web/src/voice/areas/path-read';
import type { AreaReading, AreaStep } from '../apps/web/src/voice/areas/types';
import { choicesOf, type Moment } from '../apps/web/src/voice/choices';
import { createControl } from '../apps/web/src/voice/control';
import { game as clover } from '../games/cloverknot/game';
import cloverMini from '../games/cloverknot/mini';
import { patch } from '../games/cloverknot/patch';
import { words as cloverWords } from '../games/cloverknot/rules';
import { game as gem } from '../games/gemcount/game';
import { decode, spell } from '../games/gemcount/gems';
import gemMini from '../games/gemcount/mini';
import { game as pairs } from '../games/join-the-pairs/game';
import pairsMini from '../games/join-the-pairs/mini';
import { game as foot, words as footWords } from '../games/spellfoot/game';
import footMini from '../games/spellfoot/mini';
import { endOf, find, NEAR, trace, valley, write } from '../games/spellfoot/valley';
import { miniCrossPlays } from '../packages/kit/src/mini/areas/path';
import type { Draft } from '../packages/kit/src/runtime/drafts';
import { checkPath } from '../packages/kit/src/runtime/mini/areas/path';
import { moved } from '../packages/kit/src/runtime/mini/select';

const labelOf = (r: MiniAnswered) => r.label;

/** A match played by speaking to its mini view. */
async function table(game: Game, mini: Mini, o: Parameters<typeof play>[1] = {}) {
  const rules = directRules(game, undefined, undefined, undefined, mini);
  const m: any = await play(rules, o);
  let draft: Draft | undefined;
  let step: AreaStep | null = null;
  const seat = () => m.turn[0] ?? 0;
  const view = () => showMini(rules, m.manifest, m.match, seat(), { draft });
  const moment = async (): Promise<Moment> => {
    const frame = miniFrame(m.manifest, m.match, seat(), await view(), { draft });
    const seen = describeMini(frame, { names: ['Ann', 'Bo'] });
    return { frame, seen, told: seen };
  };
  const hear = async (heard: string): Promise<AreaReading | null> => {
    const at = await moment();
    let r = (step && areaFollow(step, at, heard)) || areaReading('read', at, choicesOf(at), heard);
    step = r && 'go' in r && r.go.next && 'area' in r.go.next ? r.go.next.area : null;
    const g = r ? null : openGuesses(at, heard)[0];
    if (g) r = { answer: g.a, value: g.values[0] };
    return r;
  };
  const resolve = async (id: string, value: Json): Promise<MiniAnswered[]> => {
    const got = await answerMini(rules, m.match, await m.view(seat()), seat(), id, value, draft);
    if (!got.ok) throw new Error(got.reason);
    return got.results;
  };
  const say = async (heard: string) => {
    const r = await hear(heard);
    if (!r || !('answer' in r)) throw new Error(`"${heard}" read as ${r && Object.keys(r)}`);
    return resolve(r.answer.answer!.id, r.value);
  };
  const take = async (r: MiniAnswered) => {
    const next = moved(await view(), {}, r.move).draft;
    if (next) draft = next;
    else {
      await m.move(r.move);
      draft = undefined;
    }
  };
  const go = async (heard: string, k = 0) => {
    const r = (await say(heard))[k];
    await take(r);
    return labelOf(r);
  };
  return { m, view, moment, hear, say, go, take, resolve };
}

describe('reading words', () => {
  const d = { is: 'word' as const, min: 4, max: 7, verbs: ['walk'] };
  it('finds the word in what was said', () => {
    expect(readWord('Stone.', d)).toEqual({ words: ['stone'] });
    expect(readWord("I'll play the word stone please", d)).toEqual({
      words: ['stone'],
      sure: true,
    });
    expect(readWord('walk stone', d)?.words).toEqual(['stone']);
    expect(readWord('S-T-O-N-E', d)?.words).toEqual(['stone']);
    expect(readWord('spell s t o n e', d)?.words).toEqual(['stone']);
    expect(readWord('8', d)?.words).toEqual(['eight']);
    expect(readWord('8', { ...d, min: 3 })?.words).toEqual(['eight', 'ate']);
    expect(readWord('night', d)?.words).toEqual(['night', 'knight']);
    expect(readWord('sun set', d)).toEqual({ words: ['sunset'], loose: true });
  });
  it('leaves commands and chatter alone', () => {
    for (const t of ['hint', 'clear', 'okay', 'what is going on here', 'no'])
      expect(readWord(t, d), t).toBeNull();
    expect(readWord('spell clear', d)?.words).toEqual(['clear']);
    expect(readWord('clear', d, true)?.words).toEqual(['clear']);
    expect(readWord('spell elephant', d)?.words).toEqual(['elephant']);
  });
  it('reads where a word goes', () => {
    const g = {
      ...d,
      rows: 12,
      cols: 11,
      takes: ['way' as const, 'through' as const],
      on: ['stone'],
    };
    expect(readWord('train down', g)?.where).toEqual({ way: 'down' });
    expect(readWord('train across in row five', g)?.where).toEqual({ way: 'across', row: 5 });
    expect(readWord('play train at row 6, column 5', g)?.where).toEqual({ row: 6, col: 5 });
    expect(readWord('train through stone', g)?.where).toEqual({ through: 'stone' });
    expect(readWord('in column 5 play train', g)).toMatchObject({
      words: ['train'],
      where: { col: 5 },
    });
    expect(readWord('column 5', { ...g, held: 'train' })).toMatchObject({
      words: [],
      where: { col: 5 },
    });
    expect(readWord('column 5', g)).toBeNull();
    const s = {
      ...d,
      rows: 7,
      cols: 6,
      takes: ['side' as const],
      sides: { finish: 'up' as const },
    };
    expect(readWord('rope to the finish', s)?.where).toEqual({ side: 'up' });
    expect(readWord('rope landing on row 2 column 3', s)?.where).toEqual({ row: 2, col: 3 });
  });
  it('reads letters to swap', () => {
    const l = { is: 'letters' as const, rack: 'kvvaeiou', verbs: ['swap', 'trade'] };
    expect(readLetters('swap k and v', l)).toBe('kv');
    expect(readLetters('swap two Vs', l)).toBe('vv');
    expect(readLetters('trade the letter kay', l)).toBe('k');
    expect(readLetters('swap all my letters', l)).toBe(l.rack);
    expect(readLetters('swap everything', l)).toBe(l.rack);
    expect(readLetters('swap letters', l)).toBeNull();
    expect(readLetters('swap', l)).toBeNull();
    expect(readLetters('k v', l)).toBeNull();
    expect(readLetters('k v', l, true)).toBe('kv');
  });
});

describe('reading routes', () => {
  const d = {
    is: 'route' as const,
    rows: 5,
    cols: 5,
    starts: [
      [0, 4],
      [5, 9],
      [10, 14],
    ],
  };
  it('reads directions and counts', () => {
    const legs = [
      { go: 'right', n: 2 },
      { go: 'down', n: 1 },
    ];
    for (const t of [
      '3 right 2 down 1',
      'three, right two, then down',
      'draw 3 two right and one down',
      'move number three 2 squares right then down one square',
    ])
      expect(readRoute(t, d), t).toEqual({ pair: 3, legs });
    expect(readRoute('2 up all the way', d)).toEqual({ pair: 2, legs: [{ go: 'up', n: 0 }] });
    expect(readRoute('2 all the way up', d)).toEqual({ pair: 2, legs: [{ go: 'up', n: 0 }] });
    expect(readRoute('the left 2 down 3', d)).toEqual({
      pair: 2,
      side: 'left',
      legs: [{ go: 'down', n: 3 }],
    });
    expect(readRoute('from row 1, column 1 to row 1, column 4', d)).toEqual({
      from: 0,
      legs: [{ to: 3 }],
    });
    expect(readRoute('erase 2', d)).toEqual({ pair: 2, legs: [], erase: true });
    expect(readRoute('connect 2', d)).toEqual({ pair: 2, legs: [], join: true });
    expect(readRoute('3', d)).toEqual({ only: { pair: 3 } });
    expect(readRoute('clear', d)).toBeNull();
    expect(readRoute('give me a hint', d)).toBeNull();
    expect(readRoute('back', d)).toBeNull();
  });
  it('carries on a path under way', () => {
    expect(readRoute('down 2', { ...d, going: 1 })).toEqual({ legs: [{ go: 'down', n: 2 }] });
    expect(readRoute('two down', { ...d, going: 1 })).toEqual({ legs: [{ go: 'down', n: 2 }] });
    expect(readRoute('back 2', { ...d, going: 1 })).toEqual({ legs: [{ back: 2 }] });
    expect(readRoute('down 2', d)).toHaveProperty('say');
  });
});

describe('gemcount', () => {
  const content = 'cartonesilpmadguber ......55....4....5. 73456 gc83 gcdeh';
  it('collects gems with spoken words', async () => {
    const t = await table(gem, gemMini, { content });
    expect(JSON.stringify(await t.view())).not.toMatch(/stone|badge/i);
    await expect(t.say('spell quiz')).rejects.toThrow(/No touching letters spell QUIZ/);
    await expect(t.say('spell cat')).rejects.toThrow(/too short/);
    await expect(t.say(spell(t.m.state.letters, decode('0489')))).rejects.toThrow(/misses/);
    expect(await t.say('zz zz')).toEqual([]);
    expect(await t.go('stone')).toMatch(/^Spell STONE for \d gems?$/);
    await t.go('b a i t');
    await t.go('collect badge');
    expect(t.m.result?.winners).toEqual([0]);
    expect((await t.moment()).seen.actions).toEqual([]);
  });
});

describe('spellfoot', () => {
  const at = valley.at;
  const ROPE = [at(5, 1), at(5, 2), at(4, 2), at(3, 2)];
  const LAMP = [at(2, 2), at(1, 2), at(0, 2), at(0, 3)];
  const content = write('~~mp~~~~a~~~~~l~~~~~epe~~~pra~~roh~~~e~~~~', at(6, 1), [ROPE, LAMP]);
  it('walks and finishes', async () => {
    const t = await table(foot, footMini, { content });
    await expect(t.say('lamp')).rejects.toThrow(/No letters from here spell LAMP/);
    await t.go('rope');
    await t.go('pear');
    await t.go('hope');
    await t.go('lamp to the finish');
    expect(t.m.result).toBeNull();
    const { actions } = (await t.moment()).seen;
    expect(actions[0]).toMatchObject({ move: ['finish'] });
    expect(actions.some((a) => a.kind === 'answer')).toBe(false);
  });
  it('offers each landing and takes the one named', async () => {
    for (let k = 0; k < 40; k++) {
      const t = await table(foot, footMini, { seed: `s${k}`, daily: false });
      const { letters, start } = t.m.state;
      const by = new Set<string>();
      find(footWords.common, letters, NEAR[start], (_, x) => {
        by.add(x);
      });
      const w = [...by].find((x) => {
        const n = trace({ letters, start, steps: [] }, x).length;
        return n === 2 || n === 3;
      });
      if (!w) continue;
      const ways = trace({ letters, start, steps: [] }, w);
      const got = await t.say(`spell ${w}`);
      expect(got).toHaveLength(ways.length);
      const end = endOf(ways[1]);
      const one = await t.say(`${w} to row ${valley.row(end) + 1}, column ${valley.col(end) + 1}`);
      expect(one).toHaveLength(1);
      expect(endOf(one[0].move[1][0][1][0])).toBe(end);
      return;
    }
    throw new Error('No valley with two landings');
  });
});

describe('cloverknot', () => {
  const ready = async (rack = 'reainost') => {
    const t = await table(clover, cloverMini);
    Object.assign(t.m.state, {
      board: patch.lay(patch.blank, patch.span(patch.grid.at(5, 3), 'stone', 'across')!),
      clovers: [patch.grid.at(7, 4)],
      racks: [rack, 'abcdefgh'],
    });
    return t;
  };
  it('lays a word where it fits', async () => {
    const t = await ready();
    expect(JSON.stringify(await t.view())).not.toMatch(/train/i);
    await expect(t.say('spell zzz')).rejects.toThrow(/word list/);
    await expect(t.say('puppy')).rejects.toThrow(/doesn't fit/);
    const got = await t.say('train');
    expect(got.map(labelOf)).toContain('Play TRAIN down from row 6, column 5 for 13');
    await expect(t.say('train across')).rejects.toThrow(/fits elsewhere/);
    await t.go('play train through stone in column 5');
    expect(t.m.state.scores[0]).toBe(13);
  });
  it('holds a word with many places until one is named', async () => {
    const rack = 'aeiortns';
    const t = await ready(rack);
    const ways = (w: string) => miniCrossPlays(patch, t.m.state.board, rack, w, cloverWords);
    const w = cloverWords.common.all(3).find((x) => ways(x).length > 3)!;
    const [held] = await t.say(`play ${w}`);
    expect(held).toMatchObject({ move: [expect.any(String), { word: w }], quick: true });
    await t.take(held);
    const c = ways(w)[0].cells[0];
    const got = await t.say(`row ${patch.grid.row(c) + 1}, column ${patch.grid.col(c) + 1}`);
    expect(got.length).toBeGreaterThan(0);
    await t.take(got[0]);
    expect(t.m.state.turns).toBe(1);
  });
  it('swaps letters after a yes', async () => {
    const t = await ready();
    const [r] = await t.say('swap r and n');
    expect(r.move).toEqual(['swap', 'rn']);
    expect(r.caution).toBe('Swapping uses your turn');
    await expect(t.say('swap k')).rejects.toThrow(/don't have/);
    await t.take(r);
    expect(t.m.state.turns).toBe(1);
  });
});

describe('join the pairs', () => {
  // Each row holds one pair.
  const content = '1..12..23..34..4';
  it('draws whole paths', async () => {
    const t = await table(pairs, pairsMini, { content });
    expect(await t.go('1 right 3')).toBe('Draw 1 right 3');
    await expect(t.say('2 down')).rejects.toThrow(/Another number/);
    await t.go('join 2');
    expect(await t.hear('3')).toHaveProperty('go');
    await t.go('right 2');
    await t.go('right');
    await t.go('erase 3');
    await t.go('from row 3, column 1 to row 3, column 4');
    await t.go('4 all the way right');
    expect(t.m.result?.winners).toEqual([0]);
  });
  it('asks which end when both could go', async () => {
    // 1 . 2 . .
    // 2 . . 1 .
    // . 3 . 3 .
    // . . . . .
    // 4 . . . 4
    const t = await table(pairs, pairsMini, { content: '1.2..2..1..3.3......4...4' });
    const got = await t.say('3 down');
    expect(got.map(labelOf)).toEqual(['Draw the left 3 down 1', 'Draw the right 3 down 1']);
    expect(await t.go('the right 3 down 1 left 1')).toBe('Draw 3 down 1, left 1');
    await t.go('back');
    expect(t.m.state.steps.at(-1)).toEqual([13, 18]);
  });
});

it.each([
  ['gemcount', gem, gemMini],
  ['spellfoot', foot, footMini],
  ['cloverknot', clover, cloverMini],
  ['join-the-pairs', pairs, pairsMini],
] as [string, Game, Mini][])('%s gives samples that work', async (_, game, mini) => {
  for (const seed of ['a', 'b', 'c']) {
    const t = await table(game, mini, { seed, daily: false });
    const v = await t.view();
    expect(checkPath(v.cues!.path)).toEqual(v.cues!.path);
    const [a] = v.answers!;
    expect(a.sample).toBeDefined();
    const [r] = await t.resolve(a.id, a.sample!);
    await t.take(r);
    expect(t.m.match.seq).toBe(1);
  }
});

it('leaves other games alone', async () => {
  const at = { seen: { actions: [], groups: [], sides: [] } } as unknown as Moment;
  expect(areaReading('read', at, [], 'spell stone')).toBeNull();
});

it('outlines paths and labels the grid', async () => {
  const t = await table(pairs, pairsMini, { content: '1.2..2..1..3.3......4...4' });
  const { frame, seen: d } = await t.moment();
  const seen: Sighting = {
    w: 400,
    h: 400,
    groups: [{ kind: 'grid', label: 'Pairs board', cols: 5 }],
    spots: Array.from({ length: 25 }, (_, i) => ({
      kind: 'cell',
      id: `${i}`,
      label: '',
      text: '',
      group: 0,
      within: -1,
      is: IS.control | IS.live,
      x: 60 + (i % 5) * 50,
      y: 60 + Math.floor(i / 5) * 50,
      w: 48,
      h: 48,
    })),
  };
  const find = locate(frame, d, seen);
  const a = { kind: 'move' as const, label: 'Draw', targets: [] };
  expect(find(a, [13, 18, 17, 16], true)).toEqual({
    at: [
      [13, 18],
      [18, 16],
    ],
  });
  expect(coordsOf(frame, d, seen).labels).toHaveLength(10);
});

describe('through voice control', () => {
  afterEach(() => vi.useRealTimers());
  it('plays without the model', async () => {
    vi.useFakeTimers();
    const rules = directRules(pairs, undefined, undefined, undefined, pairsMini);
    const m = await rules.call('describe', {});
    const host = await createLocalHost(rules, m, {
      seed: 'ab'.repeat(32),
      day: '2027-01-01',
      seats: [{ name: 'Ann', bot: null }],
      daily: true,
      content: '1..12..23..34..4',
    });
    const session = miniSession(host);
    const asks: unknown[] = [];
    const c = createControl({
      host,
      game: m.name,
      look: async () => {
        const { frame } = await session.look(rules, m, host.get());
        const seen = describeMini(frame, { names: ['Ann'] });
        return { frame, seen, told: seen };
      },
      session,
      decide: async (ask) => {
        asks.push(ask);
        return { kind: 'miss' };
      },
      recognizer: null,
      wait: () => 1500,
      once: () => false,
      over: () => false,
      explain: (e) => (e as Error).message,
    });
    const say = async (t: string) => {
      c.hear(t);
      await vi.advanceTimersByTimeAsync(1600);
    };
    c.start();
    await vi.advanceTimersByTimeAsync(0);
    const steps = () => (host.match.state as { steps: number[][] }).steps;
    await say('one');
    await say('right two');
    await say('right');
    expect(steps()).toEqual([
      [0, 1, 2],
      [0, 1, 2, 3],
    ]);
    await say('undo');
    expect(steps()).toHaveLength(1);
    expect(asks).toEqual([]);
  });
});
