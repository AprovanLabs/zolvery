import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { GameDetail, GameSummary } from 'zolvery/platform';
import { isDataKey } from 'zolvery/runtime';
import { type Body, type FileBody, fileBody } from './http';

/** A built frame document. */
export interface FrameFile {
  html: Body;
  headers: Record<string, string>;
}

/** Where published games come from. The publish feature can replace it. */
export interface Catalog {
  list(): Promise<GameSummary[]>;
  get(slug: string): Promise<GameDetail | null>;
  /** The rules program of one immutable version. */
  rules(version: string): Promise<string | null>;
  frame(hash: string): Promise<FrameFile | null>;
  icon(version: string): Promise<{ type: string; data: Body } | null>;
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
}

export const isHash = (s: string) => /^[0-9a-f]{32}$/.test(s);

/** First-party games compiled at build time. Only the index stays in memory. */
export async function builtCatalog(dir: string, frameOrigin: string | null): Promise<Catalog> {
  const index: BuiltGame[] = JSON.parse(await readFile(join(dir, 'index.json'), 'utf8'));
  const byVersion = new Map(index.map((g) => [g.version, g]));
  const read = (version: string, file: string) => readFile(join(dir, version, file));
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
      const data = type && (await fileBody(join(dir, v, 'icon')));
      return type && data ? { type, data } : null;
    },
  };
}
