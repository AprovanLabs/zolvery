import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { GameDetail, GameSummary } from 'zolvery/platform';
import { isDataKey, type MiniListing, type PreviewKind, splitSummary } from 'zolvery/runtime';
import { type Body, type FileBody, fileBody } from './http';

/** A built frame document. */
export interface FrameFile {
  html: Body;
  headers: Record<string, string>;
}

export interface IconFile {
  type: string;
  data: Body;
  /** Names these contents when a version's icon can change. Absent when it never does. */
  digest?: string;
}

/** Where published games come from. The publish feature can replace it. */
export interface Catalog {
  list(): Promise<GameSummary[]>;
  get(slug: string): Promise<GameDetail | null>;
  /** The rules program of one immutable version. */
  rules(version: string): Promise<string | null>;
  /** The digest of the same rules as an earlier compiler built them. */
  earlierRules?(version: string): string | undefined;
  /** Where a version stands in lists of mini games, when the build worked it out. */
  mini?(version: string): MiniListing | undefined;
  /** The kind of part link previews draw from a version's mini view, when the build chose one. */
  preview?(version: string): PreviewKind | undefined;
  /** The `contentDigest` of the icon tile the build drew for a version. */
  tile?(version: string): string | undefined;
  frame(hash: string): Promise<FrameFile | null>;
  icon(version: string): Promise<IconFile | null>;
  /** One data file of a version, or with a null key every undated one in one object. */
  data?(version: string, key: string | null): Promise<FileBody | null>;
  /** Present when some versions' files aren't public. */
  files?: FileGate;
}

/** Addresses of one version's files. */
export interface FileUrls {
  frame: string;
  rules: string;
  icon: string | null;
}

/**
 * Keeps the files of unlisted versions behind expiring addresses. The server
 * itself still reads them through `Catalog`.
 */
export interface FileGate {
  /** Addresses to hand out for a version that isn't public, or null when it is. */
  urls(version: string): Promise<FileUrls | null>;
  /** The version behind an address `urls` gave, or null once it has expired. */
  open(token: string): string | null;
}

/** The layout `scripts/build.mjs` writes to `dist/games`. */
export interface BuiltGame extends GameDetail {
  iconType: string | null;
  frameHeaders: Record<string, string>;
  earlierRules?: string;
  mini?: MiniListing;
  preview?: PreviewKind;
  tile?: string;
}

/** Names what a rules program does. A game's summary plays no part in its rules. */
export const rulesDigest = (program: string) =>
  createHash('sha256').update(splitSummary(program).rules).digest('hex');

export const isHash = (s: string) => /^[0-9a-f]{32}$/.test(s);

/** Names a picture's contents in its address. */
export const contentDigest = (type: string, data: Uint8Array) =>
  createHash('sha256').update(type).update(data).digest('hex').slice(0, 16);

/** Whether `asked` names exactly these contents, so caches may keep them for good. */
export const namesIcon = (icon: Pick<IconFile, 'digest'> | null, asked?: string) =>
  icon?.digest === asked;

/**
 * First-party games compiled at build time. Only the index stays in memory.
 * A version leaves out its icon, so each icon's address carries a digest of its own.
 */
export async function builtCatalog(dir: string, frameOrigin: string | null): Promise<Catalog> {
  const index: BuiltGame[] = JSON.parse(await readFile(join(dir, 'index.json'), 'utf8'));
  const read = (version: string, file: string) => readFile(join(dir, version, file));
  const digests = new Map<string, string>();
  for (const g of index) {
    if (!g.iconType) continue;
    const data = await read(g.version, 'icon').catch(() => null);
    if (!data) continue;
    const digest = contentDigest(g.iconType, data);
    digests.set(g.version, digest);
    g.icon = `/g/${g.version}/icon/${digest}`;
  }
  const byVersion = new Map(index.map((g) => [g.version, g]));
  const summary = ({
    slug,
    version,
    author,
    ownerId,
    hidden,
    icon,
    manifest,
    meta,
    featured,
    collections,
    formerly,
    app,
    playerContent,
  }: BuiltGame): GameSummary => ({
    slug,
    version,
    author,
    ownerId,
    hidden,
    icon,
    manifest,
    ...(meta ? { meta } : {}),
    ...(featured ? { featured } : {}),
    ...(collections ? { collections } : {}),
    ...(formerly ? { formerly } : {}),
    ...(app ? { app } : {}),
    ...(playerContent ? { playerContent } : {}),
  });
  return {
    list: async () => index.map(summary),
    async get(slug) {
      const g = index.find((x) => x.slug === slug);
      return g
        ? {
            ...summary(g),
            frame: (frameOrigin ?? '') + g.frame,
            rules: g.rules,
            guide: g.guide,
            ...(g.data ? { data: true as const } : {}),
          }
        : null;
    },
    rules: async (v) => (byVersion.has(v) ? (await read(v, 'rules.js')).toString() : null),
    earlierRules: (v) => byVersion.get(v)?.earlierRules,
    mini: (v) => byVersion.get(v)?.mini,
    preview: (v) => byVersion.get(v)?.preview,
    tile: (v) => byVersion.get(v)?.tile,
    frame: async (h) => {
      const g = byVersion.get(h);
      const html = g && (await fileBody(join(dir, h, 'frame.html')));
      return g && html ? { html, headers: g.frameHeaders } : null;
    },
    data: async (v, key) => {
      if (!byVersion.get(v)?.data) return null;
      if (key === null) return fileBody(join(dir, v, 'data.json'));
      return isDataKey(key) ? fileBody(join(dir, v, 'data', `${key}.json`)) : null;
    },
    icon: async (v) => {
      const type = byVersion.get(v)?.iconType;
      const digest = digests.get(v);
      const data = type && digest && (await fileBody(join(dir, v, 'icon')));
      return type && digest && data ? { type, data, digest } : null;
    },
  };
}
