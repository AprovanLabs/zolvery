import { type CSSProperties, type MouseEvent, useRef, useState } from 'react';
import {
  Board,
  defineGame,
  onlySolution,
  puzzleBank,
  SheetControls,
  SheetHeader,
  sheetPuzzle,
  useBoardMotion,
  useDragDrop,
  useKeys,
  useSheet,
  type ViewProps,
} from 'zolvery';
import { Portrait } from './art';
import bank from './puzzles.txt';
import {
  type Clue,
  easiest,
  forDay,
  homesOf,
  judge,
  place,
  read,
  rowOf,
  type Street,
  search,
} from './street';
import { themeOf } from './themes';
import { called, cap, phrase, SPECIAL, sentence } from './words';
import './style.css';

// `pnpm puzzles who-lives-where` generates these.
const puzzles = puzzleBank(bank);

export const game = defineGame(
  sheetPuzzle<Street>({
    name: 'Who Lives Where',
    description: 'Follow the clues to work out who lives in each home along the street.',
    make: (level, random, day) => (day ? forDay(puzzles, day) : puzzles.pick(level, random)),
    read,
    // Two easy and two hard streets a week, 200 of each.
    distinct: 700,
    solve: (s) => onlySolution(search(s)),
    most: 10,
    write: place,
    next: easiest,
  }),
);

const MARKS: Record<string, string> = {
  same: 'M7 9h10M7 15h10',
  differ: 'M7 9h10M7 15h10M15 5L9 19',
  touch: 'M12 5v14',
  apart: 'M8 8l8 8M16 8l-8 8',
  right: 'M9 6l6 6-6 6',
  far: 'M2 12h.01M7 12h.01M12 12h10M17 7l5 5-5 5',
  gap: 'M7 8h10v8H7z',
  inward: 'M6 12h12M13 7l5 5-5 5',
  back: 'M18 12H6M11 7l-5 5 5 5',
  mid: 'M4 12h.01M12 12h.01M20 12h.01',
  wall: 'M12 3v18',
  ends: 'M3 12h18M7 8l-4 4 4 4M17 8l4 4-4 4',
  close: 'M10 12h4',
  long: 'M2 12h.01M8.5 12h.01M15 12h.01M22 12h.01',
  met: 'M5 12.5l4.5 4.5L19 7.5',
  broken: 'M7 7l10 10M17 7L7 17',
};

const Mark = ({ name }: { name: string }) => (
  <svg className="w-mark" data-mark={name} viewBox="0 0 24 24" aria-hidden="true">
    <path d={MARKS[name]} />
  </svg>
);

/** A clue drawn as icons with signs between them. */
function sketch(c: Clue, n: number): (number | string)[] {
  let [a, b, d] = c.of;
  if ((c.kind === 'with' || c.kind === 'without') && a >= n) [a, b] = [b, a];
  switch (c.kind) {
    case 'with':
      return [a, 'same', b];
    case 'without':
      return [a, 'differ', b];
    case 'beside':
      return [a, 'touch', b];
    case 'apart':
      return [a, 'apart', b];
    case 'next':
      return [a, 'right', b];
    case 'before':
      return [a, 'far', b];
    case 'gap':
      return [a, 'gap', b];
    case 'end':
      return ['wall', a];
    case 'inside':
      return ['inward', a, 'back'];
    case 'between':
      return [b, 'mid', a, 'mid', d];
    case 'flanked':
      return [b, 'touch', a, 'touch', d];
    case 'either':
      return [a, 'same', b, 'or', d];
    case 'ends':
      return [a, 'ends', b];
    case 'nearer':
      return [a, 'close', b, 'long', d];
  }
}

/** The roof over each kind of home. */
const ROOFS: Record<string, string> = {
  lane: 'M2 30L50 3l48 27z',
  farm: 'M2 30L14 12 50 3l36 9 12 18z',
  harbor: 'M2 30h96V24H84V10H16v14H2zM42 10V2h16v8z',
  garden: 'M2 30C10 10 30 3 50 3s40 7 48 27z',
  ridge: 'M2 30L50 1l48 29zM70 14V5h10v15z',
};

type Held = { item: number } | { cell: number } | null;

export default function View({ state, move, result }: ViewProps<typeof game>) {
  const sheet = useSheet<typeof state>(move, {
    write: place,
    unit: { one: 'spot', many: 'spots' },
  });
  const { state: s, live } = sheet;
  const { n, cast, cells } = s;
  const theme = themeOf(s.theme)!;
  const Home = cap(theme.home);
  const at = homesOf(cells);
  const root = useRef<HTMLDivElement>(null);
  useBoardMotion(root);

  const [choice, setChoice] = useState<Held>(null);
  const [crossed, setCrossed] = useState<number[]>([]);

  const now = () => cells.map((_, i) => sheet.at(i));
  const cellOf = (item: number) => now().indexOf(item + 1);
  const spot = (item: number, home: number) => rowOf(n, item) * n + home;
  const held: Held = live && choice && ('item' in choice || !cells[choice.cell]) ? choice : null;
  const heldItem = held && 'item' in held ? held.item : -1;
  const heldCell = held && 'cell' in held ? held.cell : -1;

  const focus = (selector: string) =>
    setTimeout(() => root.current?.querySelector<HTMLElement>(selector)?.focus(), 0);
  const focusWaiting = (near: number) => {
    const board = now();
    const free = cast.map((_, i) => i).filter((i) => !board.includes(i + 1));
    const next = free.find((i) => i > near) ?? free[0];
    if (next !== undefined) focus(`[data-grab="${next}"]`);
  };

  const put = (item: number, home: number) => {
    setChoice(null);
    sheet.fill([[spot(item, home), item + 1]]);
  };
  const take = (item: number) => {
    setChoice(null);
    const c = cellOf(item);
    if (c >= 0) sheet.fill([[c, 0]]);
  };

  const drag = useDragDrop(
    root,
    live
      ? (piece, target) => {
          const item = Number(piece);
          if (target === 'tray') return take(item);
          const home = Number(target);
          if (cellOf(item) === spot(item, home)) return setChoice(null);
          put(item, home);
        }
      : undefined,
    { accepts: (piece, target) => target !== 'tray' || cellOf(Number(piece)) >= 0 },
  );
  const moving = drag.held !== null ? Number(drag.held) : heldItem;

  const pressCell = (c: number, e: MouseEvent) => {
    const keyed = e.detail === 0;
    const item = sheet.at(c) - 1;
    sheet.say(null);
    if (heldItem >= 0) {
      if (item === heldItem) {
        take(item);
        if (keyed) focus(`[data-grab="${item}"]`);
        return;
      }
      const fromTray = cellOf(heldItem) < 0;
      put(heldItem, c % n);
      if (keyed && fromTray) focusWaiting(heldItem);
      return;
    }
    if (item >= 0) setChoice({ item });
    else setChoice(heldCell === c ? null : { cell: c });
  };
  const pressWaiting = (item: number, e: MouseEvent) => {
    sheet.say(null);
    if (heldCell >= 0 && rowOf(n, heldCell) === rowOf(n, item)) {
      put(item, heldCell % n);
      if (e.detail === 0) focusWaiting(item);
      return;
    }
    setChoice(heldItem === item ? null : { item });
  };

  useKeys(
    live
      ? (key, e) => {
          const el = (e.target as Element | null)?.closest?.<HTMLElement>(
            '[data-grab],[data-cell]',
          );
          const focused = el?.dataset.grab !== undefined ? Number(el.dataset.grab) : -1;
          const item = heldItem >= 0 ? heldItem : focused;
          if (key === 'Escape') {
            if (!held) return false;
            setChoice(null);
            return true;
          }
          if (/^[1-9]$/.test(key) && Number(key) <= n) {
            if (item < 0) {
              sheet.say('Pick someone first.');
              return true;
            }
            const fromTray = cellOf(item) < 0;
            put(item, Number(key) - 1);
            if (focused >= 0) {
              if (fromTray) focusWaiting(item);
              else focus(`[data-cell="${spot(item, Number(key) - 1)}"]`);
            }
            return true;
          }
          if (key === 'Backspace' || key === 'Delete') {
            if (item < 0 || cellOf(item) < 0) return false;
            take(item);
            return true;
          }
          if (/^[a-z]$/i.test(key)) {
            const found = cast.findIndex((w) => w[0].toLowerCase() === key.toLowerCase());
            if (found < 0) return false;
            sheet.say(null);
            if (heldCell >= 0 && rowOf(n, heldCell) === rowOf(n, found)) put(found, heldCell % n);
            else {
              setChoice({ item: found });
              focus(`[data-grab="${found}"]`);
            }
            return true;
          }
          return false;
        }
      : undefined,
  );

  // Looks never repeat along one street.
  const looks: number[] = [];
  for (let i = 0; i < n; i++) {
    let l = theme.people.indexOf(cast[i]) % 8;
    while (looks.includes(l)) l = (l + 1) % 8;
    looks.push(l);
  }
  const art = (i: number) => <Portrait name={cast[i]} look={i < n ? looks[i] : undefined} />;
  const body = (i: number) => (
    <span className="w-body" data-piece={`i${i}`}>
      {art(i)}
      <span className="w-name" data-long={cast[i].length > 6 || undefined}>
        {cap(cast[i])}
      </span>
    </span>
  );

  const verdicts = s.clues.map((c) => judge(n, c, at));
  const full = cells.every((v) => v);
  const broken = verdicts.filter((v) => v === 'broken').length;
  const what = (row: number) => (row ? theme.thing[0] : 'resident');

  let status = `Drag or tap each resident and ${theme.thing[0]} into a ${theme.home}.`;
  if (sheet.started) status = 'Tap someone to move them. Tap twice to take them out.';
  if (broken) status = broken === 1 ? 'One clue is broken.' : `${broken} clues are broken.`;
  if (full && broken) status = `Not quite. ${status}`;
  if (heldItem >= 0) {
    status =
      at[heldItem] >= 0
        ? `Pick another ${theme.home}, or tap again to take ${called(s, heldItem)} out.`
        : `Pick a ${theme.home} for ${called(s, heldItem)}.`;
  } else if (heldCell >= 0) {
    const kind = what(rowOf(n, heldCell));
    status = `Pick ${/^[aeio]/.test(kind) ? 'an' : 'a'} ${kind} for ${theme.home} ${(heldCell % n) + 1}.`;
  }

  const special = s.clues.find((c) => SPECIAL[c.kind]);

  return (
    <Board accent="sky" width={760} className="who" style={{ '--n': n } as CSSProperties}>
      <SheetHeader sheet={sheet} label="Placed" />
      <div className="w-main z-grow" data-theme={theme.id} data-n={n}>
        <div className="w-title">
          <h2>{theme.name}</h2>
          {special && (
            <span>
              {s.level ? 'Extra clue' : 'Weekend clue'}: {SPECIAL[special.kind]}
            </span>
          )}
        </div>
        {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout */}
        <div className="w-play" ref={root} role="group" aria-label={theme.name}>
          <div className="w-street">
            {Array.from({ length: n }, (_, h) => (
              <div
                key={h}
                className="w-home"
                data-drop={h}
                data-aim={moving >= 0 && at[moving] !== h ? true : undefined}
              >
                <div className="w-roof">
                  <svg viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
                    <path d={ROOFS[theme.id]} vectorEffect="non-scaling-stroke" />
                  </svg>
                  <b>{h + 1}</b>
                </div>
                <div className="w-walls">
                  {[h, n + h].map((c) => {
                    const i = cells[c] - 1;
                    const wrong = sheet.isWrong(c);
                    const on = i >= 0 ? heldItem === i : heldCell === c;
                    const open = i < 0 && moving >= 0 && rowOf(n, moving) === rowOf(n, c);
                    return (
                      <button
                        key={c}
                        type="button"
                        className="w-slot"
                        data-cell={c}
                        data-place={c}
                        data-grab={i >= 0 && live ? i : undefined}
                        data-empty={i < 0 || undefined}
                        data-open={open || undefined}
                        data-wrong={wrong || undefined}
                        data-won={result ? true : undefined}
                        aria-pressed={live ? on : undefined}
                        aria-label={`${Home} ${h + 1}, ${i >= 0 ? cast[i] : `no ${what(rowOf(n, c))}`}${wrong ? ', wrong' : ''}`}
                        disabled={!live}
                        onClick={(e) => pressCell(c, e)}
                      >
                        {i >= 0 ? (
                          body(i)
                        ) : (
                          <span className="w-none">{cap(what(rowOf(n, c)))}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
          {live && (
            <section className="w-tray" aria-label="Waiting to move in" data-drop="tray">
              {cast.map((name, i) => {
                const here = at[i] < 0;
                const wanted = heldCell >= 0 && rowOf(n, heldCell) === rowOf(n, i);
                return (
                  <button
                    key={name}
                    type="button"
                    className="w-slot w-wait"
                    data-place={2 * n + i}
                    data-grab={here ? i : undefined}
                    data-gone={!here || undefined}
                    data-open={(here && wanted) || undefined}
                    data-dim={(here && heldCell >= 0 && !wanted) || undefined}
                    aria-hidden={!here || undefined}
                    aria-pressed={here ? heldItem === i : undefined}
                    aria-label={cap(name)}
                    disabled={!here}
                    onClick={(e) => pressWaiting(i, e)}
                  >
                    {here && body(i)}
                  </button>
                );
              })}
            </section>
          )}
        </div>
        <ol className="w-clues" aria-label="Clues">
          {s.clues.map((c, k) => {
            const v = verdicts[k];
            const off = live && crossed.includes(k);
            const about = moving >= 0 && c.of.includes(moving);
            const parts = phrase(s, k);
            const text = sentence(s, k);
            return (
              <li key={k}>
                <button
                  type="button"
                  className="w-clue"
                  data-is={v}
                  data-off={off || undefined}
                  data-about={about || undefined}
                  data-special={SPECIAL[c.kind] ? true : undefined}
                  aria-pressed={live ? off : undefined}
                  aria-label={`${text}${v === 'met' ? ' Fits.' : v === 'broken' ? ' Broken.' : ''}`}
                  disabled={!live}
                  onClick={() => setCrossed(off ? crossed.filter((x) => x !== k) : [...crossed, k])}
                >
                  <span className="w-sketch" data-count={c.of.length} aria-hidden="true">
                    {sketch(c, n).map((p, j) =>
                      typeof p === 'number' ? (
                        <span key={j} className="w-mini">
                          {art(p)}
                        </span>
                      ) : p === 'or' ? (
                        <i key={j}>or</i>
                      ) : (
                        <Mark key={j} name={p} />
                      ),
                    )}
                  </span>
                  <span className="w-text">
                    {parts.map((p, j) => {
                      if (typeof p === 'number') {
                        return <b key={j}>{j ? called(s, p) : cap(called(s, p))}</b>;
                      }
                      return <span key={j}>{p}</span>;
                    })}
                  </span>
                  <span className="w-state">{v !== 'open' && <Mark name={v} />}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>
      <SheetControls sheet={sheet} status={status} />
    </Board>
  );
}
