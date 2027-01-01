import { describe, expect, it } from 'vitest';
import { blankDrawing, encodeDrawing, type Settings, textProblem } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import {
  bank,
  GUESS,
  MAX_SEATS,
  MAX_TEXT,
  MIN_SEATS,
  OFFERS,
  roundsFor,
  stepsOf,
  THEMES,
} from './rules';
import summary from './summary';

const sketch = (k: number) =>
  encodeDrawing({
    width: 320,
    height: 320,
    strokes: [{ points: [10 + k, 20, 100 + k, 150, 200, 60 + k] }],
  });

/** The largest drawing that fits in `room` characters. */
function huge(room: number) {
  const points: number[] = [];
  for (let i = 0; 9 + (i - 1) * 2 + 2 <= room; i++) points.push(i % 2 ? 40 : 20, 100 + (i % 7));
  return encodeDrawing({ width: 320, height: 320, strokes: [{ points }] });
}

const start = (seats = 4, settings: Settings = {}) => play(game, { seats, settings });
type M = Awaited<ReturnType<typeof start>>;

async function round(m: M) {
  const r = m.state.relay.round;
  for (const i of [...m.turn]) {
    if (r % 2) await m.move(['guess', `guess ${i} in ${r}`], i);
    else await m.move(['draw', { drawing: sketch(i + r * 10), prompt: i % OFFERS }], i);
  }
}
async function finish(m: M) {
  while (m.state.phase === 'draw' || m.state.phase === 'guess') await round(m);
}

describe('Doodles Astray', () => {
  it('plays only online, on the server', async () => {
    const m = await start();
    expect(m.manifest).toMatchObject({ onlineOnly: true, serverHosted: true, hasBot: false });
    expect(m.manifest.boards).toEqual([]);
    expect(m.turn).toEqual([0, 1, 2, 3]);
  });

  it('has a large supply of prompts', () => {
    expect(bank.size).toBeGreaterThan(900);
    expect(bank.decks.map((d) => ({ value: d.id, label: d.name }))).toEqual(THEMES);
    for (const d of bank.decks) {
      expect(d.ids.length).toBeGreaterThanOrEqual(MAX_SEATS * OFFERS);
      // A player who guesses a prompt word for word can send it.
      for (const p of d.ids) expect(textProblem(bank.text(p), GUESS), bank.text(p)).toBeNull();
    }
  });

  it('deals different prompts from the chosen theme', async () => {
    const m = await start(MAX_SEATS, { theme: 'weather' });
    const all = m.state.offers.flat();
    expect(new Set(all).size).toBe(MAX_SEATS * OFFERS);
    const from = new Set(bank.deck('weather')!.ids.map((p) => bank.text(p)));
    for (const p of all) expect(from.has(p)).toBe(true);
  });

  it('keeps submissions hidden until everyone is ready', async () => {
    const m = await start();
    const mine = sketch(1);
    await m.move(['draw', { drawing: mine, prompt: 2 }], 0);
    expect(m.turn).toEqual([1, 2, 3]);
    const v = await m.view(0);
    expect(v.mine).toBe(mine);
    expect(v.chose).toBe(m.state.offers[0][2]);
    for (const other of [1, 2, 3, null]) {
      const seen = await m.view(other);
      expect(seen.ready).toEqual([true, false, false, false]);
      const text = JSON.stringify(seen);
      expect(text).not.toContain(mine);
      for (const o of m.state.offers[0]) expect(text).not.toContain(o);
    }
    await m.refused(['draw', { drawing: mine, prompt: 0 }], 0);
  });

  it('passes each entry one seat along and shows only the latest', async () => {
    const m = await start();
    await round(m);
    expect((await m.view(1)).given).toBe(sketch(0));
    expect((await m.view(0)).given).toBe(sketch(3));
    await round(m);
    const v = await m.view(2);
    expect(v.phase).toBe('draw');
    expect(v.given).toBe('guess 1 in 1');
    expect(JSON.stringify(v)).not.toContain(m.state.starts[0]);
    expect(JSON.stringify(v)).not.toContain(sketch(0));
  });

  it('reveals chains step by step, then opens them all', async () => {
    const m = await start();
    await finish(m);
    expect(m.state.phase).toBe('reveal');
    expect((await m.view(2)).chains).toEqual([{ owner: 0, start: m.state.starts[0], links: [] }]);
    await m.move(['next', 0], 0);
    expect(await m.refused(['next', 0], 1)).toMatch(/already/);
    expect((await m.view(2)).chains[0].links).toEqual([{ by: 0, kind: 'draw', text: sketch(0) }]);
    const total = 4 * stepsOf(4);
    for (let i = 1; i < total; i++) await m.move(['next', i], i % 4);
    expect(m.result).toEqual({ winners: [], label: '4 chains revealed', coop: 'done' });
    const { chains } = await m.view(3);
    expect(chains).toHaveLength(4);
    expect(chains[3].links.map((l) => l.by)).toEqual([3, 0, 1, 2]);
    expect(chains[3].links[3].text).toBe('guess 2 in 3');
  });

  it('shows watchers nothing players made', async () => {
    const m = await start();
    await round(m);
    expect((await m.summary(summary))?.note).toBe('Round 2 of 4');
    expect((await m.view(null)).given).toBeNull();
    await finish(m);
    expect((await m.summary(summary))?.note).toBe('Revealing chain 1 of 4');
    expect((await m.view(null)).chains).toEqual([]);
    await m.move(['skip']);
    expect(m.result).not.toBeNull();
    expect((await m.view(null)).chains).toEqual([]);
  });

  it('refuses bad moves', async () => {
    const m = await start();
    const drawing = sketch(1);
    for (const bad of [null, 'x', [], {}, { drawing }, { drawing, prompt: 3 }])
      await m.refused(['draw', bad], 0);
    await m.refused(['draw', { drawing: 'nope', prompt: 0 }], 0);
    await m.refused(['draw', { drawing: blankDrawing(), prompt: 0 }], 0);
    await m.refused(['draw', { drawing: huge(m.state.room + 10), prompt: 0 }], 0);
    await m.refused(['guess', 'a cat'], 0);
    await m.refused(['next', 0], 0);
    await m.refused(['skip'], 0);
    await round(m);
    for (const bad of [
      7,
      '   ',
      '\u200b',
      'a\u202ecat',
      'x'.repeat(MAX_TEXT + 1),
      'see www.example.org',
      'visit example.com',
      'me@example',
      'a shit cat',
      'call 555 123 4567',
    ])
      await m.refused(['guess', bad], 0);
    await m.move(['guess', '  three   little\npigs '], 0);
    expect((await m.view(0)).mine).toBe('three little pigs');
  });

  it('takes prompts players write', async () => {
    const m = await start(3, { theme: 'own' });
    expect((await m.view(0)).offers).toEqual([]);
    await m.refused(['draw', { drawing: sketch(0), prompt: 0 }], 0);
    await m.move(['draw', { drawing: sketch(0), prompt: 'A sofa on skis' }], 0);
    expect((await m.view(0)).chose).toBe('A sofa on skis');
  });

  it('carries on without absent players', async () => {
    const m = await start();
    await m.move(['draw', { drawing: sketch(0), prompt: 0 }], 0);
    await m.move(['draw', { drawing: sketch(1), prompt: 0 }], 1);
    const offer = m.state.offers[2];
    await m.carryOn(0);
    expect(m.state.relay.round).toBe(1);
    expect(offer).toContain(m.state.starts[2]);
    expect(m.turn).toEqual([0, 1, 2, 3]);
    // Whoever holds a chain nobody drew starts it.
    expect(await m.view(3)).toMatchObject({ phase: 'draw', given: m.state.starts[2] });
    expect(await m.view(1)).toMatchObject({ phase: 'guess', given: sketch(0) });
    await m.refused(['guess', 'a cat'], 3);
    await m.refused(['draw', { drawing: sketch(3) }], 1);
    await m.move(['draw', { drawing: sketch(3) }], 3);
    await m.move(['guess', 'a cat'], 1);
    await m.carryOn(3);
    expect(await m.view(2)).toMatchObject({ phase: 'draw', given: 'a cat' });
    expect(await m.view(3)).toMatchObject({ phase: 'guess', given: sketch(1) });
    await m.move(['draw', { drawing: sketch(2) }], 2);
    await m.move(['guess', 'a dog'], 3);
    await m.carryOn();
    await m.move(['guess', 'a cow'], 1);
    await m.carryOn();
    expect(m.state.phase).toBe('reveal');

    // Chain 3 was never drawn, so three chains show.
    expect(await m.view(0)).toMatchObject({ total: 3, at: 0, within: 0, length: 3 });
    expect((await m.summary(summary))?.note).toBe('Revealing chain 1 of 3');
    const steps = stepsOf(3) + stepsOf(2) + stepsOf(2);
    for (let i = 0; i < steps; i++) {
      expect(m.state.phase).toBe('reveal');
      await m.move(['next', i], 0);
    }
    expect(m.result?.label).toBe('3 chains revealed');
    const { chains } = await m.view(0);
    expect(chains.map((c) => c.owner)).toEqual([0, 1, 2]);
    expect(chains[0].links.map((l) => [l.by, l.kind])).toEqual([
      [0, 'draw'],
      [1, 'guess'],
      [2, 'draw'],
    ]);
    expect(chains[2].dealt).toBe(true);
    expect(chains[2].links.map((l) => l.by)).toEqual([3, 1]);
  });

  it('gives a prompt to an absent writer', async () => {
    const m = await start(3, { theme: 'own' });
    await m.move(['draw', { drawing: sketch(0), prompt: 'A sofa on skis' }], 0);
    await m.carryOn();
    for (const p of m.state.starts) expect(textProblem(p, GUESS)).toBeNull();
    expect((await m.view(2)).given).toBe(m.state.starts[1]);
  });

  it('ends every chain on a guess', () => {
    for (let n = MIN_SEATS; n <= MAX_SEATS; n++)
      for (const l of ['short', 'standard', 'long']) {
        const r = roundsFor(n, l);
        expect(r % 2).toBe(0);
        expect(r).toBeGreaterThanOrEqual(4);
        expect(r).toBeLessThanOrEqual(Math.max(4, n));
      }
  });

  it('fits the largest drawings of the largest table', async () => {
    const m = await start(MAX_SEATS, { length: 'long' });
    const drawing = huge(m.state.room);
    expect(drawing.length).toBeGreaterThan(m.state.room - 4);
    let logged = 0;
    const send = async (move: any, seat: number) => {
      logged += JSON.stringify(move).length;
      await m.move(move, seat);
    };
    while (m.state.phase !== 'reveal')
      for (const i of [...m.turn])
        await send(
          m.state.phase === 'draw'
            ? ['draw', { drawing, prompt: 0 }]
            : ['guess', 'ж'.repeat(MAX_TEXT)],
          i,
        );
    await send(['skip'], 0);
    expect(JSON.stringify(m.state).length).toBeLessThan(160_000);
    expect(JSON.stringify(await m.view(0)).length).toBeLessThan(160_000);
    expect(logged).toBeLessThan(160_000);
  });
});
