// Measures a rendered game for the layout checks. Only scan frames carry it.
// It runs after the kit's runtime and before the game's code.

import { judgeNames } from '../ui/names';
import { judgeShifts, judgeWords, type Part, type Words } from './shift';

type Finding = [id: string, detail: string];

const w = window as any;
const runtime = w.__patchwork;
const errors: string[] = [];
const note = (e: unknown) => {
  if (errors.length < 5) errors.push(String((e as Error)?.message ?? e).slice(0, 160));
};
addEventListener('error', (e) => note(e.error ?? e.message));
addEventListener('unhandledrejection', (e) => note(e.reason));

// Mark whose piece each token and figure is, so pieces of different seats can be compared.
const kit = runtime.modules.zolvery;
if (kit) {
  const marked = { ...kit };
  for (const name of ['Token', 'Figure', 'Animal']) {
    const Piece = kit[name];
    if (!Piece) continue;
    marked[name] = (props: any) => {
      const el = Piece(props);
      return props.seat === undefined
        ? el
        : { ...el, props: { ...el.props, 'data-probe-seat': props.seat } };
    };
  }
  runtime.modules = { ...runtime.modules, zolvery: marked };
}

const all = (sel: string) => Array.from(document.body.querySelectorAll<HTMLElement>(sel));
const style = (el: Element) => getComputedStyle(el);
const box = (el: Element) => el.getBoundingClientRect();
const shown = (el: Element) => {
  const s = style(el);
  return s.display !== 'none' && s.visibility !== 'hidden' && Number(s.opacity) > 0.05;
};
const short = (t: string) => {
  const s = t.replace(/\s+/g, ' ').trim();
  return s.length > 30 ? `${s.slice(0, 29)}…` : s;
};
const labelOf = (el: HTMLElement): string => {
  const by = el.getAttribute('aria-labelledby');
  const named =
    el.getAttribute('aria-label') ||
    by
      ?.split(/\s+/)
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' ') ||
    (el as HTMLInputElement).labels?.[0]?.textContent ||
    el.getAttribute('title') ||
    el.getAttribute('placeholder') ||
    (el instanceof HTMLInputElement && /submit|button/.test(el.type) ? el.value : '') ||
    el.textContent ||
    el.querySelector('img[alt]')?.getAttribute('alt') ||
    el.querySelector('svg title')?.textContent ||
    el.querySelector('[aria-label]')?.getAttribute('aria-label') ||
    '';
  return named.trim();
};
const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

// Colors go through a canvas, which understands every CSS color syntax.
const pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
const colors = new Map<string, number[]>();
function rgba(c: string): number[] {
  let v = colors.get(c);
  if (!v) {
    if (!pen) return [0, 0, 0, 0];
    pen.clearRect(0, 0, 1, 1);
    pen.fillStyle = '#000';
    pen.fillStyle = c;
    pen.fillRect(0, 0, 1, 1);
    const d = pen.getImageData(0, 0, 1, 1).data;
    v = [d[0], d[1], d[2], d[3] / 255];
    colors.set(c, v);
  }
  return v;
}
const over = (top: number[], under: number[]) =>
  [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1);
const light = (c: number[]) => {
  const [r, g, b] = c.slice(0, 3).map((x) => {
    const v = x / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** The color behind an element, or null when an image or gradient makes it unknowable. */
function behind(el: Element): number[] | null {
  const layers: number[][] = [];
  for (let e: Element | null = el; e; e = e.parentElement) {
    const s = style(e);
    if (s.backgroundImage !== 'none') return null;
    const c = rgba(s.backgroundColor);
    if (c[3] > 0) layers.push(c);
    if (c[3] >= 1) break;
  }
  return layers.reduceRight((under, top) => over(top, under), [255, 255, 255, 1]);
}

function measure(): Finding[] {
  const out: Finding[] = [];
  const width = document.documentElement.clientWidth || innerWidth;
  const nodes = all('*').slice(0, 3000);

  // Collapsed boards.
  const painted = nodes.filter((el) => {
    const r = box(el);
    return r.width > 4 && r.height > 4 && shown(el);
  });
  if (!painted.length || document.body.scrollHeight < 24) out.push(['board', 'Nothing is drawn']);
  else
    for (const el of all('.z-cells, .z-edges, .z-grid, .z-hand, .z-trick, canvas')) {
      if (!shown(el) || (!el.childElementCount && el.tagName !== 'CANVAS')) continue;
      const r = box(el);
      const cols = Number(style(el).getPropertyValue('--z-cols')) || 1;
      const least = el.classList.contains('z-cells') ? Math.min(120, cols * 14) : 24;
      if (r.width < least || r.height < 8) {
        out.push([
          'board',
          `A ${el.classList.contains('z-hand') ? 'hand' : 'board'} is only ${Math.round(r.width)}×${Math.round(r.height)}px. Give its wrapper a width.`,
        ]);
        break;
      }
    }

  // Overflow.
  const clipped = (el: Element) => {
    for (let e = el.parentElement; e && e !== document.body; e = e.parentElement)
      if (style(e).overflowX !== 'visible') return true;
    return false;
  };
  let spill = 0;
  for (const el of painted) {
    const r = box(el);
    const by = Math.max(r.right - width, -r.left);
    if (by > spill && by > 4 && !clipped(el)) spill = by;
  }
  if (spill) out.push(['overflow', `Content runs ${Math.round(spill)}px past the edge`]);

  // Controls.
  const controls = all(
    'button, a[href], input:not([type=hidden]), select, textarea, [role=button]',
  ).filter((el) => shown(el) && box(el).width > 1);
  const tiny = controls.filter((el) => {
    if ((el as HTMLButtonElement).disabled || el.closest('p')) return false;
    const r = box(el);
    // Dense boards and keyboards are expected to be snug.
    const least = el.closest('.z-cells, .z-edges, .z-keys') ? 16 : 24;
    return Math.min(r.width, r.height) < least;
  });
  if (tiny.length) {
    const r = box(tiny[0]);
    out.push([
      'size',
      `${many(tiny.length, 'control')} hard to tap, such as one ${Math.round(r.width)}×${Math.round(r.height)}px`,
    ]);
  }
  const unnamed = controls.filter((el) => !labelOf(el));
  if (unnamed.length)
    out.push(['labels', `${many(unnamed.length, 'control')} without a label for screen readers`]);

  // Contrast.
  const faint: string[] = [];
  const words: Words[] = [];
  for (const el of painted) {
    if (faint.length > 20) break;
    const text = Array.from(el.childNodes)
      .filter((n) => n.nodeType === 3)
      .map((n) => n.textContent)
      .join('')
      .trim();
    if (!text || el.closest('[disabled], [aria-disabled=true], [aria-hidden=true], svg')) continue;
    const s = style(el);
    // Marks on pieces are sized to fit them.
    if (!el.closest('.z-cells, .z-clues, .z-edges, .z-card, .z-hand, .z-keys, .z-map, .z-letters'))
      words.push({
        text,
        size: Number.parseFloat(s.fontSize),
        cut:
          (s.overflowX === 'hidden' || s.overflowX === 'clip') && s.textOverflow !== 'ellipsis'
            ? el.scrollWidth - el.clientWidth
            : 0,
      });
    const back = behind(el);
    if (!back) continue;
    const [a, b] = [light(over(rgba(s.color), back)), light(back)];
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    const size = Number.parseFloat(s.fontSize);
    const large = size >= 24 || (size >= 18.5 && Number(s.fontWeight) >= 700);
    if (ratio < (large ? 2.5 : 3)) faint.push(text);
  }
  if (faint.length)
    out.push([
      'contrast',
      `${many(faint.length, 'piece')} of text hard to read, such as "${short(faint[0])}"`,
    ]);
  else {
    const poor = judgeWords(words);
    if (poor) out.push(['contrast', poor]);
  }

  // Pieces of different seats.
  const looks = new Map<string, Set<string>>();
  for (const el of all('[data-probe-seat]')) {
    const s = style(el);
    const shape = el.getAttribute('data-shape');
    const look = [
      s.backgroundColor,
      s.backgroundImage,
      s.color,
      s.borderTopColor,
      s.borderTopWidth,
      shape,
      s.rotate,
      // Counts on a piece change during play. Drawings and glyphs tell pieces apart.
      ...Array.from(el.childNodes, (n) =>
        n instanceof Element
          ? n.outerHTML
          : shape === 'glyph'
            ? n.textContent
            : n.textContent?.replace(/\d+/g, '#'),
      ),
      ...Array.from(el.querySelectorAll('path, circle, rect, ellipse, polygon'), (p) => {
        const q = style(p);
        return `${q.fill} ${q.stroke}`;
      }),
    ].join('|');
    const seat = el.getAttribute('data-probe-seat')!;
    if (!looks.has(seat)) looks.set(seat, new Set());
    looks.get(seat)!.add(look);
  }
  const sets = [...looks.values()];
  if (sets.some((a, i) => sets.some((b, j) => j > i && [...a].every((l) => b.has(l)))))
    out.push(['pieces', "Different players' pieces look the same"]);

  // Names the seats already show.
  const seated = all('.z-seats .z-seat-name').map((el) => el.textContent ?? '');
  if (seated.length > 1 && !document.querySelector('.z-council, .z-roster')) {
    const said: string[] = [];
    for (const el of painted) {
      if (el.closest('.z-seats, .z-hidden, svg, button, select, option, details')) continue;
      for (const n of el.childNodes) if (n.nodeType === 3) said.push(n.textContent ?? '');
    }
    const often = judgeNames(said.join('\n'), seated);
    if (often) out.push(['names', often]);
  }

  if (errors.length) out.push(['errors', errors[0]]);
  return out;
}

const PARTS: [name: string, sel: string, grows?: boolean][] = [
  ['the header', '.z-rolehead, .z-heading', true],
  ['the players', '.z-seats, .z-roster, .z-stats'],
  ['the board', '.z-cells, .z-edges, .z-table, .z-grow, .z-map, canvas'],
  ['the hand', '.z-hand'],
  ['the status line', '.z-status'],
  ['the buttons', '.z-controls'],
];

/** Where the main parts of the view sit, ignoring transforms. */
function look(): Part[] {
  const out: Part[] = [];
  for (const [name, sel, grows] of PARTS) {
    const el = document.body.querySelector<HTMLElement>(sel);
    if (!el || el.offsetHeight === undefined || el.offsetHeight < 4) continue;
    let top = 0;
    for (let e: HTMLElement | null = el; e; e = e.offsetParent as HTMLElement | null)
      top += e.offsetTop;
    out.push({ name, top, height: el.offsetHeight, grows });
  }
  return out;
}

const call = (op: string, args: object) => runtime.call('debug', op, args);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// The host says when to measure. Asking keeps the game's own inputs untouched.
(async () => {
  await wait(300);
  for (let i = 0; i < 10; i++) {
    const next = await call('next', {}).catch(() => null);
    if (!next?.go) return;
    if (next.steps) {
      const looks: Part[][] = [];
      await wait(next.wait ?? 400);
      looks.push(look());
      for (let k = 0; k < Math.min(next.steps, 8); k++) {
        await call('step', {});
        await wait(next.gap ?? 250);
        looks.push(look());
      }
      const moved = judgeShifts(looks);
      await call('found', { found: moved ? [['steady', moved]] : [] }).catch(() => null);
      continue;
    }
    await document.fonts?.ready;
    await wait(next.wait ?? 400);
    // Entrance animations move and fade what is measured.
    const moving = document
      .getAnimations()
      .filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime));
    if (moving.length)
      await Promise.race([Promise.allSettled(moving.map((a) => a.finished)), wait(1000)]);
    let found: Finding[];
    try {
      found = measure();
    } catch (e) {
      found = [['errors', `The layout check failed: ${(e as Error).message}`]];
    }
    await call('found', { found }).catch(() => null);
  }
})();
