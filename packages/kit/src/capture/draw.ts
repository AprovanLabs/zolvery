// Draws what a document shows onto a canvas, without asking for screen access,
// so it works on phones too. The document is copied into an SVG image along
// with its stylesheets, and the browser lays that out and paints it.
import { STAND_IN, settleCss } from './css';

export interface DrawOptions {
  /** Pixels of the canvas per CSS pixel. */
  scale: number;
  /** Color behind the document. */
  background: string;
  /** An image, as a data URL, to show in place of an iframe. */
  frame?: (iframe: HTMLIFrameElement) => string | null;
}

const XHTML = 'http://www.w3.org/1999/xhtml';
const SVG = 'http://www.w3.org/2000/svg';
const URL_IN_CSS = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"'\s]*))\s*\)/g;
const SKIP = new Set(['script', 'noscript', 'link', 'meta', 'style', 'template', 'base', 'title']);
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
// biome-ignore lint/suspicious/noControlCharactersInRegex: XML can't hold these.
const NOT_XML = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g;

const MAX_PIXELS = 8_000_000;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const readUrl = (blob: Blob) =>
  new Promise<string>((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => no(r.error);
    r.readAsDataURL(blob);
  });

/** Loads files as data URLs, once each. Frames carry theirs inline already. */
function inliner() {
  const seen = new Map<string, Promise<string>>();
  return (src: string, base = location.href): Promise<string> => {
    if (!src) return Promise.resolve(BLANK);
    if (src.startsWith('data:')) return Promise.resolve(src);
    let url: string;
    try {
      url = new URL(src, base).href;
    } catch {
      return Promise.resolve(BLANK);
    }
    let got = seen.get(url);
    if (!got) {
      got = fetch(url, { credentials: 'same-origin' })
        .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
        .then(readUrl)
        .catch(() => BLANK);
      seen.set(url, got);
    }
    return got;
  };
}
type Inline = ReturnType<typeof inliner>;

async function inlineCss(css: string, base: string, inline: Inline) {
  const found = new Map<string, string>();
  await Promise.all(
    Array.from(css.matchAll(URL_IN_CSS), async ([all, a, b, c]) => {
      const src = a ?? b ?? c ?? '';
      if (src.startsWith('#') || src.startsWith('data:') || found.has(all)) return;
      found.set(all, `url("${await inline(src, base)}")`);
    }),
  );
  return found.size ? css.replace(URL_IN_CSS, (all) => found.get(all) ?? all) : css;
}

const texts = new Map<string, Promise<string>>();

/** A stylesheet as written. Rules added by script exist only parsed. */
async function textOf(sheet: CSSStyleSheet): Promise<string> {
  const parsed = () => Array.from(sheet.cssRules, (r) => r.cssText).join('\n');
  if (sheet.href) {
    let got = texts.get(sheet.href);
    if (!got) {
      got = fetch(sheet.href).then((r) => (r.ok ? r.text() : Promise.reject(new Error(''))));
      texts.set(sheet.href, got);
      got.catch(() => texts.delete(sheet.href!));
    }
    return got.catch(parsed);
  }
  const own = sheet.ownerNode?.textContent;
  return own || parsed();
}

async function styles(inline: Inline) {
  const parts = await Promise.all(
    [...Array.from(document.styleSheets), ...(document.adoptedStyleSheets ?? [])].map(
      async (sheet) => {
        if (sheet.disabled) return '';
        const media = sheet.media?.mediaText;
        if (media && !matchMedia(media).matches) return '';
        try {
          const css = settleCss(await textOf(sheet), (q) => matchMedia(q).matches);
          return await inlineCss(css, sheet.href ?? location.href, inline);
        } catch {
          return '';
        }
      },
    ),
  );
  return `z-html,z-body{display:block}z-body{margin:8px}
${parts.join('\n')}
*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important;scrollbar-width:none!important}`;
}

type Styled = Element & ElementCSSInlineStyle;
const set = (el: Element, props: Record<string, string>) => {
  for (const [k, v] of Object.entries(props)) (el as Styled).style?.setProperty(k, v, 'important');
};
const px = (n: number) => `${n}px`;
const KEPT = [
  'display',
  'position',
  'top',
  'right',
  'bottom',
  'left',
  'z-index',
  'width',
  'height',
  'box-sizing',
  'margin',
  'padding',
  'border',
  'border-radius',
  'background-color',
  'box-shadow',
  'opacity',
  'visibility',
  'transform',
  'flex',
  'align-self',
  'grid-area',
  'vertical-align',
];

/** Properties animations hold now, by element. */
function animated() {
  const held = new Map<Element, Record<string, string>>();
  for (const a of document.getAnimations?.() ?? []) {
    const effect = a.effect as KeyframeEffect | null;
    const el = effect?.target;
    if (!el || effect.pseudoElement) continue;
    const s = getComputedStyle(el);
    const props = held.get(el) ?? {};
    for (const k of effect.getKeyframes())
      for (const name of Object.keys(k)) {
        if (['offset', 'computedOffset', 'easing', 'composite'].includes(name)) continue;
        const prop = name.startsWith('--')
          ? name
          : name === 'cssFloat'
            ? 'float'
            : name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
        const v = s.getPropertyValue(prop);
        if (v) props[prop] = v;
      }
    held.set(el, props);
  }
  return held;
}

function copyAttrs(from: Element, to: Element) {
  for (const { name, value, namespaceURI } of Array.from(from.attributes)) {
    if (name.startsWith('on') || name === 'srcset' || name === 'loading') continue;
    try {
      to.setAttributeNS(namespaceURI, name, value);
    } catch {
      // A name XML doesn't allow.
    }
  }
}

/** Shifts an element without disturbing its layout or its own transform. */
function shift(el: Element, copy: Element, x: number, y: number) {
  const now = getComputedStyle(el).translate;
  const [tx = '0px', ty = '0px'] = now && now !== 'none' ? now.split(' ') : [];
  set(copy, { translate: `calc(${tx} + ${x}px) calc(${ty} + ${y}px)` });
}

/** What a field shows. Images leave placeholders out, so one stands in as the value. */
function typed(el: HTMLInputElement | HTMLTextAreaElement, copy: Element) {
  if (el.value || !el.placeholder) return el.value;
  const p = getComputedStyle(el, '::placeholder');
  const fade = Number(p.opacity);
  const color =
    fade < 1 ? `color-mix(in srgb, ${p.color} ${Math.round(fade * 100)}%, transparent)` : p.color;
  set(copy, { color, '-webkit-text-fill-color': color });
  return el.placeholder;
}

/** Copies the document as it stands into `doc`. */
async function copyDocument(doc: Document, o: DrawOptions, inline: Inline) {
  const moving = animated();
  const later: Promise<unknown>[] = [];
  const sx = scrollX;
  const sy = scrollY;

  const copy = (node: Node): Node | null => {
    if (node.nodeType === Node.TEXT_NODE) return doc.createTextNode(node.nodeValue ?? '');
    if (node.nodeType !== Node.ELEMENT_NODE) return null;
    const el = node as Element;
    const tag = el.localName;
    const html = el.namespaceURI === XHTML;
    if (html && (SKIP.has(tag) || tag === 'head')) return null;
    // The dialog that asked for the picture may already be open over the page.
    if (html && tag === 'dialog') return null;

    const swap = html && (tag === 'canvas' || tag === 'iframe' || tag === 'video');
    const out = doc.createElementNS(
      el.namespaceURI,
      swap ? 'img' : html && STAND_IN[tag] ? STAND_IN[tag] : tag,
    );
    copyAttrs(el, out);
    const s = getComputedStyle(el);
    const held = moving.get(el);
    if (held) set(out, held);
    const own = el.getAttribute('style');
    if (own?.includes('url('))
      later.push(
        inlineCss(out.getAttribute('style') ?? '', location.href, inline).then((v) =>
          out.setAttribute('style', v),
        ),
      );

    if (swap) {
      let src: string | null = null;
      try {
        if (tag === 'iframe') src = o.frame?.(el as HTMLIFrameElement) ?? null;
        else if (tag === 'canvas') src = (el as HTMLCanvasElement).toDataURL();
      } catch {
        src = null;
      }
      for (const a of ['src', 'srcdoc', 'sandbox', 'allow', 'width', 'height'])
        out.removeAttribute(a);
      out.setAttribute('src', src ?? BLANK);
      // Rules that name the original tag no longer apply.
      const kept: Record<string, string> = {};
      for (const k of KEPT) kept[k] = s.getPropertyValue(k);
      set(out, { ...kept, 'max-width': 'none', 'max-height': 'none', 'object-fit': 'fill' });
    } else if (html && tag === 'img') {
      const img = el as HTMLImageElement;
      out.setAttribute('src', BLANK);
      later.push(inline(img.currentSrc || img.src).then((v) => out.setAttribute('src', v)));
      if (s.display !== 'none' && s.width !== 'auto')
        set(out, { width: s.width, height: s.height });
    } else if (!html && tag === 'image') {
      const href = el.getAttribute('href') ?? el.getAttribute('xlink:href') ?? '';
      later.push(inline(href).then((v) => out.setAttribute('href', v)));
    } else if (html && tag === 'input') {
      const input = el as HTMLInputElement;
      if (input.type === 'checkbox' || input.type === 'radio')
        out.toggleAttribute('checked', input.checked);
      else if (input.type !== 'password' && input.type !== 'file')
        out.setAttribute('value', typed(input, out));
      else out.removeAttribute('value');
    } else if (html && tag === 'select') {
      for (const opt of Array.from((el as HTMLSelectElement).options)) {
        const c = doc.createElementNS(XHTML, 'option');
        c.textContent = opt.text;
        if (opt.selected) c.setAttribute('selected', '');
        out.appendChild(c);
      }
    } else if (html && tag === 'textarea') out.textContent = typed(el as HTMLTextAreaElement, out);
    else {
      for (const child of Array.from(el.childNodes)) {
        const c = copy(child);
        if (!c) continue;
        out.appendChild(c);
        if (html && (el.scrollTop || el.scrollLeft) && c.nodeType === Node.ELEMENT_NODE)
          shift(child as Element, c as Element, -el.scrollLeft, -el.scrollTop);
      }
    }

    if (html && (sx || sy) && s.display !== 'none') {
      const r = el.getBoundingClientRect();
      if (s.position === 'fixed') {
        // Fixed elements ignore the page's scrolling.
        if (el.parentElement !== document.body) shift(el, out, sx, sy);
      } else if (s.position === 'sticky' && !el.previousElementSibling) {
        const parent = el.parentElement!;
        const p = parent.getBoundingClientRect();
        const ps = getComputedStyle(parent);
        const top = p.top + Number.parseFloat(ps.borderTopWidth) + Number.parseFloat(ps.paddingTop);
        const moved = r.top - top - (Number.parseFloat(s.marginTop) || 0);
        if (moved > 0.5) shift(el, out, 0, moved);
      }
    }
    return out;
  };

  const root = copy(document.documentElement) as HTMLElement;
  await Promise.all(later);
  return root;
}

function load(src: string) {
  return new Promise<HTMLImageElement>((ok, no) => {
    const img = new Image();
    img.decoding = 'sync';
    img.onload = () => ok(img);
    img.onerror = () => no(new Error("The page couldn't be drawn"));
    img.src = src;
  });
}

const webkit = () =>
  typeof navigator !== 'undefined' &&
  /AppleWebKit/.test(navigator.userAgent) &&
  !/Chrome|Chromium|Edg\//.test(navigator.userAgent);

/** Draws the visible part of this document. */
export async function drawPage(o: DrawOptions): Promise<HTMLCanvasElement> {
  const width = document.documentElement.clientWidth || innerWidth;
  const height = innerHeight;
  const inline = inliner();
  const doc = document.implementation.createHTMLDocument('');
  const [css, root] = await Promise.all([styles(inline), copyDocument(doc, o, inline)]);

  const style = doc.createElementNS(XHTML, 'style');
  style.textContent = css;
  root.insertBefore(style, root.firstChild);
  set(root, {
    width: px(width),
    height: px(height),
    'min-height': '0',
    overflow: 'hidden',
    margin: '0',
  });
  const body = root.querySelector(STAND_IN.body);
  if (body && (scrollX || scrollY)) {
    const s = getComputedStyle(document.body);
    set(body, {
      position: 'relative',
      top: px((Number.parseFloat(s.top) || 0) - scrollY),
      left: px((Number.parseFloat(s.left) || 0) - scrollX),
    });
  }

  const markup = new XMLSerializer()
    .serializeToString(root)
    .replace(NOT_XML, '')
    .replace(/[\ud800-\udbff][\udc00-\udfff]|[\ud800-\udfff]/g, (c) => (c.length > 1 ? c : ''));
  const svg = `<svg xmlns="${SVG}" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><foreignObject x="0" y="0" width="100%" height="100%">${markup}</foreignObject></svg>`;
  // A blob address would taint the canvas in Chromium.
  const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

  const scale = Math.min(
    // WebKit misplaces shadows and fills when a canvas scales the image.
    webkit() ? Math.min(1, o.scale) : o.scale,
    // Phones refuse very large canvases, and a frame can be tall.
    Math.sqrt(MAX_PIXELS / Math.max(1, width * height)),
  );
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const pen = canvas.getContext('2d');
  if (!pen) throw new Error("The page couldn't be drawn");
  const paint = (img: HTMLImageElement) => {
    pen.fillStyle = o.background;
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.drawImage(img, 0, 0, canvas.width, canvas.height);
  };
  const img = await load(src);
  await img.decode?.().catch(() => undefined);
  paint(img);
  // WebKit paints fonts and images inside an SVG only on a later try.
  if (webkit())
    for (const ms of [50, 150, 300]) {
      await wait(ms);
      paint(await load(src));
    }
  return canvas;
}

/** Encodes a canvas as a JPEG data URL of at most `bytes`, lowering quality and then size. */
export function toJpeg(canvas: HTMLCanvasElement, bytes: number): string {
  let from = canvas;
  for (let round = 0; round < 6; round++) {
    for (const q of [0.85, 0.7, 0.55]) {
      const url = from.toDataURL('image/jpeg', q);
      if (!url.startsWith('data:image/jpeg')) throw new Error("The page couldn't be drawn");
      if (((url.length - 23) * 3) / 4 <= bytes) return url;
    }
    const next = document.createElement('canvas');
    next.width = Math.max(1, Math.round(from.width * 0.75));
    next.height = Math.max(1, Math.round(from.height * 0.75));
    next.getContext('2d')!.drawImage(from, 0, 0, next.width, next.height);
    from = next;
  }
  throw new Error('The screenshot is too large');
}
