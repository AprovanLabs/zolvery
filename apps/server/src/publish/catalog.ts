import { rmSync, writeFileSync } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { GameDetail, GameSummary } from 'zolvery/platform';
import type { Catalog, FrameFile } from '../core/catalog';
import { fileBody } from '../core/http';
import type { Blobs } from '../core/store';
import { creditOf, type GameRow, iconUrl, type MakerDb, type VersionRow } from './db';
import { fileGate } from './gate';

/** The game and maker a preview was built for. */
interface Claim {
  game: string;
  owner: string;
}

/**
 * Recent preview frames, kept on disk and dropped oldest first, `keepMs` after
 * they were last built, or once no game claims them.
 */
export async function openPreviews(dir: string, max: number, keepMs = Infinity) {
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const kept = new Map<
    string,
    { headers: Record<string, string>; until: number; claims: Map<string, Claim> }
  >();
  const path = (h: string) => join(dir, `${h}.html`);
  let timer: NodeJS.Timeout | undefined;
  const remove = (h: string) => {
    kept.delete(h);
    try {
      rmSync(path(h), { force: true });
    } catch (e) {
      // The next start clears the folder.
      console.error(e);
    }
  };
  // Entries are in order of expiry, since each put moves its entry last.
  const expire = () => {
    clearTimeout(timer);
    const now = Date.now();
    for (const [h, p] of kept) {
      if (p.until > now) {
        if (p.until < Infinity) timer = setTimeout(expire, p.until - now).unref();
        return;
      }
      remove(h);
    }
  };
  return {
    put(hash: string, html: string, headers: Record<string, string>, claim?: Claim) {
      const claims = kept.get(hash)?.claims ?? new Map<string, Claim>();
      if (!kept.has(hash)) writeFileSync(path(hash), html);
      if (claim) {
        claims.set(claim.game, claim);
        if (claims.size > max) claims.delete(claims.keys().next().value!);
      }
      kept.delete(hash);
      kept.set(hash, {
        headers: { ...headers, 'cache-control': 'private, max-age=3600' },
        until: Date.now() + keepMs,
        claims,
      });
      for (const old of kept.keys()) {
        if (kept.size <= max) break;
        remove(old);
      }
      expire();
    },
    /** Withdraws matching claims and removes frames left with none. */
    drop(match: (c: Claim) => boolean) {
      for (const [h, { claims }] of kept) {
        let hit = false;
        for (const c of claims.values()) if (match(c)) hit = claims.delete(c.game);
        if (hit && !claims.size) remove(h);
      }
    },
    close: () => clearTimeout(timer),
    async get(hash: string): Promise<FrameFile | null> {
      if ((kept.get(hash)?.until ?? Infinity) <= Date.now()) expire();
      const headers = kept.get(hash)?.headers;
      const html = headers && (await fileBody(path(hash), false));
      return headers && html ? { html, headers } : null;
    },
  };
}
export type Previews = Awaited<ReturnType<typeof openPreviews>>;

const LISTED = 200;

/**
 * First-party games followed by the games makers published. `gated` says
 * whether unlisted games are kept private. `built` holds the first-party games
 * and `unlisted` says which of them a moderator keeps out of the catalog.
 */
export function makerCatalog(
  base: Catalog,
  db: MakerDb,
  blobs: Blobs,
  previews: Previews,
  frameOrigin: string | null,
  names: (ids: string[]) => Map<string, string>,
  gated: () => boolean = () => false,
  built: readonly GameSummary[] = [],
  unlisted: (slug: string) => boolean = () => false,
): Catalog & { detail(g: GameRow, v: VersionRow): GameDetail } {
  const byVersion = new Map(built.map((g) => [g.version, g]));
  const gate = fileGate(db, frameOrigin, (v) => {
    const g = byVersion.get(v);
    return g && unlisted(g.slug) ? g : undefined;
  });
  const summary = (g: GameRow, known?: Map<string, string>): GameSummary => {
    // A remix of an unlisted game stands on its own until that game is back.
    const parent = g.parent_unlisted ? null : creditOf(g);
    const closed = gated() && (g.listed === null || !!g.unlisted);
    return {
      slug: g.slug!,
      version: g.live_version!,
      author: known?.get(g.owner) ?? 'Former player',
      ownerId: g.owner,
      ...(g.hidden ? { hidden: true } : {}),
      ...(closed ? { private: true as const } : {}),
      ...(closed && g.unlisted ? { unlisted: true as const } : {}),
      icon: closed
        ? gate.sign(g.live_version!, g.live_icon).icon
        : iconUrl(g.live_version!, g.live_icon),
      manifest: JSON.parse(g.live_manifest!),
      ...(parent ? { parent } : {}),
    };
  };
  const detail = (g: GameRow, v: VersionRow): GameDetail => {
    const urls = (gated() && gate.urls(v.version)) || {
      frame: `${frameOrigin ?? ''}/f/${v.version}`,
      rules: `/g/${v.version}/rules.js`,
      icon: iconUrl(v.version, v.icon),
    };
    return {
      ...summary(g, names([g.owner])),
      version: v.version,
      manifest: JSON.parse(v.manifest),
      ...urls,
      guide: v.guide,
    };
  };
  // Hidden games stay reachable by hash for their owners, who may still play them.
  const stored = db.byVersion;
  return {
    ...base,
    detail,
    // A plain value, since features that wrap the catalog spread it during setup.
    files: {
      urls: (v) => (gated() ? gate.urls(v) : null),
      open: (t) => (gated() ? gate.open(t) : null),
    },
    async list() {
      const rows = db.published(LISTED, gated());
      const known = rows.length ? names([...new Set(rows.map((r) => r.owner))]) : undefined;
      const first = (await base.list()).filter((g) => !unlisted(g.slug));
      return [...first, ...rows.map((r) => summary(r, known))];
    },
    async get(slug) {
      const first = await base.get(slug);
      if (first && unlisted(first.slug))
        return { ...first, ...gate.sign(first.version, first.icon), private: true, unlisted: true };
      if (first) return first;
      const g = db.bySlug(slug);
      if (!g?.live) return null;
      return detail(g, db.version(g.id, g.live)!);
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
