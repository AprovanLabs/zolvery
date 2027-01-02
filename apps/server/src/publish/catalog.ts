import type { GameDetail, GameSummary } from 'zolvery/platform';
import type { Catalog, FileUrls, FrameFile } from '../core/catalog';
import { serial } from '../core/limit';
import type { Blobs } from '../core/storage';
import { creditOf, type GameRow, iconUrl, type MakerDb, type VersionRow } from './db';
import { fileGate } from './gate';

/** The game and maker a preview was built for. */
interface Claim {
  game: string;
  owner: string;
}

/** Marks the rules of a preview kept beside its frame, which are never served as one. */
export const KEPT_RULES = 'rules-';

/**
 * Recent preview frames, kept in `blobs` and dropped oldest first, `keepMs` after
 * they were last built, or once no game claims them.
 */
export async function openPreviews(blobs: Blobs, max: number, keepMs = Infinity) {
  await blobs.sweep(() => new Set());
  const kept = new Map<
    string,
    { blob: string; headers: Record<string, string>; until: number; claims: Map<string, Claim> }
  >();
  // Frames being stored, so that dropping their claim meanwhile still counts.
  const coming = new Set<{ claim?: Claim; dropped: boolean }>();
  // Storing and removing never overlap, since two frames may share a blob.
  const alone = serial();
  let timer: NodeJS.Timeout | undefined;
  const discard = (blob: string) =>
    alone(async () => {
      for (const p of kept.values()) if (p.blob === blob) return;
      await blobs.delete(blob);
    }).catch((e) => {
      // The next start clears the folder.
      console.error(e);
    });
  const remove = (h: string) => {
    const p = kept.get(h);
    if (!p) return;
    kept.delete(h);
    return discard(p.blob);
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
      void remove(h);
    }
  };
  return {
    async put(hash: string, html: string, headers: Record<string, string>, claim?: Claim) {
      const job = { claim, dropped: false };
      coming.add(job);
      try {
        const blob = kept.get(hash)?.blob ?? (await alone(() => blobs.put(html)));
        if (job.dropped) return void (await discard(blob));
        const claims = kept.get(hash)?.claims ?? new Map<string, Claim>();
        if (claim) {
          claims.set(claim.game, claim);
          if (claims.size > max) claims.delete(claims.keys().next().value!);
        }
        kept.delete(hash);
        kept.set(hash, {
          blob,
          headers: { ...headers, 'cache-control': 'private, max-age=3600' },
          until: Date.now() + keepMs,
          claims,
        });
      } finally {
        coming.delete(job);
      }
      for (const old of kept.keys()) {
        if (kept.size <= max) break;
        void remove(old);
      }
      expire();
    },
    /** Withdraws matching claims and removes frames left with none. */
    async drop(match: (c: Claim) => boolean) {
      for (const job of coming) if (job.claim && match(job.claim)) job.dropped = true;
      const gone: (Promise<void> | undefined)[] = [];
      for (const [h, { claims }] of kept) {
        let hit = false;
        for (const c of claims.values()) if (match(c)) hit = claims.delete(c.game);
        if (hit && !claims.size) gone.push(remove(h));
      }
      await Promise.all(gone);
    },
    async close() {
      clearTimeout(timer);
      await alone(async () => {});
    },
    /** The text kept under `hash`, when draft `game` claims it. */
    async text(hash: string, game: string): Promise<string | null> {
      if ((kept.get(hash)?.until ?? Infinity) <= Date.now()) expire();
      const p = kept.get(hash);
      if (!p?.claims.has(game)) return null;
      return (await blobs.get(p.blob))?.toString() ?? null;
    },
    async get(hash: string): Promise<FrameFile | null> {
      if (hash.startsWith(KEPT_RULES)) return null;
      if ((kept.get(hash)?.until ?? Infinity) <= Date.now()) expire();
      const p = kept.get(hash);
      const html = p && (await blobs.file(p.blob));
      return p && html && kept.has(hash) ? { html, headers: p.headers } : null;
    },
  };
}
export type Previews = Awaited<ReturnType<typeof openPreviews>>;

const LISTED = 200;

/**
 * First-party games followed by the games makers published. `gated` says
 * whether unlisted games are kept private. `built` holds the first-party games
 * and `unlisted` says which of them a moderator or the server keeps out of the
 * catalog. `held` says which of those the server keeps out for their content.
 */
export async function makerCatalog(
  base: Catalog,
  db: MakerDb,
  blobs: Blobs,
  previews: Previews,
  frameOrigin: string | null,
  names: (ids: string[]) => Promise<Map<string, string>>,
  gated: () => boolean = () => false,
  built: readonly GameSummary[] = [],
  unlisted: (slug: string) => boolean = () => false,
  held: (slug: string) => boolean = () => false,
): Promise<
  Catalog & {
    detail(g: GameRow, v: VersionRow): Promise<GameDetail>;
    /** Expiring addresses of a game's live version, or null when they are public. */
    liveUrls(g: GameRow): FileUrls | null;
  }
> {
  const byVersion = new Map(built.map((g) => [g.version, g]));
  const gate = await fileGate(db, frameOrigin, (v) => {
    const g = byVersion.get(v);
    return g && { icon: g.icon, closed: unlisted(g.slug) };
  });
  const closedUrls = (g: GameRow, version: string, approved: number | null, icon: string | null) =>
    gated() ? gate.of(version, { approved, icon, listed: g.listed, unlisted: g.unlisted }) : null;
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
  const detail = async (g: GameRow, v: VersionRow): Promise<GameDetail> => {
    const urls = closedUrls(g, v.version, v.approved, v.icon) || {
      frame: `${frameOrigin ?? ''}/f/${v.version}`,
      rules: `/g/${v.version}/rules.js`,
      icon: iconUrl(v.version, v.icon),
    };
    return {
      ...summary(g, await names([g.owner])),
      version: v.version,
      manifest: JSON.parse(v.manifest),
      ...urls,
      guide: v.guide,
    };
  };
  // Hidden games stay reachable by hash for their owners, who may still play them.
  // Each release of a maker's game has an id of its own, never a first-party one.
  const stored = async (v: string) => (byVersion.has(v) ? undefined : db.byVersion(v));
  return {
    ...base,
    detail,
    liveUrls: (g) =>
      g.live_version ? closedUrls(g, g.live_version, g.live_approved, g.live_icon) : null,
    // A plain value, since features that wrap the catalog spread it during setup.
    files: {
      urls: async (v) => (gated() ? await gate.urls(v) : null),
      open: (t) => (gated() ? gate.open(t) : null),
    },
    async list() {
      const rows = await db.published(LISTED, gated());
      const known = rows.length ? await names([...new Set(rows.map((r) => r.owner))]) : undefined;
      const first = (await base.list()).filter((g) => !unlisted(g.slug));
      return [...first, ...rows.map((r) => summary(r, known))];
    },
    async get(slug) {
      const first = await base.get(slug);
      if (first && unlisted(first.slug))
        return {
          ...first,
          ...gate.sign(first.version, first.icon),
          private: true,
          unlisted: true,
          ...(held(first.slug) ? { heldForContent: true as const } : {}),
        };
      if (first) return first;
      const g = await db.bySlug(slug);
      if (!g?.live) return null;
      return detail(g, (await db.version(g.id, g.live))!);
    },
    async rules(version) {
      const row = await stored(version);
      if (!row) return base.rules(version);
      return (await blobs.get(row.rules))?.toString() ?? null;
    },
    async frame(hash) {
      const row = await stored(hash);
      if (!row) return (await previews.get(hash)) ?? base.frame(hash);
      const html = await blobs.file(row.frame);
      return html ? { html, headers: JSON.parse(row.headers) } : null;
    },
    async icon(version) {
      const row = await stored(version);
      if (!row) return base.icon(version);
      const data = row.icon && (await blobs.file(row.icon));
      return data && row.icon_type ? { type: row.icon_type, data } : null;
    },
  };
}
