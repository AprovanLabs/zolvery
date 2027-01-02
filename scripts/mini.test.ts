// Plays every game that has a mini view. With MINI_SHOTS set to a folder, it
// also draws a few moments of each game there and writes out their words.
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { BUDGET } from '../apps/server/src/core/config';
import { figureImages, gameArt } from '../apps/server/src/previews/build';
import { artImage, drawPicture, type MarkImage } from '../apps/server/src/previews/scene';
import { readArt } from '../packages/kit/src/compile/art';
import type { Mini } from '../packages/kit/src/mini';
import {
  ART_IMAGE,
  botNames,
  deriveSeed,
  describeMini,
  directRules,
  type Game,
  hasTables,
  layMini,
  type MiniFrame,
  type MiniSetup,
  miniFrame,
  miniRoom,
  seatsFor,
  showMini,
  startMini,
  tableMinimum,
  tryMini,
  tryMiniTables,
  tryWatch,
} from '../packages/kit/src/runtime';
import { offered } from '../packages/kit/src/runtime/mini/select';
import type { Summarizer } from '../packages/kit/src/summary';

const games = join(import.meta.dirname, '../games');
const slugs = readdirSync(games).filter((d) => existsSync(join(games, d, 'mini.ts')));
const seed = '5a'.repeat(32);
const day = '2027-01-01';
const shots = process.env.MINI_SHOTS;
const MOMENTS = [0, 3, 8, 15, 30, 60];
let figures: Promise<Map<string, MarkImage>> | undefined;

it.each(slugs)(
  'plays %s in mini mode',
  async (slug) => {
    const dir = join(games, slug);
    const { game } = (await import(join(dir, 'game.tsx'))) as { game: Game };
    const mini = ((await import(join(dir, 'mini.ts'))) as { default: Mini }).default;
    const summary = existsSync(join(dir, 'summary.ts'))
      ? ((await import(join(dir, 'summary.ts'))) as { default: Summarizer }).default
      : undefined;
    const rules = directRules(game, summary, undefined, undefined, mini);
    const m = await rules.call('describe', {});

    const seen: {
      at: number;
      f: MiniFrame;
      setup: MiniSetup;
      match: Parameters<typeof miniFrame>[1];
    }[] = [];
    let i = 0;
    const t = await tryMini(rules, m, {
      seed,
      day,
      moves: 200,
      sample: 6,
      watch: false,
      each: (f, setup, match) => {
        if (!shots || mini.voiceOnly) return;
        const next = MOMENTS[seen.length];
        if (f.over || (next !== undefined && i >= next && f.me === 0))
          seen.push({ at: i, f, setup, match });
        i++;
      },
    });

    if (shots && !mini.voiceOnly) {
      mkdirSync(shots, { recursive: true });
      figures ??= figureImages();
      const images = new Map(await figures);
      for (const [name, file] of Object.entries(readArt(dir)))
        images.set(ART_IMAGE + name, artImage(await gameArt(file)));
      const said: unknown[] = [];
      for (const { at, f, setup, match } of seen) {
        const chrome = {
          name: m.name,
          names: botNames(f.seats),
          tool: { again: true as const, label: 'New game' },
          picker: true,
        };
        const file = join(shots, `${slug}-${f.over ? 'end' : at}`);
        const shown = { ...f, shown: offered(f.shown) };
        const l = layMini(shown, setup, miniRoom(undefined), chrome);
        writeFileSync(`${file}.png`, drawPicture(l.marks, l.w, l.h, 2, images));
        const small = await showMini(rules, m, match, f.me, { room: 'watch' });
        const w = layMini(
          miniFrame(m, match, f.me, offered(small), {}),
          setup,
          miniRoom(undefined, true),
          chrome,
        );
        writeFileSync(`${file}-watch.png`, drawPicture(w.marks, w.w, w.h, 2, images));
        said.push({
          at,
          tight: l.tight,
          watch: w.tight,
          ...describeMini(shown, { ...chrome, accent: setup.accent }),
        });
      }
      const { end, setup: _, ...found } = t;
      writeFileSync(
        join(shots, `${slug}.json`),
        JSON.stringify({ ...found, over: !!end.result, seen: said }, null, 1),
      );
    }

    expect(t.tight).toBeUndefined();
    expect(t.stuck, 'turns that offer no move').toBe(0);
    expect(t.unwatched).toBeUndefined();
    expect(t.gaps).toEqual([]);
    if (mini.voiceOnly) {
      const unfit = await tryMiniTables(rules, m, { seed, day, moves: 40 });
      const usual = `${seatsFor(m, tableMinimum(m))} seats`;
      expect(unfit.filter((u) => u.startsWith(usual))).toEqual([]);
      return;
    }
    // A game given a place on watches has to suit one, with every prompt whole.
    if (mini.watch !== undefined && mini.watch !== false) {
      const w = await tryWatch(rules, m, {
        seed: await deriveSeed('zolvery-test', 'mini'),
        day,
        setup: t.setup,
      });
      expect(w.why).toBeUndefined();
      expect(w.watch).toBe(true);
      expect(w.cut).toEqual([]);
    }
    // Sealing a match grows it by about a third.
    expect(t.matchChars * 1.5).toBeLessThan(BUDGET.widgets.tokenChars);
    const { frame } = await startMini(rules, m, { seed, day, setup: t.setup });
    expect(frame.stuck).toBe(false);
    if (hasTables(m)) {
      // Other settings may open the full game, but the usual table has to fit.
      const unfit = await tryMiniTables(rules, m, { seed, day, moves: 60 });
      if (shots) writeFileSync(join(shots, `${slug}-tables.json`), JSON.stringify(unfit, null, 1));
      const usual = `${seatsFor(m, tableMinimum(m))} seats`;
      expect(unfit.filter((u) => u.startsWith(usual))).toEqual([]);
    }
  },
  60_000,
);
