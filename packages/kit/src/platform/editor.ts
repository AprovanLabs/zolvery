// Contracts for making games: drafts, previews, checks, and versions.
import type { Manifest, ManifestBoard } from '../runtime/protocol';

/** A game folder on the wire. Text files are strings; binary files are base64. */
export type SourceFile = string | { base64: string };
export type SourceFiles = Record<string, SourceFile>;

/** Limits on a game made through the editor. They keep server compiles small. */
export const SOURCE_LIMITS = {
  files: 40,
  /** `.svg` and `.png` pictures in `art/`, counted apart from other files. */
  artFiles: 64,
  pathChars: 100,
  /** Scripts and styles together. */
  codeBytes: 160 * 1024,
  /** Every file together. */
  totalBytes: 512 * 1024,
  guideBytes: 16 * 1024,
  iconBytes: 128 * 1024,
} as const;

export const ENTRY_FILES = ['game.tsx', 'game.ts', 'game.jsx', 'game.js'];
const CODE_EXT = ['.ts', '.tsx', '.js', '.jsx', '.css'];
const TEXT_EXT = [...CODE_EXT, '.json', '.txt', '.md', '.svg'];
const IMAGE_EXT = ['.png', '.jpg', '.webp', '.gif'];
// Older games may hold audio. New uploads leave it out.
const AUDIO_EXT = ['.mp3', '.wav', '.ogg'];
const BINARY_EXT = [...IMAGE_EXT, ...AUDIO_EXT];
/** Kinds of file the editor offers to upload. */
export const UPLOAD_EXT = [...TEXT_EXT, ...IMAGE_EXT];

export const extOf = (path: string) => {
  const m = /\.[^./]+$/.exec(path);
  return m ? m[0] : '';
};
export const isTextFile = (path: string) => TEXT_EXT.includes(extOf(path));
export const isAudioFile = (path: string) => AUDIO_EXT.includes(extOf(path));
export const isBinaryFile = (path: string) => BINARY_EXT.includes(extOf(path));
export const isTestFile = (path: string) => /\.test\.[jt]sx?$/.test(path);
export const entryOf = (files: Record<string, unknown>) =>
  ENTRY_FILES.find((e) => Object.hasOwn(files, e));

const ICON_TYPES: Record<string, string> = {
  'icon.svg': 'image/svg+xml',
  'icon.png': 'image/png',
  'icon.webp': 'image/webp',
};
export const iconOf = (files: Record<string, unknown>) =>
  Object.keys(ICON_TYPES).find((e) => Object.hasOwn(files, e));
export const iconType = (path: string) => ICON_TYPES[path];

/** Why `path` can't be a file in a game, or null when it can. */
export function pathProblem(path: string): string | null {
  if (path.length > SOURCE_LIMITS.pathChars) return 'That file name is too long';
  const parts = path.split('/');
  if (parts.length > 4 || !parts.every((p) => /^[A-Za-z0-9_][\w.-]*$/.test(p)))
    return 'Use letters, numbers, dashes, and underscores in file names';
  if (!isTextFile(path) && !isBinaryFile(path))
    return `${extOf(path) || 'Files without an extension'} files aren't supported`;
  return null;
}

export function fileBytes(f: SourceFile): number {
  if (typeof f !== 'string') return Math.floor((f.base64.length * 3) / 4);
  let n = 0;
  for (let i = 0; i < f.length; i++) {
    const c = f.charCodeAt(i);
    if (c >= 0xd800 && c < 0xdc00) {
      n += 4;
      i++;
    } else n += c < 0x80 ? 1 : c < 0x800 ? 2 : 3;
  }
  return n;
}

const kb = (n: number) => `${Math.round(n / 1024)} KB`;

/** Checks the shape and size of a game folder. Returns the first problem. */
export function sourceProblem(files: unknown): string | null {
  if (typeof files !== 'object' || files === null || Array.isArray(files))
    return 'Send the files of the game';
  const list = Object.entries(files as Record<string, any>);
  const art = list.filter(([path]) => /^art\/[^/]+\.(svg|png)$/.test(path)).length;
  if (list.length - art > SOURCE_LIMITS.files)
    return `A game can have at most ${SOURCE_LIMITS.files} files`;
  if (art > SOURCE_LIMITS.artFiles)
    return `A game has at most ${SOURCE_LIMITS.artFiles} pictures in art/`;
  let code = 0;
  let total = 0;
  for (const [path, f] of list) {
    const bad = pathProblem(path);
    if (bad) return `${path.slice(0, 100)}: ${bad}`;
    const ok = isTextFile(path)
      ? typeof f === 'string'
      : typeof f?.base64 === 'string' && /^[A-Za-z0-9+/]*={0,2}$/.test(f.base64);
    if (!ok) return `${path} has invalid contents`;
    const n = fileBytes(f);
    total += n;
    if (CODE_EXT.includes(extOf(path))) code += n;
    if (path === 'rules.md' && n > SOURCE_LIMITS.guideBytes)
      return `rules.md is larger than ${kb(SOURCE_LIMITS.guideBytes)}`;
    if (Object.hasOwn(ICON_TYPES, path) && n > SOURCE_LIMITS.iconBytes)
      return `${path} is larger than ${kb(SOURCE_LIMITS.iconBytes)}`;
  }
  if (code > SOURCE_LIMITS.codeBytes)
    return `The code is larger than ${kb(SOURCE_LIMITS.codeBytes)}. Move data into .json or .txt files.`;
  if (total > SOURCE_LIMITS.totalBytes)
    return `This game is larger than ${kb(SOURCE_LIMITS.totalBytes)}`;
  return null;
}

export interface Problem {
  message: string;
  file?: string;
  /** Starts at 1. */
  line?: number;
  /** Starts at 0. */
  column?: number;
}

/** The game a remix came from. */
export interface Credit {
  /** Empty while that game is removed or unlisted. */
  slug: string;
  name: string;
  author: string;
}

export interface VersionInfo {
  /** 1 for the first release. */
  number: number;
  /** Immutable id used by the catalog. */
  version: string;
  name: string;
  note: string;
  /** Milliseconds since 1970. */
  publishedAt: number;
  /** Whether leaderboards started fresh with this version. */
  reset: boolean;
  current: boolean;
  /** Present where games are reviewed: whether a reviewer approved this version. */
  approved?: boolean;
  /** In `GET .../versions`: boards that would start fresh if this version went live. */
  restarts?: BoardRestart[];
}

/** One of the caller's games, as listed by `GET /api/maker/games`. */
export interface MakerGame {
  id: string;
  name: string;
  ownerId: string;
  /** Set by the first publish. */
  slug: string | null;
  /** The draft's icon. Only its maker can load it while it differs from the live version's. */
  icon: string | null;
  hidden: boolean;
  updatedAt: number;
  /** Number of the live version, or null before the first publish. */
  live: number | null;
  /** True when the draft differs from the live version. */
  changed: boolean;
  /** Present where games are reviewed: whether this one is listed publicly. */
  listed?: boolean;
  /** Set while a moderator keeps this listed game out of the catalog. */
  unlisted?: true;
  parent: Credit | null;
}

/** `GET /api/maker/games/:id` */
export interface Draft extends MakerGame {
  /** Grows with every save. */
  seq: number;
  files: SourceFiles;
  /** The board definitions current results were recorded under. See `boardChange`. */
  boards?: ManifestBoard[];
}

/** `POST /api/maker/games` */
export interface CreateGame {
  template?: string;
  files?: SourceFiles;
  name?: string;
}

/** `POST /api/maker/games/:id` */
export interface SaveDraft {
  seq: number;
  files: SourceFiles;
}
export interface Saved {
  seq: number;
  updatedAt: number;
  changed: boolean;
}

export interface Failed {
  ok: false;
  problems: Problem[];
}

/** `POST /api/maker/games/:id/preview` */
export type PreviewResult =
  | Failed
  | {
      ok: true;
      manifest: Manifest;
      frame: string;
      /** Rules program for local play through `previewRules`. */
      rules: string;
      /** Where the server plays the game's mini view, when it has one. */
      mini?: string;
      /** How long the server keeps `frame`, when it expires. */
      keepMs?: number;
    };

export interface CheckResult {
  id: string;
  title: string;
  /** `warn` advises and doesn't block. */
  status: 'pass' | 'warn' | 'fail' | 'skip';
  detail?: string;
}

export interface TestResult {
  file: string;
  name: string;
  error?: string;
}

/** `POST /api/maker/games/:id/check` */
export interface CheckReport {
  ok: boolean;
  checks: CheckResult[];
  tests: TestResult[];
  problems: Problem[];
}

/** `POST /api/maker/games/:id/publish` */
export interface PublishRequest {
  seq: number;
  note?: string;
  /** Start this game's leaderboards fresh. */
  reset?: boolean;
}
export type PublishResult =
  | {
      ok: true;
      slug: string;
      version: VersionInfo;
      report: CheckReport;
      /** Boards that started fresh because their scoring changed. */
      restarted?: BoardRestart[];
    }
  | { ok: false; report: CheckReport };

/** `GET /api/maker/games/:id/versions/:number` */
export interface VersionSource extends VersionInfo {
  files: SourceFiles;
}

/** `POST /api/maker/games/:id/versions/:number/live` */
export interface MadeLive extends VersionInfo {
  restarted?: BoardRestart[];
}

export interface BoardRestart {
  id: string;
  title: string;
  /** What changed, such as "its order". */
  why: string;
}

/**
 * What changed between two definitions of one board that makes their results
 * incomparable, or null when results can carry over.
 */
export function boardChange(a: ManifestBoard, b: ManifestBoard): string | null {
  if (a.kind !== b.kind) return 'its kind';
  if (a.ranking !== b.ranking) return 'its ranking';
  if (a.kind === 'score' && b.kind === 'score') {
    if (a.order !== b.order) return 'its order';
    if (a.source !== b.source) return 'what it measures';
    if (a.tiebreak !== b.tiebreak) return 'its tiebreak';
  }
  if (a.kind === 'votes' && b.kind === 'votes') {
    if (a.votes.style !== b.votes.style) return 'how entries are judged';
    if (a.votes.range.join() !== b.votes.range.join()) return 'its vote range';
    if (a.votes.tally !== b.votes.tally) return 'how votes are tallied';
  }
  return null;
}

/** Says why a board starts fresh, such as "Best starts fresh because its order changed." */
export const restartNote = (b: BoardRestart, done = false) =>
  `${b.title} ${done ? 'started' : 'starts'} fresh because ${b.why} changed.`;

/** Boards in `next` whose earlier results can't carry over. */
export function restartedBoards(before: ManifestBoard[], next: ManifestBoard[]): BoardRestart[] {
  return next.flatMap((b) => {
    const old = before.find((o) => o.id === b.id);
    const why = old && boardChange(old, b);
    return why ? [{ id: b.id, title: b.title, why }] : [];
  });
}

/** `GET /api/remix/:slug`. `POST` copies the game into a new `Draft`. */
export interface RemixInfo {
  /** Whether the source is available to copy. */
  available: boolean;
  /** The caller's draft id, when the caller made this game. */
  mine?: string;
}

/** A best guess at a draft's name before it compiles. */
export function guessName(files: SourceFiles): string | null {
  const entry = entryOf(files);
  const f = entry && files[entry];
  if (typeof f !== 'string') return null;
  const from = f.indexOf('defineGame(');
  if (from < 0) return null;
  const m = /\bname:\s*(['"`])([^'"`\n$]{1,60})\1/.exec(f.slice(from, from + 2000));
  return m?.[2].trim() || null;
}
