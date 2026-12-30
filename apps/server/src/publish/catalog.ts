import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { GameSummary } from 'zolvery/platform';
import type { Catalog, FrameFile } from '../core/catalog';
import { fileBody } from '../core/http';
import type { Blobs } from '../core/store';
import { creditOf, type GameRow, iconUrl, type MakerDb } from './db';

/** Recent preview frames, kept on disk and dropped oldest first. */
export async function openPreviews(dir: string, max: number) {
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const kept = new Map<string, Record<string, string>>();
  const path = (h: string) => join(dir, `${h}.html`);
  return {
    async put(hash: string, html: string, headers: Record<string, string>) {
      if (!kept.has(hash)) await writeFile(path(hash), html);
      kept.delete(hash);
      kept.set(hash, { ...headers, 'cache-control': 'private, max-age=3600' });
      for (const old of kept.keys()) {
        if (kept.size <= max) break;
        kept.delete(old);
        await rm(path(old), { force: true });
      }
    },
    async get(hash: string): Promise<FrameFile | null> {
      const headers = kept.get(hash);
      const html = headers && (await fileBody(path(hash), false));
      return headers && html ? { html, headers } : null;
    },
  };
}
export type Previews = Awaited<ReturnType<typeof openPreviews>>;

const LISTED = 200;

/** First-party games followed by the games makers published. */
export function makerCatalog(
  base: Catalog,
  db: MakerDb,
  blobs: Blobs,
  previews: Previews,
  frameOrigin: string | null,
  names: (ids: string[]) => Map<string, string>,
): Catalog {
  const summary = (g: GameRow, known?: Map<string, string>): GameSummary => {
    const parent = creditOf(g);
    return {
      slug: g.slug!,
      version: g.live_version!,
      author: known?.get(g.owner) ?? 'Former player',
      ownerId: g.owner,
      ...(g.hidden ? { hidden: true } : {}),
      icon: iconUrl(g.live_version!, g.live_icon),
      manifest: JSON.parse(g.live_manifest!),
      ...(parent ? { parent } : {}),
    };
  };
  // Hidden games stay reachable by hash for their owners, who may still play them.
  const stored = db.byVersion;
  return {
    ...base,
    async list() {
      const rows = db.published(LISTED);
      const known = rows.length ? names([...new Set(rows.map((r) => r.owner))]) : undefined;
      return [...(await base.list()), ...rows.map((r) => summary(r, known))];
    },
    async get(slug) {
      const first = await base.get(slug);
      if (first) return first;
      const g = db.bySlug(slug);
      if (!g?.live) return null;
      const v = db.version(g.id, g.live)!;
      return {
        ...summary(g, names([g.owner])),
        frame: `${frameOrigin ?? ''}/f/${v.version}`,
        rules: `/g/${v.version}/rules.js`,
        guide: v.guide,
      };
    },
    async rules(version) {
      const row = stored(version);
      if (!row) return base.rules(version);
      return (await blobs.get(row.rules))?.toString() ?? null;
    },
    async frame(hash) {
      const row = stored(hash);
      if (!row) return (await previews.get(hash)) ?? base.frame(hash);
      const html = await blobs.file(row.frame);
      return html ? { html, headers: JSON.parse(row.headers) } : null;
    },
    async icon(version) {
      const row = stored(version);
      if (!row) return base.icon(version);
      const data = row.icon && (await blobs.file(row.icon));
      return data && row.icon_type ? { type: row.icon_type, data } : null;
    },
  };
}
