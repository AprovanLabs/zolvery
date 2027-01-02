// Looks at every game's mini view as link previews would. With PREVIEW_SHOTS
// set to a folder, it also draws each game's card there, beside the card
// drawn without the view, and writes down what the trial decided.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { unpackPixels } from '../apps/server/src/core/png';
import { figureImages, gameArt, gameIcon } from '../apps/server/src/previews/build';
import { drawSummary } from '../apps/server/src/previews/draw';
import { ICON_SIDE } from '../apps/server/src/previews/files';
import { artImage, type MarkImage } from '../apps/server/src/previews/scene';
import { drawableText } from '../apps/server/src/previews/text';
import { readArt } from '../packages/kit/src/compile/art';
import type { Mini } from '../packages/kit/src/mini';
import { type MatchSummary, playerContentWithin, readListing } from '../packages/kit/src/platform';
import {
  ART_IMAGE,
  directRules,
  type Game,
  hasTables,
  layPreview,
  miniPreview,
  type PreviewMoment,
  previewOf,
  tryPreview,
  type Widget,
} from '../packages/kit/src/runtime';
import type { Summarizer } from '../packages/kit/src/summary';

const games = join(import.meta.dirname, '../games');
const slugs = readdirSync(games).filter(
  (d) =>
    existsSync(join(games, d, 'mini.ts')) ||
    (existsSync(join(games, d, 'summary.ts')) &&
      readFileSync(join(games, d, 'summary.ts'), 'utf8').includes('defineWidget')),
);
const shots = process.env.PREVIEW_SHOTS;
const NAMES = ['Ada', 'Grace', 'Linus', 'Margaret', 'Alan', 'Edsger', 'Barbara', 'Ken'];
let figures: Promise<Map<string, MarkImage>> | undefined;

const load = async <T>(file: string): Promise<T | undefined> =>
  existsSync(file) ? ((await import(file)) as T) : undefined;

it.each(slugs)(
  'previews %s for spectators',
  async (slug) => {
    const dir = join(games, slug);
    const mini = (await load<{ default: Mini }>(join(dir, 'mini.ts')))?.default;
    if (mini?.voiceOnly) return;
    const { game } = (await load<{ game: Game }>(join(dir, 'game.tsx')))!;
    const sum = await load<{ default: Summarizer; widget?: Widget }>(join(dir, 'summary.ts'));
    const rules = directRules(game, sum?.default, undefined, sum?.widget, mini);
    const m = await rules.call('describe', {});
    if (m.realtime || !hasTables(m) || !m.hasBot) return;

    const seen: PreviewMoment[] = [];
    const t = await tryPreview(rules, m, { each: (at) => seen.push(at) });
    expect(t.failed).toBeUndefined();
    const drawn = seen
      .filter((at) => at.match.seq > 0 && !at.match.result)
      .map((at) => ({
        ...at,
        preview: miniPreview(at.shown, at.match.seats.length, !!m.hasView, t.kind),
      }))
      .filter((at) => at.preview);
    if (t.preview) {
      expect(drawn.length).toBeGreaterThan(0);
      for (const at of [drawn[0], drawn[drawn.length - 1]]) {
        const l = layPreview(at.preview!)!;
        expect(l.marks.length).toBeGreaterThan(0);
        for (const { text } of l.marks)
          if (text?.text.trim()) expect(drawableText(text.text), text.text).not.toBeNull();
      }
    }
    if (!shots) return;

    mkdirSync(shots, { recursive: true });
    const listing = join(dir, 'listing.json');
    const listed = existsSync(listing) ? readListing(readFileSync(listing, 'utf8')) : {};
    const open = playerContentWithin({ ...listed, ownerId: null }, 'limited');
    writeFileSync(
      join(shots, `${slug}.json`),
      JSON.stringify({
        ...t,
        name: m.name,
        open,
        sketch: seen.some((at) => at.summary?.board),
        kinds: [...new Set(drawn.map((at) => at.preview!.part.kind))],
        chars: Math.max(0, ...drawn.map((at) => JSON.stringify(at.preview).length)),
      }),
    );
    if (!drawn.length) return;
    figures ??= figureImages();
    const images = new Map(await figures);
    for (const [name, file] of Object.entries(readArt(dir)))
      images.set(ART_IMAGE + name, artImage(await gameArt(file)));
    const file = join(dir, 'icon.svg');
    const icon = existsSync(file)
      ? unpackPixels(await gameIcon({ type: 'image/svg+xml', data: readFileSync(file) }), ICON_SIDE)
      : null;
    // The fullest moment of the later half.
    const later = drawn.slice(drawn.length >> 1);
    const size = (at: PreviewMoment) => JSON.stringify(at.preview!.part).length;
    const at = later.reduce((a, b) => (size(b) > size(a) ? b : a));
    const view = await rules.call('view', { match: at.match, seat: null });
    const own = t.kind
      ? (await previewOf(rules, at.match, view, !!m.hasView, t.kind)).summary
      : at.summary;
    const card: MatchSummary = {
      game: m.name,
      host: NAMES[0],
      phase: 'playing',
      players: at.match.seats.map((_, i) => ({
        name: NAMES[i] ?? `Player ${i + 1}`,
        ...(own?.scores ? { score: own.scores[i] } : {}),
        ...(at.match.turn.includes(i) ? { turn: true as const } : {}),
      })),
      moves: at.match.seq,
      ...(m.coop ? { coop: true as const } : {}),
      ...(own?.unit ? { unit: own.unit } : {}),
      ...(own?.note ? { note: own.note } : {}),
    };
    writeFileSync(join(shots, `${slug}.png`), drawSummary(card, at.preview, icon, { images }));
    writeFileSync(join(shots, `${slug}-before.png`), drawSummary(card, own?.board ?? null, icon));
  },
  60_000,
);
