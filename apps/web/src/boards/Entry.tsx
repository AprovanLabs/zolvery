// Draws a voted entry of any shape. See `VoteBoard.entry` in the game API.
import {
  type CSSProperties,
  createContext,
  type ReactNode,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { hasPreview, previewOf } from 'zolvery/platform';
import { type EntryFormat, type Json, pictureOf } from 'zolvery/runtime';
import { later } from '../app/later';

const SceneView = later(() => import('zolvery/scene').then((m) => m.SceneView));

interface Look {
  calm?: boolean;
  /** Leaves out `choices`, which the caller draws. */
  bare?: boolean;
  split?: [number, number];
}
const Looking = createContext<Look>({});

/** The two answers of a split entry, with how others answered once known. */
export function Choices({
  choices,
  split,
  mine,
  onPick,
  busy,
}: {
  choices: readonly string[];
  split?: [number, number];
  mine?: number | null;
  onPick?: (i: number) => void;
  busy?: boolean;
}) {
  return (
    <div className="entry-choices" data-split={split ? '' : undefined}>
      {choices.slice(0, 2).map((c, i) => {
        const style = split ? ({ '--share': `${split[i]}%` } as CSSProperties) : undefined;
        const inner = (
          <>
            <span>{c}</span>
            {split && <b>{split[i]}%</b>}
          </>
        );
        return onPick ? (
          <button
            key={i}
            type="button"
            className="entry-choice"
            style={style}
            aria-pressed={mine === i}
            aria-disabled={busy || mine != null || undefined}
            onClick={() => !busy && mine == null && onPick(i)}
          >
            {inner}
          </button>
        ) : (
          <div key={i} className="entry-choice" style={style}>
            {inner}
          </div>
        );
      })}
    </div>
  );
}

const literal = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Sets the given words in bold. */
function bolded(text: string, words: readonly string[] | undefined): ReactNode {
  const list = (words ?? []).filter(Boolean);
  if (!list.length) return text;
  const any = list
    .sort((a, b) => b.length - a.length)
    .map(literal)
    .join('|');
  const parts = text.split(new RegExp(`(?<![\\p{L}\\p{N}])(${any})(?![\\p{L}\\p{N}])`, 'iu'));
  return parts.map((t, i) => (i % 2 ? <strong key={i}>{t}</strong> : t));
}

function Picture({ of }: { of: Json }) {
  const { calm } = useContext(Looking);
  const scene = pictureOf(of);
  if (!scene || !(scene.width > 0 && scene.height > 0)) return null;
  return (
    <div
      className="entry-scene"
      style={{ '--aspect': scene.width / scene.height } as CSSProperties}
    >
      <SceneView scene={scene} calm={calm} waits bare />
    </div>
  );
}

const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const MAX_ITEMS = 60;
const MAX_SIDE = 64;
const MAX_DEPTH = 3;

type Scalar = string | number | boolean;
const isScalar = (v: Json): v is Scalar => v !== null && typeof v !== 'object';
const isColor = (v: Json): v is string => typeof v === 'string' && HEX.test(v);
const isObject = (v: Json): v is { [k: string]: Json } =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const scalars = (v: Json | undefined): v is Scalar[] =>
  Array.isArray(v) && v.length > 0 && v.every(isScalar);
const colors = (v: Json | undefined): v is string[] =>
  Array.isArray(v) && v.length > 0 && v.every(isColor);
const grid = (v: Json | undefined): v is (string | null)[][] =>
  Array.isArray(v) &&
  v.length > 0 &&
  v.length <= MAX_SIDE &&
  v.every(
    (r) =>
      Array.isArray(r) &&
      r.length > 0 &&
      r.length <= MAX_SIDE &&
      r.every((c) => c === null || c === '' || isColor(c)),
  ) &&
  v.some((r) => (r as Json[]).some(isColor));

const say = (v: Scalar) => (typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v));

/** "firstLine" or "first_line" as "First line". */
export function labelOf(key: string) {
  const t = key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLowerCase();
  return t ? t[0].toUpperCase() + t.slice(1) : key;
}

/** Plain text for any value, used past the nesting limit. */
function flat(v: Json): string {
  if (v === null) return '';
  if (isScalar(v)) return say(v);
  if (Array.isArray(v)) return v.map(flat).join(', ');
  return Object.entries(v)
    .map(([k, x]) => `${labelOf(k)}: ${flat(x)}`)
    .join(', ');
}

function Lines({ lines, format, bold }: { lines: string[]; format: EntryFormat; bold?: string[] }) {
  const shown = lines.slice(0, MAX_ITEMS);
  if (format === 'tags')
    return (
      <ul className="entry-tags">
        {shown.map((l, i) => (
          <li key={i}>{l}</li>
        ))}
      </ul>
    );
  if (format === 'list')
    return (
      <ul className="entry-list">
        {shown.map((l, i) => (
          <li key={i}>{bolded(l, bold)}</li>
        ))}
      </ul>
    );
  if (format === 'verse')
    return (
      <p className="entry-verse">
        {shown.map((l, i) => (
          <span key={i}>{l ? bolded(l, bold) : '\u00a0'}</span>
        ))}
      </p>
    );
  return <p className="entry-text">{bolded(lines.join('\n'), bold)}</p>;
}

function Text({
  text,
  format = 'text',
  bold,
}: {
  text: string;
  format?: EntryFormat;
  bold?: string[];
}) {
  if (format === 'text') return <p className="entry-text">{bolded(text, bold)}</p>;
  const lines = text.split('\n');
  return (
    <Lines
      lines={format === 'verse' ? lines : lines.filter((l) => l.trim())}
      format={format}
      bold={bold}
    />
  );
}

const Swatches = ({ list }: { list: string[] }) => (
  <div className="entry-swatches">
    {list.slice(0, 24).map((c, i) => (
      <span key={i} role="img" aria-label={c} title={c} style={{ background: c }} />
    ))}
  </div>
);

function Pixels({ rows }: { rows: (string | null)[][] }) {
  const width = Math.max(...rows.map((r) => r.length));
  return (
    <svg
      className="entry-pixels"
      viewBox={`0 0 ${width} ${rows.length}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label={`Drawing, ${width} by ${rows.length} pixels`}
    >
      {rows.flatMap((r, y) =>
        r.map((c, x) =>
          c ? <rect key={`${x},${y}`} x={x} y={y} width={1} height={1} fill={c} /> : null,
        ),
      )}
    </svg>
  );
}

function Fields({
  o,
  format,
  depth,
}: {
  o: { [k: string]: Json };
  format?: EntryFormat;
  depth: number;
}) {
  const look = useContext(Looking);
  const used = new Set<string>();
  const take = <T extends Json>(
    key: string,
    ok: (v: Json | undefined) => v is T,
  ): T | undefined => {
    const v = Object.hasOwn(o, key) ? o[key] : undefined;
    if (!ok(v)) return undefined;
    used.add(key);
    return v;
  };
  const str = (v: Json | undefined): v is string => typeof v === 'string';
  const title = take('title', str);
  const text = take('text', str);
  const lines = take('lines', scalars);
  const caption = take('caption', str);
  const tags = take('tags', scalars);
  const palette = take('colors', colors);
  const pixels = take('pixels', grid);
  const bold = take('bold', scalars)?.map(say);
  const choices = take('choices', scalars)?.map(say);
  const reveal = take('reveal', str);
  used.add('preview');
  const pictured = !!pictureOf(o);
  if (pictured) {
    used.add('scene');
    used.add('drawing');
  }
  const rest = Object.entries(o).filter(([k, v]) => !used.has(k) && v !== null && v !== '');
  return (
    <>
      {title && <p className="entry-title">{title}</p>}
      {pictured && <Picture of={o} />}
      {pixels && <Pixels rows={pixels} />}
      {palette && <Swatches list={palette} />}
      {text && <Text text={text} format={format} bold={bold} />}
      {lines && <Lines lines={lines.map(say)} format={format ?? 'text'} bold={bold} />}
      {choices && !look.bare && <Choices choices={choices} split={look.split} />}
      {rest.length > 0 && (
        <dl className="entry-fields">
          {rest.slice(0, 20).map(([k, v]) => (
            <div key={k}>
              <dt>{labelOf(k)}</dt>
              <dd>{draw(v, undefined, depth + 1)}</dd>
            </div>
          ))}
        </dl>
      )}
      {tags && <Lines lines={tags.map(say)} format="tags" />}
      {reveal && <p className="entry-reveal">{reveal}</p>}
      {caption && <p className="entry-caption">{caption}</p>}
    </>
  );
}

function draw(v: Json, format: EntryFormat | undefined, depth: number): ReactNode {
  if (v === null) return null;
  if (typeof v === 'string') return <Text text={v} format={format} />;
  if (isScalar(v)) return <p className="entry-text">{say(v)}</p>;
  if (depth > MAX_DEPTH) return <p className="entry-text">{flat(v)}</p>;
  if (isObject(v)) return <Fields o={v} format={format} depth={depth} />;
  if (grid(v)) return <Pixels rows={v} />;
  if (!format && colors(v)) return <Swatches list={v} />;
  if (scalars(v)) return <Lines lines={v.map(say)} format={format ?? 'list'} />;
  return (
    <ul className="entry-items">
      {v.slice(0, 20).map((x, i) => (
        <li key={i}>{draw(x, undefined, depth + 1)}</li>
      ))}
    </ul>
  );
}

/** A voted entry. Long entries start folded. */
export function Entry({
  entry,
  format,
  compact,
  whole,
  calm = compact,
  bare,
  split,
  veiled,
}: Look & {
  entry: Json | undefined;
  format?: EntryFormat;
  compact?: boolean;
  /** Never folds. */
  whole?: boolean;
  /** Starts with the entry's preview, when it has one. */
  veiled?: boolean;
}) {
  const [opened, setOpened] = useState(false);
  const veils = !!veiled && hasPreview(entry);
  const shown = veils && !opened ? previewOf(entry!) : entry;
  const body = useRef<HTMLDivElement>(null);
  const [long, setLong] = useState(false);
  const [open, setOpen] = useState(false);

  useLayoutEffect(() => {
    const el = body.current;
    if (!el || open || whole) return;
    const picture = el.querySelector<HTMLElement>(':scope > .entry-scene');
    const measure = () => {
      if (picture) el.style.setProperty('--picture', `${picture.offsetHeight}px`);
      setLong(el.scrollHeight > el.clientHeight + 4);
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [open, shown, whole]);

  return (
    <div className="board-entry" data-format={format} data-compact={compact || undefined}>
      <div
        ref={body}
        className="entry-body"
        data-fold={open || whole ? undefined : long ? 'cut' : 'on'}
      >
        <Looking value={{ calm, bare, split }}>{draw(shown ?? null, format, 0)}</Looking>
      </div>
      {veils && !opened ? (
        <button type="button" className="text-link" onClick={() => setOpened(true)}>
          Reveal
        </button>
      ) : (
        long && (
          <button
            type="button"
            className="text-link"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open ? 'Show less' : 'Show more'}
          </button>
        )
      )}
    </div>
  );
}
