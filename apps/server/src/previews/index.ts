// Link previews: the words and picture a messenger shows for a shared address.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import { join } from 'node:path';
import {
  CATEGORIES,
  CATEGORY_INFO,
  can,
  entryLinkAt,
  entryPath,
  type GameDetail,
  GUEST,
  isCategory,
  isJudged,
  isShareKind,
  isTag,
  isTopPlace,
  type LinkPreview,
  type PlaceLink,
  PREVIEW_SIZE,
  placePath,
  placesShown,
  playerContentWithin,
  playersOf,
  readPlaceLink,
  readTableLink,
  type Summary,
  tablePath,
  tagInfo,
} from 'zolvery/platform';
import {
  ART_IMAGE,
  cadenceOf,
  ExecError,
  FIGURE_IMAGE,
  isDay,
  type Previewed,
  platformDay,
  type SceneMark,
} from 'zolvery/runtime';
import { BOARDS } from '../boards/service';
import { blockedBy, defineFeature, serviceKey } from '../core/app';
import { contentDigest, isHash, namesIcon } from '../core/catalog';
import { BUDGET } from '../core/config';
import { type Body, fileBody, HttpError, IMMUTABLE, Reply } from '../core/http';
import { limiter } from '../core/limit';
import { unpackPixels } from '../core/png';
import { cache as remember } from '../core/shared';
import { escapeHtml } from '../core/static';
import { isStoreError } from '../core/store';
import { MATCHES, type MatchRecord } from '../matches/service';
import { PICTURES, PIXELS_SIDE } from '../pictures/service';
import { TABLES, type Tables } from '../tables/events';
import { clip } from '../tables/words';
import {
  type Board,
  boardMarks,
  drawBoard,
  drawEntry,
  drawFace,
  drawGlance,
  drawPiece,
  drawPlace,
  drawSummary,
  facesFor,
  type StockTile,
  widgetTile,
} from './draw';
import { entryWording, summarizeEntry } from './entry';
import {
  GAME_ART,
  GAME_CARD,
  GAME_ICON,
  GAME_ICON_PNG,
  GAME_TILE,
  ICON_SIDE,
  SITE_CARD,
} from './files';
import { placeWording, summarizePlace } from './place';
import { artImage, drawPicture, type MarkImage } from './scene';
import { castOf, summarize, wording } from './summary';

export interface Previews {
  /** What an anonymous visitor's messenger shows for a page of the app. */
  of(url: URL): Promise<LinkPreview>;
}
export const PREVIEWS = serviceKey<Previews>('previews');
/** Draws a board alone, for widgets. */
export interface BoardArt {
  board: typeof drawBoard;
  piece: typeof drawPiece;
  /** The path of a game's icon tile, or of a stock one. Games without art get `plain`. */
  tile(of: { version: string } | StockTile): Promise<string>;
  face: typeof drawFace;
  glance: typeof drawGlance;
  /**
   * A PNG of a laid out picture. Marks may name the game's `icon`, the pictures
   * in that game's `art/` folder, the kit's figures, and the profile pictures
   * in `faces` as images.
   */
  picture(
    l: { marks: readonly SceneMark[]; w: number; h: number },
    k: number,
    o?: { icon?: string; faces?: Record<string, string> },
  ): Promise<Buffer>;
  /** The pixels of a game's icon. */
  icon(version: string): Promise<Uint8Array | null>;
  /** The id of `player`'s profile picture as `viewer` sees it. */
  faceOf(player: string, viewer: string): Promise<string | null>;
  pixels(face: string): Promise<Uint8Array | null>;
  /** What the game says of a match to everyone. Undefined when it can't say now. */
  summary(r: MatchRecord): Promise<Summary | null | undefined>;
}
export const BOARD_ART = serviceKey<BoardArt>('board-art');

const SITE = { title: 'Zolvery', description: '150+ free games, from solitaire to hockey.' };
const SITE_PATH = '/preview/site.png';
/** Raised when pictures are redrawn in a new style, so cached ones give way. */
const STYLE = 4;
const DAY_LONG = 'public, max-age=86400';
/** As long as browsers keep a profile picture itself. */
const BRIEF = 'private, max-age=600';

/** Puts a preview's tags at the top of the page's head, where every crawler looks. */
export function withTags(html: string, p: LinkPreview, asked?: URL): string {
  const meta = (attr: 'property' | 'name', key: string, value: string | number) =>
    `<meta ${attr}="${key}" content="${escapeHtml(String(value))}" />`;
  // Some crawlers send readers on to `og:url`, so it appears only when it loses nothing.
  const to = new URL(p.url);
  const same =
    p.kind !== 'site' && (!asked || (to.pathname === asked.pathname && to.search === asked.search));
  // Previews that name players stay out of search results.
  const personal = p.kind === 'table' || p.kind === 'place' || p.kind === 'entry';
  const tags = [
    meta('name', 'description', p.description),
    meta('property', 'og:site_name', SITE.title),
    meta('property', 'og:type', 'website'),
    meta('property', 'og:title', p.title),
    meta('property', 'og:description', p.description),
    ...(same ? [meta('property', 'og:url', p.url)] : []),
    meta('property', 'og:image', p.image.url),
    meta('property', 'og:image:type', 'image/png'),
    meta('property', 'og:image:width', p.image.width),
    meta('property', 'og:image:height', p.image.height),
    meta('property', 'og:image:alt', p.image.alt),
    // Twitter reads the rest from the `og:` tags.
    meta('name', 'twitter:card', 'summary_large_image'),
    ...(personal ? [meta('name', 'robots', 'noindex')] : []),
  ].join('\n    ');
  const title = p.kind === 'site' ? SITE.title : personal ? p.title : `${p.title} · ${SITE.title}`;
  return html.replace(
    /<title>[^<]*<\/title>/,
    () => `<title>${escapeHtml(title)}</title>\n    ${tags}`,
  );
}

const isPublic = (g: GameDetail | null): g is GameDetail =>
  !!g && !g.private && !g.hidden && can(GUEST, 'game.view', g);

const decode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return '';
  }
};

type Found = NonNullable<Awaited<ReturnType<Tables['read']>>>;

/** `value`, or `late` once `ms` have passed. */
function within<T>(value: Promise<T>, ms: number, late: T): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const over = new Promise<T>((done) => {
    timer = setTimeout(done, ms, late);
    timer.unref();
  });
  return Promise.race([value, over]).finally(() => clearTimeout(timer));
}

const allows = (limit: (id: string) => void) => {
  try {
    limit('all');
    return true;
  } catch {
    return false;
  }
};

/** A failure that may pass, so the next request tries again. */
const passing = (e: unknown) =>
  (e instanceof ExecError && (e.kind === 'busy' || e.kind === 'engine')) ||
  isStoreError(e, 'conflict', 'unavailable', 'unknown');

export default defineFeature({
  name: 'previews',
  after: ['matches', 'tables'],
  setup(app) {
    const { origin, distDir } = app.config;
    const L = BUDGET.previews;
    const dir = join(distDir, 'games');
    const matches = app.services.get(MATCHES);
    const tables = app.services.get(TABLES);
    const boards = app.services.find(BOARDS);
    const drawn = limiter(L.perMinute, 60_000);
    const perClient = app.clientLimit(L.perClientMinute, 60_000);
    const asked = limiter(L.summariesPerMinute, 60_000);

    const builtIn = async (version: string) =>
      isHash(version) && !(await app.catalog.files?.urls(version));
    const builtFile = async (version: string, name: string) =>
      (await builtIn(version)) ? fileBody(join(dir, version, name)) : Promise.resolve(null);
    const cardOf = (version: string) => builtFile(version, GAME_CARD);
    async function iconOf(version: string): Promise<Uint8Array | null> {
      if (!(await builtIn(version))) return null;
      const file = await readFile(join(dir, version, GAME_ICON)).catch(() => null);
      return file && unpackPixels(file, ICON_SIDE);
    }
    const kept = remember<string, MarkImage>(1024, {
      of: (img) => img.px.length,
      most: BUDGET.widgets.artBytes,
    });
    /** A figure of the kit, or one of the pictures in a game's `art/` folder. */
    async function artOf(image: string, version?: string): Promise<MarkImage | null> {
      const figure = image.startsWith(FIGURE_IMAGE);
      const name = image.slice((figure ? FIGURE_IMAGE : ART_IMAGE).length);
      if (!/^[a-zA-Z][\w-]{0,39}$/.test(name)) return null;
      const file = figure
        ? join(dir, GAME_ART, `${name}.rgba`)
        : join(dir, version ?? '', GAME_ART, `${name}.rgba`);
      const have = kept.get(file);
      if (have) return have;
      if (!figure && !(version && (await builtIn(version)))) return null;
      const img = artImage(await readFile(file));
      kept.set(file, img);
      return img;
    }
    /** The pictures that marks name. */
    async function imagesOf(
      marks: readonly SceneMark[],
      icon?: string,
      faces: Record<string, string> = {},
    ) {
      const images = new Map<string, MarkImage>();
      const named = new Set(marks.flatMap((m) => (m.image ? [m.image] : [])));
      await Promise.all(
        [...named].map(async (name) => {
          if (name === 'icon' && icon) {
            const px = await iconOf(icon).catch(() => null);
            if (px) images.set(name, { px, side: ICON_SIDE });
          } else if (name.startsWith(ART_IMAGE) || name.startsWith(FIGURE_IMAGE)) {
            const img = await artOf(name, icon).catch(() => null);
            if (img) images.set(name, img);
          } else if (Object.hasOwn(faces, name)) {
            const px = await pixelsOf(faces[name]);
            if (px) images.set(name, { px, side: PIXELS_SIDE });
          }
        }),
      );
      return images;
    }
    const image = (path: string, alt: string) => ({ url: origin + path, ...PREVIEW_SIZE, alt });
    // Read once, on first use. Undefined while the build left no picture.
    let siteDigest: Promise<string | undefined> | undefined;
    const digestOfSite = () =>
      (siteDigest ??= readFile(join(dir, SITE_CARD)).then(
        (card) => contentDigest('image/png', card),
        () => undefined,
      ));
    const siteImage = async (alt: string) => {
      const digest = await digestOfSite();
      return image(digest ? `/preview/site/${digest}.png` : SITE_PATH, alt);
    };
    const digestOf = async (version: string) =>
      (await builtIn(version)) ? (await app.catalog.icon(version))?.digest : undefined;
    const gameImage = async (g: GameDetail) => {
      if (!(await cardOf(g.version))) return siteImage(g.manifest.name);
      const digest = await digestOf(g.version);
      const name = digest ? `${g.version}-${digest}` : g.version;
      return image(`/preview/game/${name}.png`, g.manifest.name);
    };

    const site = async (): Promise<LinkPreview> => ({
      kind: 'site',
      ...SITE,
      url: `${origin}/`,
      image: await siteImage(SITE.title),
    });

    async function ofGame(slug: string, q: URLSearchParams): Promise<LinkPreview> {
      const g = await app.catalog.get(slug);
      if (!isPublic(g)) return site();
      const { name, description, daily } = g.manifest;
      const want = q.get('mode') ?? '';
      const mode = /^[a-z]{1,16}$/.test(want) && (want !== 'daily' || daily) ? want : null;
      const today = !!daily && (mode === 'daily' || !daily.optional);
      const every = cadenceOf(g.manifest);
      const own = every === 'day' ? "today's" : `this ${every}'s`;
      const about = description || (today ? `A new game every ${every}.` : 'Play on Zolvery.');
      const who = playersOf(g.manifest);
      return {
        kind: 'game',
        title: clip(today && daily?.optional ? `${name}: ${own} game` : name, 60),
        description: clip(who.inPerson ? `${who.label} · ${about}` : about, 120),
        url: `${origin}/play/${encodeURIComponent(g.slug)}${mode ? `?mode=${mode}` : ''}`,
        image: await gameImage(g),
      };
    }

    const tableAt = async (id: string) => {
      const found = id ? await tables.read(GUEST, id) : null;
      return found && isPublic(found.game) ? found : null;
    };

    // What games say of one moment each. Undefined while unknown.
    const nothing: Previewed = { summary: null, view: null };
    const known = remember<string, Previewed>(L.summaries, {
      of: (v) => JSON.stringify(v).length,
      most: L.summaryChars,
    });
    const asking = new Map<string, Promise<Previewed | undefined>>();
    async function ownView(r: MatchRecord): Promise<Previewed | undefined> {
      if (!r.match) return nothing;
      const key = `${r.id}:${r.version}:${r.match.seq}:${r.status}`;
      const hit = known.get(key);
      if (hit) return hit;
      let work = asking.get(key);
      if (!work) {
        if (asking.size >= L.summarizing || !allows(asked)) return undefined;
        const kind = app.catalog.preview?.(r.version);
        work = (
          kind
            ? matches.preview(r, kind)
            : matches.summarize(r).then((summary) => ({ summary, view: null }))
        )
          .catch((e) => {
            if (passing(e)) return undefined;
            if (!(e instanceof HttpError))
              console.error(`No summary of ${r.game}: ${JSON.stringify(String(e))}`);
            return nothing;
          })
          .then((v) => {
            asking.delete(key);
            if (v !== undefined) known.set(key, v);
            return v;
          });
        asking.set(key, work);
      }
      return within(work, L.summaryMs, undefined);
    }
    async function ownSummary(r: MatchRecord): Promise<Summary | null | undefined> {
      const v = await ownView(r);
      return v?.summary;
    }

    // Everything a picture shows names it, so a new player or score gets a new address.
    const keyOf = (...shown: unknown[]) =>
      createHash('sha256')
        .update(JSON.stringify([STYLE, ...shown]))
        .digest('base64url')
        .slice(0, 16);

    // Looked up when asked, since servers without profile pictures still have previews.
    const faces = () => app.services.find(PICTURES);
    /** The id of the profile picture everyone sees, unless `viewer` blocked its owner. */
    async function faceOf(player: string, viewer?: string | null) {
      const id = (await faces()?.of(player)) ?? null;
      return id && !(await blockedBy(app, viewer)).has(player) ? id : null;
    }
    const pixelsOf = async (id: string | null) =>
      id
        ? ((await faces()
            ?.pixels(id)
            .catch((e) => {
              console.error(e);
              return null;
            })) ?? null)
        : null;

    async function stateOf({ brief, game, record }: Found, viewer?: string | null) {
      const said = brief.match && record ? await ownView(record) : nothing;
      const own = said?.summary ?? null;
      // Devices that run a match alone can write any label.
      const summary = summarize(brief, own, record?.match ? record.result?.label : undefined);
      // A mini view may show what players made, so only games with little of that get one.
      const view = playerContentWithin(game, 'limited') ? said?.view : null;
      const board: Board | null = view ?? own?.board ?? null;
      const { ids, host, sender } = castOf(brief);
      const faces = ids.map((): string | null => null);
      let whole = said !== undefined;
      const [icon] = await Promise.all([
        digestOf(game.version),
        ...facesFor(summary, board, host, [sender], (i) => !!ids[i]).map(async (i) => {
          try {
            faces[i] = await faceOf(ids[i]!, viewer);
          } catch (e) {
            // The preview matters more than a profile picture.
            console.error(e);
            whole = false;
          }
        }),
      ]);
      const key = keyOf(brief.id, game.version, summary, board, icon, host, faces);
      return { summary, board, key, whole, host, faces };
    }

    async function ofTable(id: string, path: string): Promise<LinkPreview> {
      const found = await tableAt(id);
      if (!found) return site();
      const { brief } = found;
      const { summary, key } = await stateOf(found);
      const words = wording(summary);
      return {
        kind: 'table',
        ...words,
        // Keeping the turn in the address stops messengers reusing an earlier preview.
        url: origin + path,
        image: image(
          `/preview${tablePath(brief.id)}/${key}.png`,
          `${words.title}. ${words.description}`,
        ),
        table: brief,
        summary,
      };
    }

    async function ofTopic(id: string): Promise<LinkPreview> {
      const words = isCategory(id)
        ? { title: CATEGORIES[id], description: CATEGORY_INFO[id].about }
        : isTag(id)
          ? { title: tagInfo(id).name, description: tagInfo(id).about }
          : null;
      if (!words) return site();
      return { ...(await site()), kind: 'browse', ...words, url: `${origin}/browse/${id}` };
    }

    /** A place near the top of a public leaderboard as it stands now. */
    async function placeAt(link: PlaceLink, viewer?: string | null) {
      const g = boards ? await app.catalog.get(link.game) : null;
      if (!boards || !isPublic(g)) return null;
      const board = g.manifest.boards.find((b) => b.id === link.board);
      if (!board) return null;
      const today = platformDay();
      const day = link.day && link.day < today ? link.day : today;
      const { me, total } = await boards.list(g.slug, board, {
        day,
        limit: 1,
        viewer: link.player,
      });
      if (!me || !isTopPlace(me) || (isJudged(board) && me.rank > placesShown(total))) return null;
      const place = summarizePlace(g.manifest.name, board, me, total, day);
      const face = await faceOf(me.player, viewer);
      return { game: g, place, face, day, key: keyOf('place', 2, g.version, place, face) };
    }

    async function ofPlace(link: PlaceLink): Promise<LinkPreview | null> {
      const found = await placeAt(link);
      if (!found) return null;
      const { game, place, day, key } = found;
      const words = placeWording(place);
      const at = [game.slug, link.board, link.player, day].map(encodeURIComponent).join('/');
      return {
        kind: 'place',
        ...words,
        url: origin + placePath({ ...link, game: game.slug }),
        image: image(`/preview/place/${at}/${key}.png`, `${words.title}. ${words.description}`),
      };
    }

    /** A shared entry as anyone with its link sees it. */
    async function entryAt(link: string, viewer?: string | null) {
      const opened = await boards?.sharing.open(link, viewer ?? null);
      const g = opened ? await app.catalog.get(opened.game) : null;
      if (!boards || !opened || !isPublic(g)) return null;
      const e = await boards.sharing.show(opened, { id: null });
      const entry = summarizeEntry(g.manifest.name, e);
      const face = await faceOf(e.player);
      return { game: g, entry, face, key: keyOf('entry', g.version, entry, face) };
    }

    async function ofEntry(link: string, ref: string | null): Promise<LinkPreview> {
      const found = await entryAt(link);
      if (!found) return site();
      const { entry, key } = found;
      const words = entryWording(entry);
      return {
        kind: 'entry',
        ...words,
        url: origin + entryPath(link, isShareKind(ref) ? ref : undefined),
        image: image(`/preview/entry/${link}/${key}.png`, `${words.title}. ${words.description}`),
      };
    }

    async function of(url: URL): Promise<LinkPreview> {
      const entry = entryLinkAt(url.pathname);
      if (entry) return ofEntry(entry, url.searchParams.get('ref'));
      const link = readTableLink(url.pathname, url.search);
      if (link) return ofTable(link.id, link.path);
      const place = readPlaceLink(url.pathname, url.search);
      const placed = place && (await ofPlace(place));
      if (placed) return placed;
      const [, page, id, ...rest] = url.pathname.split('/');
      if (!id || rest.some(Boolean)) return site();
      if (page === 'browse') return ofTopic(id);
      if (page === 'play' || page === 'boards') return ofGame(decode(id), url.searchParams);
      return site();
    }
    app.services.provide(PREVIEWS, { of });

    app.dress((url) => async (html) => {
      if (url.pathname.startsWith('/embed/')) return { html };
      try {
        const p = await of(url);
        const place = !!readPlaceLink(url.pathname, url.search);
        return {
          html: withTags(html, p, url),
          headers:
            /^\/(table|t|e)\//.test(url.pathname) || place
              ? { 'x-robots-tag': 'noindex' }
              : undefined,
        };
      } catch (e) {
        // The page matters more than its preview.
        console.error(e);
        return { html };
      }
    });

    app.route('GET /api/preview', ({ url }) => {
      const path = url.searchParams.get('path') ?? '/';
      const at = path.startsWith('/') && !path.startsWith('//') ? URL.parse(path, origin) : null;
      if (!at || at.origin !== new URL(origin).origin)
        throw new HttpError(400, 'Give a path on this site');
      return of(at);
    });

    const png = (body: Body | null, cache: string, more?: Record<string, string>) => {
      if (!body) throw new HttpError(404, 'Not found');
      return new Reply(body, {
        'content-type': 'image/png',
        'cache-control': cache,
        'x-content-type-options': 'nosniff',
        ...more,
      });
    };
    const siteFile = () => fileBody(join(dir, SITE_CARD), false);
    const version = (file: string) => (file.endsWith('.png') ? file.slice(0, -4) : '');
    app.route(`GET ${SITE_PATH}`, async () => png(await siteFile(), 'no-cache'));
    app.route('GET /preview/site/:file', async ({ params }) => {
      const asked = version(params.file);
      const digest = await digestOfSite();
      const exact = !!digest && namesIcon({ digest }, asked);
      return png(asked ? await siteFile() : null, exact ? IMMUTABLE : 'no-cache');
    });
    /** Serves a built-in game's picture, named by its version and its icon's digest. */
    const ofVersion = (kind: string, load: (v: string) => Promise<Body | null>) =>
      app.route(`GET /preview/${kind}/:file`, async ({ params }) => {
        const [v, asked, ...rest] = version(params.file).split('-');
        const file = rest.length ? null : await load(v);
        const exact = namesIcon({ digest: file ? await digestOf(v) : undefined }, asked);
        return png(file, exact ? IMMUTABLE : 'no-cache');
      });
    ofVersion('game', cardOf);
    ofVersion('icon', (v) => builtFile(v, GAME_ICON_PNG));

    // Tiles are named by their own contents, since phones keep them for good.
    // The build draws each game's tile. Stock tiles, and those of games the
    // build drew none for, are drawn here.
    const tiles = remember<string, { body: Buffer; digest: string }>(L.tiles);
    const stock = (name: string): name is StockTile => name === 'latest' || name === 'plain';
    const tileDraws = app.clientLimit(L.tilesPerClientMinute, 60_000);
    const builtTile = (name: string) => (stock(name) ? undefined : app.catalog.tile?.(name));
    async function drawnTile(name: string, req?: IncomingMessage) {
      const hit = tiles.get(name);
      if (hit) return hit;
      const art = stock(name) ? name : await iconOf(name).catch(() => null);
      if (!art) return null;
      if (req) tileDraws(req);
      const body = widgetTile(art);
      if (!body) return null;
      const made = { body, digest: contentDigest('image/png', body) };
      tiles.set(name, made);
      return made;
    }
    const shownTile = async (name: string) => stock(name) || (await builtIn(name));
    async function tileOf(name: string, req: IncomingMessage) {
      if (!(await shownTile(name))) return null;
      const digest = builtTile(name);
      const body = digest && (await fileBody(join(dir, name, GAME_TILE), false));
      return digest && body ? { body, digest } : drawnTile(name, req);
    }
    async function tilePath(name: string) {
      if (!(await shownTile(name))) return null;
      // Naming a built tile reads nothing, so a long list costs little.
      const digest = builtTile(name) ?? (await drawnTile(name))?.digest;
      return digest ? `/preview/tile/${name}-${digest}.png` : null;
    }
    app.route('GET /preview/tile/:file', async ({ params, req }) => {
      const [name, asked, ...rest] = version(params.file).split('-');
      const found = rest.length ? null : await tileOf(name, req);
      return png(found?.body ?? null, namesIcon(found, asked) ? IMMUTABLE : 'no-cache');
    });
    app.services.provide(BOARD_ART, {
      board: drawBoard,
      piece: drawPiece,
      face: drawFace,
      glance: drawGlance,
      async picture(l, k, { icon, faces = {} } = {}) {
        return drawPicture(l.marks, l.w, l.h, k, await imagesOf(l.marks, icon, faces));
      },
      icon: (v) => iconOf(v).catch(() => null),
      faceOf,
      pixels: pixelsOf,
      summary: ownSummary,
      async tile(of) {
        const name = typeof of === 'string' ? of : of.version;
        return (await tilePath(name)) ?? (await tilePath('plain'))!;
      },
    });

    // Drawn pictures, oldest first.
    const cache = new Map<string, Buffer>();
    const drawing = new Map<string, Promise<Drawn>>();
    let held = 0;
    interface Drawn {
      body: Buffer;
      /** False when part of it is missing for now, so it isn't kept. */
      whole: boolean;
    }
    interface Picture {
      key: string;
      /** Shows a profile picture or an entry, which its owner or a moderator may take down. */
      personal?: boolean;
      draw(): Promise<Drawn>;
    }
    const iconFor = (v: string) => iconOf(v).catch(() => null);
    async function draw({ key, draw: paint }: Picture): Promise<Drawn> {
      const { body, whole } = await paint();
      if (!whole) return { body, whole };
      cache.set(key, body);
      held += body.length;
      for (const [k, old] of cache) {
        if (held <= L.cacheBytes) break;
        cache.delete(k);
        held -= old.length;
      }
      return { body, whole };
    }
    function picture(req: IncomingMessage, state: Picture): Drawn | Promise<Drawn> {
      const kept = cache.get(state.key);
      if (kept) return { body: kept, whole: true };
      const hit = drawing.get(state.key);
      if (hit) return hit;
      perClient(req);
      drawn('all');
      const work = draw(state).finally(() => drawing.delete(state.key));
      drawing.set(state.key, work);
      return work;
    }

    /** Sends a drawn picture, or the game's usual one when it can't be drawn now. */
    async function send(
      req: IncomingMessage,
      game: GameDetail,
      file: string,
      what: Picture,
      whole = true,
    ) {
      try {
        const made = await picture(req, what);
        const exact = whole && made.whole && version(file) === what.key;
        const lasts = !exact ? 'no-cache' : what.personal ? BRIEF : DAY_LONG;
        return png(made.body, lasts, { 'x-robots-tag': 'noindex' });
      } catch (e) {
        if (!(e instanceof HttpError)) console.error(`No preview of ${game.slug}: ${e}`);
      }
      return png((await cardOf(game.version)) ?? (await siteFile()), 'no-cache');
    }

    app.route('GET /preview/table/:id/:file', async ({ params, req, actor }) => {
      const found = await tableAt(params.id);
      if (!found) throw new HttpError(404, 'Not found');
      const { game } = found;
      const { summary, board, key, whole, host, faces } = await stateOf(found, actor.id);
      const paint = async () => {
        const [images, icon, ...px] = await Promise.all([
          imagesOf(boardMarks(board), game.version),
          iconFor(game.version),
          ...faces.map(pixelsOf),
        ]);
        return {
          body: drawSummary(summary, board, icon, { faces: px, host, images }),
          whole: faces.every((f, i) => !f || !!px[i]),
        };
      };
      const personal = faces.some(Boolean);
      return send(req, game, params.file, { key, personal, draw: paint }, whole);
    });

    app.route('GET /preview/entry/:link/:file', async ({ params, req, actor }) => {
      const found = await entryAt(params.link, actor.id);
      if (!found) throw new HttpError(404, 'Not found');
      const { game, entry, face, key } = found;
      const paint = async () => {
        const [icon, px] = await Promise.all([iconFor(game.version), pixelsOf(face)]);
        return { body: drawEntry(entry, icon, px), whole: !face || !!px };
      };
      return send(req, game, params.file, { key, personal: true, draw: paint });
    });

    app.route(
      'GET /preview/place/:game/:board/:player/:day/:file',
      async ({ params, req, actor }) => {
        const { game: slug, board, player, day } = params;
        const found = isDay(day)
          ? await placeAt({ game: slug, board, player, day }, actor.id)
          : null;
        if (!found) throw new HttpError(404, 'Not found');
        const { game, place, face, key } = found;
        const paint = async () => {
          const [icon, px] = await Promise.all([iconFor(game.version), pixelsOf(face)]);
          return { body: drawPlace(place, icon, px), whole: !face || !!px };
        };
        return send(req, game, params.file, { key, personal: !!face, draw: paint });
      },
    );
  },
});
