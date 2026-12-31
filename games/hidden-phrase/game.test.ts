import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game, phrases } from './game';
import { mask, parse, write } from './phrase';

const content = "Food: that's the way, pal";

describe('hidden phrase', () => {
  it('holds sound, distinct phrases', () => {
    const all = phrases();
    expect(all.length).toBeGreaterThanOrEqual(200);
    for (const p of all) expect(parse(write(p))).toEqual(p);
    expect(new Set(all.map((p) => p.text)).size).toBe(all.length);
  });

  it('shows punctuation and hides letters', async () => {
    expect(mask("it's on, pal", 't')).toBe("_t'_ __, ___");
    const m = await play(game, { content, daily: true });
    await m.move(['guess', 'T']);
    expect((await m.view(0)).shown).toBe("t__t'_ t__ ___, ___");
    expect(await m.refused(['guess', 't'])).toMatch(/already/);
    expect(await m.refused(['guess', 'ab'])).toMatch(/letter/);
    expect(await m.refused(['guess', 3])).toMatch(/letter/);
  });

  it('ranks solves by misses', async () => {
    const m = await play(game, { content, daily: true });
    for (const c of 'zthaeswypl') await m.move(['guess', c]);
    expect(m.result).toEqual({ winners: [0], label: 'Solved with 1 miss' });
    expect(await m.entries()).toMatchObject([{ board: 'today', value: 1 }]);
  });

  it('reveals the phrase after six misses', async () => {
    const m = await play(game, { content, daily: true });
    for (const c of 'bcdfgj') await m.move(['guess', c]);
    expect(m.result).toEqual({ winners: [], label: 'Out of misses' });
    expect((await m.view(0)).shown).toBe("that's the way, pal");
    expect(await m.entries()).toEqual([]);
  });

  it('rejects bad content and lets the bot solve', async () => {
    await expect(play(game, { content: 'no category', daily: true })).rejects.toThrow();
    const m = await play(game, { daily: true, day: '2026-05-01' });
    await m.autoplay();
    expect(m.result?.winners).toEqual([0]);
  });
});
