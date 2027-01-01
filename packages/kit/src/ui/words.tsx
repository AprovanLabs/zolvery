import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { freeTile, spell } from '../play/tiles';
import { cx, vars } from './base';
import { useKeys } from './keys';
import { land, shake, slide, still } from './motion';

export interface SpellingOptions {
  /** The word starts over when this changes. Defaults to the letters themselves. */
  key?: string | number;
  /** Hears Enter. */
  onEnter?: (word: string) => void;
  /** Hears a typed letter that the rack doesn't have. */
  onMiss?: (letter: string) => void;
  /** Hears every change to the word. */
  onEdit?: () => void;
  /** Whether typing works. Defaults to true. */
  listen?: boolean;
  /** Longest word allowed. */
  max?: number;
}

/** A word being built from letter tiles. Made by `useSpelling`. */
export interface Spelling {
  rack: string;
  tiles: number[];
  word: string;
  /** Tile numbers in the order the rack shows them. */
  order: number[];
  add(tile: number): void;
  drop(tile: number): void;
  back(): void;
  clear(): void;
  shuffle(): void;
  enter(): void;
  /** Set when the tiles go onto a board, which then shows the word. */
  onBoard?: {
    /** A tile picked up and waiting for its square, or -1. */
    held: number;
    /** Names a tile as a piece for `useDragDrop`. */
    grab(tile: number): string;
    /** Names the rack as a target that takes tiles back. */
    drop: string;
  };
}

const roll = (seed: { current: number }) => {
  seed.current = (seed.current * 48271 + 11) % 2147483647;
  return seed.current / 2147483647;
};
export const inOrder = (rack: string) => Array.from(rack, (_, i) => i);

/** Returns a function that shuffles the order of a rack's tiles. */
export function useShuffler(rack: string) {
  const seed = useRef(rack.length * 7919 + (rack.charCodeAt(0) || 1));
  return (was: number[]) => {
    const next = was.slice();
    for (let tries = 0; tries < 8 && spell(rack, next) === spell(rack, was); tries++)
      for (let i = next.length - 1; i > 0; i--) {
        const j = Math.floor(roll(seed) * (i + 1));
        [next[i], next[j]] = [next[j], next[i]];
      }
    return next;
  };
}

/** Lets Enter play a typed word even while a button has focus. Set the result's `current` on typing. */
export function useTypedEnter(listening: boolean, ready: () => boolean, enter: () => void) {
  const typed = useRef(false);
  const submit = useRef({ ready, enter });
  submit.current = { ready, enter };
  useEffect(() => {
    if (!listening) return;
    const on = new AbortController();
    addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Tab') typed.current = false;
        else if (e.key === 'Enter' && typed.current && submit.current.ready()) {
          if ((e.target as HTMLElement).closest?.('input, select, textarea, dialog')) return;
          e.preventDefault();
          e.stopPropagation();
          if (!e.repeat) submit.current.enter();
        }
      },
      { signal: on.signal, capture: true },
    );
    return () => on.abort();
  }, [listening]);
  return typed;
}

/**
 * Builds a word from the letters of `rack` by tapping or typing. Backspace
 * takes back a letter, Escape clears, and Enter calls `onEnter`. Give the
 * result to `<LetterRack>`.
 */
export function useSpelling(rack: string, o: SpellingOptions = {}): Spelling {
  const key = `${o.key ?? ''}:${rack}`;
  const [draft, setDraft] = useState<{ key: string; tiles: number[]; order: number[] } | null>(
    null,
  );
  const now = draft && draft.key === key ? draft : { key, tiles: [], order: inOrder(rack) };
  // Keys can arrive faster than renders.
  const latest = useRef(now);
  latest.current = now;
  const set = (tiles: number[], order = latest.current.order) => {
    if (latest.current.key !== key) return;
    latest.current = { key, tiles, order };
    setDraft(latest.current);
    o.onEdit?.();
  };
  const add = (i: number) => {
    const t = latest.current.tiles;
    if (i < 0 || i >= rack.length || t.includes(i) || t.length >= (o.max ?? rack.length)) return;
    set([...t, i]);
  };
  const drop = (i: number) => set(latest.current.tiles.filter((t) => t !== i));
  const back = () => set(latest.current.tiles.slice(0, -1));
  const clear = () => set([]);
  const enter = () => {
    const w = spell(rack, latest.current.tiles);
    if (w) o.onEnter?.(w);
  };
  const shuffler = useShuffler(rack);
  const shuffle = () => set(latest.current.tiles, shuffler(latest.current.order));

  // After typing, Enter plays the word even while a button has focus.
  const listening = o.listen !== false;
  const typed = useTypedEnter(listening, () => latest.current.tiles.length > 0, enter);

  useKeys(
    !listening
      ? undefined
      : (k) => {
          const t = latest.current.tiles;
          if (k === 'Enter') {
            if (!t.length || !o.onEnter) return;
            enter();
          } else if (k === 'Backspace') back();
          else if (k === 'Escape') {
            if (!t.length) return;
            clear();
          } else if (/^[a-zA-Z]$/.test(k)) {
            typed.current = true;
            const l = rack.includes(k.toLowerCase()) ? k.toLowerCase() : k.toUpperCase();
            const i = freeTile(rack, l, t);
            if (i < 0) o.onMiss?.(k.toUpperCase());
            else add(i);
          } else return;
          return true;
        },
  );
  return {
    rack,
    tiles: now.tiles,
    word: spell(rack, now.tiles),
    order: now.order,
    add,
    drop,
    back,
    clear,
    shuffle,
    enter,
  };
}

/**
 * Letter tiles with the word being spelled above them. Tap a tile to add it
 * and tap it again to take it back. `tone` colors the word, and a new
 * `shake` value shakes it. Without `spelling`, pass `letters` to only show them.
 */
export function LetterRack({
  spelling,
  letters,
  tone,
  shake: shaken,
  placeholder = 'Tap or type letters',
  disabled,
  bare,
  className,
}: {
  spelling?: Spelling;
  letters?: string;
  tone?: 'good' | 'bad';
  shake?: number;
  placeholder?: ReactNode;
  disabled?: boolean;
  /** Leaves out the word above the tiles. `'pick'` keeps chosen tiles lit, as when choosing some to swap. */
  bare?: boolean | 'pick';
  className?: string;
}) {
  const board = spelling?.onBoard;
  const rack = spelling?.rack ?? letters ?? '';
  const order = spelling?.order ?? inOrder(rack);
  const tiles = spelling?.tiles ?? [];
  const word = useRef<HTMLFieldSetElement>(null);
  const row = useRef<HTMLFieldSetElement>(null);
  const spots = useRef(new Map<number, { x: number; y: number }>());
  const shown = useRef<string | null>(null);

  useLayoutEffect(() => {
    const els = [...(row.current?.children ?? [])] as HTMLElement[];
    const fresh = shown.current !== rack;
    shown.current = rack;
    els.forEach((el, k) => {
      const i = order[k];
      const at = { x: el.offsetLeft, y: el.offsetTop };
      const was = spots.current.get(i);
      spots.current.set(i, at);
      if (still()) return;
      if (fresh) land(el, k * 35);
      else if (was && (was.x !== at.x || was.y !== at.y)) slide(el, was.x - at.x, was.y - at.y);
    });
  }, [rack, order]);
  useLayoutEffect(() => {
    const el = word.current ?? row.current;
    if (shaken && el) shake(el);
  }, [shaken]);

  const up = (i: number) => rack[i].toUpperCase();
  const perRow = rack.length > 8 ? Math.ceil(rack.length / 2) : Math.max(rack.length, 1);

  return (
    <div
      className={cx('z-letters z-grow', className)}
      data-bare={bare === 'pick' ? 'pick' : bare || board ? true : undefined}
      data-drop={board?.drop}
      style={vars({ '--z-cols': perRow })}
    >
      {spelling && !bare && !board && (
        <fieldset
          ref={word}
          className="z-spelled"
          aria-label={tiles.length ? `Word ${spelling.word.toUpperCase()}` : 'Word'}
          data-tone={tone}
        >
          {tiles.length ? (
            tiles.map((i) => (
              <button
                key={i}
                type="button"
                aria-label={`Remove ${up(i)}`}
                disabled={disabled}
                onClick={() => spelling.drop(i)}
              >
                {up(i)}
              </button>
            ))
          ) : (
            <span>{placeholder}</span>
          )}
        </fieldset>
      )}
      <fieldset ref={row} className="z-rack-tiles" aria-label="Letters">
        {order.map((i) =>
          spelling ? (
            <button
              key={i}
              type="button"
              className="z-letter"
              aria-label={up(i)}
              aria-pressed={tiles.includes(i) || board?.held === i}
              data-held={board?.held === i || undefined}
              data-grab={board && !disabled && !tiles.includes(i) ? board.grab(i) : undefined}
              disabled={disabled}
              onClick={() => (tiles.includes(i) ? spelling.drop(i) : spelling.add(i))}
            >
              {up(i)}
            </button>
          ) : (
            <span key={i} className="z-letter">
              {up(i)}
            </span>
          ),
        )}
      </fieldset>
    </div>
  );
}
