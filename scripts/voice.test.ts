// Voice control describes matches from what one device sees.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { locate } from 'zolvery/locate';
import { suitsVoice } from 'zolvery/platform';
import {
  describeMini,
  directRules,
  type Match,
  type MiniSetup,
  observe,
  observedMini,
  seatMini,
  tryMini,
} from 'zolvery/runtime';
import { readAsk, VOICE_ICONS } from 'zolvery/voice';
import { choicesOf, seatNames, situationOf, within } from '../apps/web/src/voice/choices';
import { gridChoice } from '../apps/web/src/voice/local';
import { ICONS } from '../packages/kit/src/runtime/mini/check';

const games = join(import.meta.dirname, '../games');
const slugs = readdirSync(games).filter((d) => {
  const sum = join(games, d, 'summary.ts');
  return (
    existsSync(join(games, d, 'game.tsx')) &&
    (existsSync(join(games, d, 'mini.ts')) ||
      (existsSync(sum) && readFileSync(sum, 'utf8').includes('defineWidget')))
  );
});

it('shares its icons with mini mode', () => {
  expect(Object.keys(VOICE_ICONS).sort()).toEqual([...ICONS].sort());
});

it.each(slugs)('offers the moves of %s by voice', async (slug) => {
  const dir = join(games, slug);
  const load = async (f: string) => (existsSync(join(dir, f)) ? import(join(dir, f)) : {});
  const { game } = await load('game.tsx');
  const sum = await load('summary.ts');
  const mini = await load('mini.ts');
  const rules = directRules(
    game,
    sum.default,
    undefined,
    mini.default ? undefined : sum.widget,
    mini.default,
  );
  const m = await rules.call('describe', {});
  if (!suitsVoice(m)) return;

  const moments: { match: Match; me: number; setup: MiniSetup }[] = [];
  await tryMini(rules, m, {
    seed: '5a'.repeat(32),
    day: '2027-01-01',
    moves: 6,
    sample: 0,
    watch: false,
    each: (f, setup, match) => moments.push({ match, me: f.me, setup }),
  });
  expect(moments.length).toBeGreaterThan(0);

  for (const { match, me, setup } of moments) {
    const seen = await observe(rules, match, me, [me]);
    const here = await observedMini(rules, m, seen, { setup: true });
    expect(here).toEqual(await seatMini(rules, m, match, me, { cell: null, setup: true }));

    // Views may describe their moves differently for voice control.
    const { frame } = await observedMini(rules, m, seen, { voice: true });
    const names = seatNames(match.seats.length);
    const d = describeMini(frame, { names, accent: setup.accent, people: true });
    const moment = { frame, seen: d, told: d };
    const all = choicesOf(moment);
    const list = within(all, 'play', moment);
    // A place on a grid read on the device never leads to another move.
    for (const c of all.filter((x) => x.grid).slice(0, 12)) {
      const r = gridChoice(all, c.label);
      if (r) expect('go' in r ? [r.go] : 'ask' in r ? r.ask : []).toContain(c);
    }
    if (d.actions.some((a) => a.kind !== 'open' && (a.kind !== 'pick' || a.targets.length)))
      expect(list.length).toBeGreaterThan(0);
    expect(new Set(list.map((c) => c.label)).size).toBe(list.length);
    // An empty screen has nothing to point at.
    const find = locate(frame, d, { w: 400, h: 600, groups: [], spots: [] });
    for (const { touch } of list.slice(0, 20))
      if (touch) expect(find(touch.a, touch.targets, touch.set)).toBeNull();
    if (!list.length) continue;
    const ask = readAsk({
      heard: 'play',
      game: m.name,
      situation: situationOf(moment),
      choices: list.map((c) => c.text),
    });
    expect(ask?.choices.length).toBe(list.length);
  }
});
