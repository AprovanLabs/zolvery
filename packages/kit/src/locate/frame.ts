// The frame's end of locating: lists what is on screen and follows a few things.
import { BRIDGE_NAMESPACE, sendParts } from '../runtime/bridge';
import {
  type Around,
  type Beside,
  BRIDGE_LOCATE,
  type GroupKind,
  IS,
  LOCATE_LIMITS as L,
  type LocateAsk,
  type Placed,
  packPlaced,
  packSighting,
  readLocate,
  SIDE,
  type Sighting,
  type Spot,
  type SpotGroup,
  type SpotKind,
} from './wire';

type Call = (namespace: string, operation: string, args: object) => Promise<unknown>;

const CONTROL =
  'button, a[href], input:not([type=hidden]), select, textarea, summary, [role=button], [role=radio], [role=tab], [role=checkbox], [role=switch], [role=option], [role=gridcell], [role=menuitem], [data-grab], [data-drop]';
const MARKED =
  '[data-cell], [data-place], .z-card, .z-pile, .z-die, .z-key, .z-letter, [data-line]';
const ALL = `${MARKED}, ${CONTROL}, [role=img][aria-label], [aria-label]`;
const PRESSED = 'button, a[href], input, select, summary, [role=button], [data-grab]';
/** Copies in flight and switches that belong to the platform. */
const SKIP = '.z-ghosts, [data-ghost], .z-auto, [inert]';

const clean = (t: string | null | undefined, max: number = L.label) =>
  (t ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

function named(el: Element): string {
  const by = el.getAttribute('aria-labelledby');
  return clean(
    el.getAttribute('aria-label') ||
      by
        ?.split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent ?? '')
        .join(' ') ||
      (el as HTMLInputElement).labels?.[0]?.textContent ||
      el.getAttribute('title') ||
      el.getAttribute('placeholder'),
  );
}

/** Text inside, with a space between elements. */
function textIn(el: Element): string {
  let out = '';
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n && out.length < L.label * 2; n = walk.nextNode()) {
    const tag = n.parentElement?.tagName.toLowerCase();
    if (tag !== 'style' && tag !== 'script') out += `${n.nodeValue} `;
  }
  return clean(out);
}

function shown(el: Element, r: DOMRect) {
  if (r.width < 4 || r.height < 4) return false;
  const s = getComputedStyle(el);
  if (s.visibility === 'hidden' || s.display === 'none') return false;
  return el.checkVisibility?.({ opacityProperty: true }) ?? true;
}

const kindOf = (el: Element): SpotKind | null => {
  const c = el.classList;
  if (c.contains('z-cell') && el.hasAttribute('data-cell')) return 'cell';
  if (el.hasAttribute('data-place')) return 'place';
  if (c.contains('z-pile')) return 'pile';
  if (c.contains('z-card')) return 'card';
  if (c.contains('z-die')) return 'die';
  if (c.contains('z-key') || c.contains('z-letter')) return 'key';
  if (c.contains('z-edge')) return 'line';
  if (el.matches(CONTROL)) return 'control';
  return null;
};

function idOf(el: Element, kind: SpotKind, label: string): string {
  const a = (n: string) => clean(el.getAttribute(n), L.id);
  switch (kind) {
    case 'cell':
      return a('data-cell');
    case 'place':
      return a('data-place');
    case 'card':
      return a('data-card').replace(/#\d+$/, '');
    case 'die':
      return a('data-die');
    case 'key':
      return a('data-key') || clean(label, L.id);
    case 'line':
      return a('data-line');
    default:
      return a('data-tool') || a('data-drop') || a('data-grab');
  }
}

/** A drop zone around several controls of its own, which are listed too. */
const tray = (el: Element) =>
  el.hasAttribute('data-drop') &&
  !el.matches(PRESSED) &&
  el.querySelectorAll(`${PRESSED}, [data-place], [data-drop]`).length > 1;

/** A labeled area around several labeled things, which are listed too. */
const area = (el: Element) =>
  !el.matches('[role=img], svg, svg *') && el.querySelectorAll('[role=img][aria-label]').length > 1;

const off = (el: Element) =>
  (el as HTMLButtonElement).disabled === true ||
  el.getAttribute('aria-disabled') === 'true' ||
  !!el.closest('fieldset:disabled');

/** Lists what is on screen, with the element behind each spot. */
export function sight(): { seen: Sighting; els: Element[] } {
  const found: { el: Element; kind: SpotKind; r: DOMRect }[] = [];
  const index = new Map<Element, number>();
  const around = (el: Element) => {
    for (let e = el.parentElement; e; e = e.parentElement) {
      const i = index.get(e);
      if (i !== undefined) return i;
    }
    return -1;
  };
  for (const el of document.body.querySelectorAll(ALL)) {
    if (found.length >= L.spots) break;
    if (el.closest(SKIP)) continue;
    let kind = kindOf(el);
    const outer = around(el);
    if (kind) {
      // A piece drawn inside a cell or a card belongs to it.
      const inTray = outer >= 0 && found[outer].kind === 'control' && tray(found[outer].el);
      if (outer >= 0 && kind !== 'card' && kind !== 'die' && kind !== 'control' && !inTray)
        continue;
      if (outer >= 0 && kind === 'control' && found[outer].kind !== 'thing' && !inTray) {
        if (found[outer].kind !== 'place' || found[outer].el.matches(CONTROL)) continue;
      }
      if (el.closest('[aria-hidden=true]') && !el.closest('.z-cardgroup, .z-dice-row')) continue;
    } else {
      if (
        (outer >= 0 && !area(found[outer].el)) ||
        el.closest('[aria-hidden=true]') ||
        el.querySelector(`${MARKED}, ${CONTROL}`)
      )
        continue;
      kind = 'thing';
    }
    const r = el.getBoundingClientRect();
    if (!shown(el, r)) continue;
    index.set(el, found.length);
    found.push({ el, kind, r });
  }

  // How many spots each ancestor holds, to group loose controls.
  const holds = new Map<Element, number>();
  for (const { el } of found)
    for (let e = el.parentElement; e; e = e.parentElement) holds.set(e, (holds.get(e) ?? 0) + 1);

  const groups: SpotGroup[] = [];
  const known = new Map<Element | string, number>();
  const groupOf = (el: Element, kind: SpotKind): number => {
    let root: Element | null = null;
    let k: GroupKind = 'other';
    let key: Element | string;
    if (kind === 'cell') {
      root = el.parentElement;
      k = root?.matches('[data-hex], [data-places]') ? 'free' : 'grid';
    } else if (kind === 'place') k = 'places';
    else if (kind === 'card' || kind === 'pile') {
      root = el.closest('.z-hand');
      k = root ? 'hand' : 'cards';
      root ??= el.closest('.z-piles, .z-spread, .z-trick, .z-cardfield') ?? el.parentElement;
    } else if (kind === 'die') {
      k = 'dice';
      root = el.parentElement;
      while (root?.parentElement && root.querySelectorAll('.z-die').length < 2)
        root = root.parentElement;
    } else if (kind === 'key') {
      k = 'keys';
      root = el.closest('.z-keys, .z-rack-tiles') ?? el.parentElement;
    } else if (kind === 'line') {
      k = 'lines';
      root = el.closest('.z-edges') ?? el.parentElement;
    } else {
      root = el.parentElement;
      // Things inside a labeled area are grouped by the nearest labeled part of it.
      const up = around(el);
      if (up >= 0) {
        const near = el.parentElement?.closest('[aria-label]');
        if (near && found[up].el.contains(near)) root = near;
      } else while (root?.parentElement && (holds.get(root) ?? 0) < 2) root = root.parentElement;
    }
    key = root ?? k;
    let g = known.get(key);
    if (g === undefined) {
      if (groups.length >= L.groups) return groups.length - 1;
      g = groups.length;
      known.set(key, g);
      const cols =
        k === 'grid'
          ? Number.parseInt((root as HTMLElement).style.getPropertyValue('--z-cols'), 10)
          : 0;
      groups.push({
        kind: k,
        label: root ? named(root) : '',
        cols: cols > 0 && cols <= 1000 ? cols : 0,
      });
    }
    return g;
  };

  const spots = found.map(({ el, kind, r }): Spot => {
    const said = textIn(el);
    const label =
      named(el) ||
      said ||
      clean(
        el.querySelector('img[alt]')?.getAttribute('alt') ||
          el.querySelector('[aria-label]')?.getAttribute('aria-label'),
      );
    // A die or a place may sit inside the control that presses it.
    const ctl = el.matches(CONTROL)
      ? el
      : kind === 'die' || kind === 'card'
        ? el.closest(CONTROL)
        : null;
    let is = 0;
    if (ctl) is |= IS.control | (off(ctl) ? 0 : IS.live);
    if (kind === 'place') {
      if (el.querySelector('[data-piece]')) is |= IS.full;
    } else if (said || [...el.children].some((c) => !c.matches('.z-trail, .z-note'))) is |= IS.full;
    if (
      el.hasAttribute('data-mark') ||
      el.hasAttribute('data-target') ||
      el.hasAttribute('data-hint')
    )
      is |= IS.hinted;
    if (el.matches('[data-down], [data-spent]') || el.closest('.z-dice-row[data-faded]'))
      is |= IS.down;
    if (el.hasAttribute('data-custom')) is |= IS.own;
    if (
      el.hasAttribute('data-selected') ||
      (ctl ?? el).matches('[aria-pressed=true], [aria-checked=true], [aria-selected=true]')
    )
      is |= IS.on;
    if (
      el.matches(
        'input:not([type=checkbox], [type=radio], [type=button], [type=submit], [type=range]), textarea',
      )
    )
      is |= IS.field;
    return {
      kind,
      id: idOf(el, kind, label),
      label,
      text: said === label ? '' : said,
      group: groupOf(el, kind),
      within: around(el),
      is,
      x: Math.round(r.left),
      y: Math.round(r.top),
      w: Math.round(r.width),
      h: Math.round(r.height),
    };
  });
  return {
    seen: {
      w: document.documentElement.clientWidth || innerWidth,
      h: Math.max(innerHeight, document.documentElement.scrollHeight),
      groups,
      spots,
    },
    els: found.map((f) => f.el),
  };
}

// Colors go through a canvas, which understands every CSS color syntax.
let pen: CanvasRenderingContext2D | null | undefined;
const colors = new Map<string, number[]>();
function rgba(c: string): number[] {
  let v = colors.get(c);
  if (!v) {
    if (pen === undefined)
      pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    if (!pen) return [0, 0, 0, 0];
    pen.clearRect(0, 0, 1, 1);
    pen.fillStyle = 'transparent';
    pen.fillStyle = c;
    pen.fillRect(0, 0, 1, 1);
    const d = pen.getImageData(0, 0, 1, 1).data;
    v = [d[0], d[1], d[2], d[3] / 255];
    if (colors.size > 200) colors.clear();
    colors.set(c, v);
  }
  return v;
}

/** The paint an element lays down itself. */
function paint(el: Element): number[] {
  const s = getComputedStyle(el);
  if (el instanceof SVGElement) {
    if (!(el instanceof SVGGeometryElement) || s.fill === 'none' || s.fill.startsWith('url'))
      return [0, 0, 0, 0];
    const c = rgba(s.fill);
    return [c[0], c[1], c[2], c[3] * Number(s.fillOpacity) * Number(s.opacity)];
  }
  const c = rgba(s.backgroundColor);
  if (c[3] < 0.5 && s.backgroundImage.includes('gradient')) {
    // A gradient is judged by its first color.
    const m = /(rgba?|hsla?|oklch|oklab|lab|lch|color)\([^()]*\)|#[0-9a-f]{3,8}/i.exec(
      s.backgroundImage,
    );
    if (m) return rgba(m[0]);
  }
  return c;
}

const bright = (c: number[]) => (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255;

/** Shapes of drawings that ignore the pointer, topmost first. */
function under(root: Element) {
  const out: SVGGeometryElement[] = [];
  for (const svg of root.querySelectorAll('svg')) {
    if (svg.closest('.z-cell, .z-ghosts, .z-trail-layer')) continue;
    if (getComputedStyle(svg).pointerEvents !== 'none') continue;
    out.push(...svg.querySelectorAll<SVGGeometryElement>('rect, path, circle, ellipse, polygon'));
    if (out.length > 300) break;
  }
  return out.slice(0, 300).reverse();
}

const covers = (g: SVGGeometryElement, x: number, y: number) => {
  const r = g.getBoundingClientRect();
  if (x < r.left || x > r.right || y < r.top || y > r.bottom) return false;
  const m = g.getScreenCTM();
  return !!m && g.isPointInFill(new DOMPoint(x, y).matrixTransform(m.inverse()));
};

/** Brightness of what lies around `el`, ignoring `el` itself. */
function lightAround(el: Element, r: DOMRect): number {
  const m = Math.max(3, Math.min(r.width, r.height) * 0.15);
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  const kin = el.closest('.z-cells');
  const shapes = under(kin ?? el.parentElement?.parentElement ?? document.body);
  const out: number[] = [];
  for (const [x, y] of [
    [cx, r.top - m],
    [cx, r.bottom + m],
    [r.left - m, cy],
    [r.right + m, cy],
  ]) {
    const px = Math.min(Math.max(x, 1), innerWidth - 1);
    const py = Math.min(Math.max(y, 1), innerHeight - 1);
    let sum = 0;
    let left = 1;
    const add = (e: Element) => {
      const c = paint(e);
      sum += bright(c) * c[3] * left;
      left *= 1 - c[3];
    };
    const rest = new Set(shapes);
    for (const e of document.elementsFromPoint(px, py)) {
      if (left < 0.05) break;
      if (el.contains(e)) continue;
      // Of a neighboring cell only the ground counts.
      const cell = kin && e.closest('.z-cell');
      if (cell && cell !== e) continue;
      if (e.closest('.z-ghosts, .z-trail-layer')) continue;
      for (const g of rest)
        if (e.contains(g)) {
          rest.delete(g);
          if (left > 0.05 && covers(g, px, py)) add(g);
        }
      add(e);
    }
    out.push(sum + left);
  }
  out.sort((a, b) => a - b);
  return (out[1] + out[2]) / 2;
}

function radiusOf(el: Element, w: number, h: number): number {
  const v = getComputedStyle(el).borderTopLeftRadius;
  const n = Number.parseFloat(v) || 0;
  const side = Math.min(w, h);
  return Math.min(side / 2, v.endsWith('%') ? (n / 100) * side : n);
}

const clear = (el: Element) => {
  const s = getComputedStyle(el);
  return (
    rgba(s.backgroundColor)[3] < 0.05 &&
    s.backgroundImage === 'none' &&
    (Number.parseFloat(s.borderTopWidth) === 0 || rgba(s.borderTopColor)[3] < 0.05)
  );
};

/** The part of a target worth outlining: the piece in a clear cell, or the target itself. */
function body(el: Element): Element {
  if (el.classList.contains('z-pile')) return el.querySelector('.z-stack') ?? el;
  if (el.classList.contains('z-edge')) return el.querySelector('i') ?? el;
  if (el.classList.contains('z-cell') && clear(el)) {
    const kids = [...el.children].filter((c) => !c.matches('.z-trail, .z-note'));
    if (kids.length === 1) {
      const a = el.getBoundingClientRect();
      const b = kids[0].getBoundingClientRect();
      if (b.width > a.width * 0.4 && b.height > a.height * 0.4) return kids[0];
    }
  }
  return el;
}

function turnOf(el: Element): number {
  const s = getComputedStyle(el);
  let deg = Number.parseFloat(s.rotate) || 0;
  const m = /^matrix\(([^)]+)\)/.exec(s.transform);
  if (m) {
    const [a, b] = m[1].split(',').map(Number);
    deg += (Math.atan2(b, a) * 180) / Math.PI;
  }
  return Math.abs(deg) < 0.5 ? 0 : Math.max(-360, Math.min(360, deg));
}

const tenth = (n: number) => Math.round(n * 10) / 10;

function place(el: Element, light?: number): Placed | null {
  if (!el.isConnected) return null;
  const b = body(el);
  const r = b.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return null;
  let { width: w, height: h } = r;
  let turn = 0;
  if (b instanceof HTMLElement && b.offsetWidth && b.offsetHeight) {
    turn = turnOf(b) || (b !== el ? turnOf(el) : 0);
    if (turn) {
      w = b.offsetWidth;
      h = b.offsetHeight;
    }
  }
  let rad = radiusOf(b, w, h);
  if (!rad && b !== el && Math.abs(w - h) < 3 && el.closest('.z-cells:has(> .z-points)'))
    rad = w / 2;
  if (!rad && el.matches('.z-cell') && el.closest('.z-cells:has(> .z-points), .z-cells[data-hex]'))
    rad = Math.min(w, h) / 2;
  return {
    x: tenth(r.left + r.width / 2 - w / 2),
    y: tenth(r.top + r.height / 2 - h / 2),
    w: tenth(w),
    h: tenth(h),
    r: tenth(rad),
    turn: tenth(turn),
    light: light ?? lightAround(el, el.getBoundingClientRect()),
  };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Gives pieces in flight a moment to land. */
async function settle() {
  await wait(30);
  const moving = (document.getAnimations?.() ?? []).filter((a) =>
    Number.isFinite(a.effect?.getComputedTiming().endTime),
  );
  if (moving.length)
    await Promise.race([Promise.allSettled(moving.map((a) => a.finished)), wait(350)]);
}

const besideOf = (r: DOMRect, text = ''): Beside => ({
  text,
  x: Math.round(r.left),
  y: Math.round(r.top),
  w: Math.round(r.width),
  h: Math.round(r.height),
});

const meets = (a: DOMRect, x: number, y: number, w: number, h: number) =>
  a.left < x + w && a.right > x && a.top < y + h && a.bottom > y;

/** Whether an element draws something of its own. */
const drawn = (el: Element) =>
  el.matches('img, svg, canvas, video') || (el instanceof HTMLElement && !clear(el));

/** The corners of a spot in which something is drawn. */
function busyIn(el: Element, r: DOMRect): number {
  const side = Math.min(16, r.width / 3, r.height / 3);
  const at = [
    [r.left, r.top],
    [r.right - side, r.top],
    [r.left, r.bottom - side],
    [r.right - side, r.bottom - side],
  ];
  let bits = 0;
  const mark = (b: DOMRect) => {
    // A backdrop over the whole spot leaves every corner alike.
    if (b.width * b.height > r.width * r.height * 0.6) return;
    at.forEach(([x, y], k) => {
      if (meets(b, x + 2, y + 2, side - 4, side - 4)) bits |= 1 << k;
    });
  };
  let n = 0;
  const range = document.createRange();
  for (const c of el.querySelectorAll('*')) {
    if (++n > 40 || bits === 15) break;
    if (c.closest('svg') && !c.matches('svg')) continue;
    if (drawn(c)) mark(c.getBoundingClientRect());
  }
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let t = walk.nextNode(); t && n++ < 60 && bits !== 15; t = walk.nextNode()) {
    if (!t.nodeValue?.trim()) continue;
    range.selectNodeContents(t);
    mark(range.getBoundingClientRect());
  }
  return bits;
}

/** Brightness of the page behind everything. */
function pageLight(): number {
  let sum = 0;
  let left = 1;
  const chain: Element[] = [];
  for (let e = document.elementFromPoint(2, innerHeight / 2); e; e = e.parentElement) chain.push(e);
  if (!chain.length) chain.push(document.body, document.documentElement);
  for (const e of chain) {
    const c = paint(e);
    sum += bright(c) * c[3] * left;
    left *= 1 - c[3];
    if (left < 0.05) break;
  }
  return sum + left;
}

/** A box grown by the solid rim that shadows and outlines draw around it. */
function rimmed(el: Element, r: DOMRect): DOMRect {
  const s = getComputedStyle(el);
  const ring =
    !s.outlineStyle || s.outlineStyle === 'none'
      ? 0
      : (Number.parseFloat(s.outlineWidth) || 0) + (Number.parseFloat(s.outlineOffset) || 0);
  let [left, top, right, bottom] = [ring, ring, ring, ring].map((v) => Math.max(0, v));
  for (const one of (s.boxShadow ?? '').split(/,(?![^(]*\))/)) {
    if (one.includes('inset')) continue;
    const [x = 0, y = 0, blur = 0, spread = 0] = (one.match(/-?[\d.]+px/g) ?? []).map(
      Number.parseFloat,
    );
    if (blur > 2) continue;
    left = Math.max(left, spread - x);
    right = Math.max(right, spread + x);
    top = Math.max(top, spread - y);
    bottom = Math.max(bottom, spread + y);
  }
  const cap = (v: number) => Math.min(v, 16);
  return new DOMRect(
    r.left - cap(left),
    r.top - cap(top),
    r.width + cap(left) + cap(right),
    r.height + cap(top) + cap(bottom),
  );
}

/** What lies around the spots of a list. */
export function aroundOf(seen: Sighting, els: Element[]): Around {
  const spots = new Set(els);
  const above = new Set<Element>();
  for (const el of els)
    for (let e = el.parentElement; e && !above.has(e); e = e.parentElement) above.add(e);
  const inSpot = (el: Element) => {
    for (let e: Element | null = el; e && !above.has(e); e = e.parentElement)
      if (spots.has(e)) return true;
    return spots.has(el);
  };

  const boards = seen.groups.map((g, i): Around['boards'][number] => {
    if (g.kind !== 'grid' && g.kind !== 'free') return null;
    const first = els[seen.spots.findIndex((p) => p.group === i)];
    const root = first?.parentElement;
    if (!root) return null;
    let el = root.closest('.z-coords, .z-clues') ?? root;
    let r = el.getBoundingClientRect();
    // A painted panel that hugs the cells is the board's edge.
    const hugs = (o: DOMRect) =>
      [r.left - o.left, r.top - o.top, o.right - r.right, o.bottom - r.bottom].every(
        (d) => d > -2 && d <= 24,
      );
    for (let e = root.parentElement, k = 0; e && k < 3; e = e.parentElement, k++) {
      const o = e.getBoundingClientRect();
      if (!hugs(o)) break;
      if (drawn(e)) {
        el = e;
        r = o;
        break;
      }
    }
    const b = besideOf(rimmed(el, r));
    return [b.x, b.y, b.w, b.h];
  });

  const holders: Beside[] = [];
  for (const e of above) {
    if (holders.length >= L.holders) break;
    const name = clean(e.getAttribute('aria-label'), L.id);
    if (!/\d/.test(name) || e.matches('.z-cells') || spots.has(e)) continue;
    holders.push(besideOf(e.getBoundingClientRect(), name));
  }

  const beside: Beside[] = [];
  const range = document.createRange();
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let t = walk.nextNode(); t && beside.length < L.around; t = walk.nextNode()) {
    const el = t.parentElement;
    const text = clean(t.nodeValue, L.id);
    if (!el || !text || el.closest(`style, script, ${SKIP}`) || inSpot(el)) continue;
    range.selectNodeContents(t);
    const r = range.getBoundingClientRect();
    if (shown(el, r)) beside.push(besideOf(r, text));
  }
  // Small pictures and painted panels outside the spots.
  const room = seen.w * seen.h;
  let n = 0;
  for (const el of document.body.querySelectorAll('*')) {
    if (beside.length >= L.around || ++n > 1500) break;
    if (above.has(el) || spots.has(el) || (el instanceof SVGElement && !el.matches('svg')))
      continue;
    if (inSpot(el) || el.closest(SKIP) || !drawn(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width * r.height > room * 0.4 || !shown(el, r)) continue;
    beside.push(besideOf(r));
  }

  const busy = els.map((el, i) => {
    const p = seen.spots[i];
    return p.w >= 28 && p.h >= 28 && /\d/.test(p.label) && !/^[a-z]\d|^row \d/i.test(p.label)
      ? busyIn(el, el.getBoundingClientRect())
      : 0;
  });
  return { light: pageLight(), beside, boards, holders, busy };
}

/** Where a whole spot is, for following a board. */
function whole(el: Element): Placed | null {
  if (!el.isConnected) return null;
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return null;
  return {
    x: tenth(r.left),
    y: tenth(r.top),
    w: tenth(r.width),
    h: tenth(r.height),
    r: 0,
    turn: 0,
    light: 1,
  };
}

/** Answers one line of questions. */
function lane(call: (args: object) => Promise<unknown>, side: boolean) {
  let now: { id: string; els: Element[] } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const follow = (id: string, els: Element[]) => {
    clearTimeout(timer);
    let last = '';
    let lights: (number | undefined)[] = [];
    let sending = false;
    const tick = () => {
      try {
        if (now?.id !== id) return;
        const at = els.map((el, i) => (!el ? null : side ? whole(el) : place(el, lights[i])));
        lights = at.map((p) => p?.light);
        const boxes = packPlaced(at);
        const key = JSON.stringify(boxes);
        if (key !== last && !sending) {
          last = key;
          sending = true;
          call({ id, boxes }).then(
            (o) => {
              sending = false;
              if ((o as { ok?: boolean })?.ok !== true) clearTimeout(timer);
            },
            () => clearTimeout(timer),
          );
        }
        timer = setTimeout(tick, side ? 250 : 120);
      } catch {
        clearTimeout(timer);
      }
    };
    tick();
  };

  return (ask: LocateAsk) => {
    clearTimeout(timer);
    try {
      if (ask.op === 'look') {
        const mine = { id: ask.id, els: [] as Element[] };
        now = mine;
        void (async () => {
          try {
            await settle();
            if (now !== mine) return;
            const { seen, els } = sight();
            mine.els = els;
            if (side) seen.around = aroundOf(seen, els);
            let packed = packSighting(seen);
            // Very long lists lose their inner text first.
            if (packed.length > L.chars) {
              for (const s of seen.spots) s.text = '';
              packed = packSighting(seen);
            }
            if (packed.length > L.chars && seen.around) {
              seen.around.beside = seen.around.beside.filter((b) => b.text).slice(0, 60);
              packed = packSighting(seen);
            }
            if (packed.length > L.chars) throw new Error('Too much on screen');
            await sendParts((p) => call({ id: ask.id, ...p }), packed, L.part);
          } catch {
            await call({ id: ask.id, failed: true }).catch(() => {});
          }
        })();
      } else if (ask.op === 'hold') {
        if (now?.id === ask.id) {
          const { els } = now;
          follow(
            ask.id,
            ask.spots.map((i) => els[i]),
          );
        }
      } else if (now?.id === ask.id) now = null;
    } catch {
      // An uncaught error here would stop the game.
    }
  };
}

/** Answers the host's questions about where things are. Other notices pass through. */
export function answerLocating<R extends object>(
  runtime: R & { call?: Call; onReveal?: (id: string) => void },
) {
  const other = runtime.onReveal;
  const call = (args: object) => runtime.call!(BRIDGE_NAMESPACE, BRIDGE_LOCATE, args);
  const main = lane(call, false);
  const side = lane(call, true);
  runtime.onReveal = (text) => {
    const ask = readLocate(text);
    if (!ask) return other?.(text);
    (ask.id.startsWith(SIDE) ? side : main)(ask);
  };
  return runtime;
}
