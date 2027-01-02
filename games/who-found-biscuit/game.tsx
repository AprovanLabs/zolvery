import { type CSSProperties, useRef, useState } from 'react';
import {
  Board,
  defineGame,
  puzzleBank,
  type Sheet,
  SheetControls,
  type SheetFill,
  SheetHeader,
  sheetPuzzle,
  ToolButton,
  useBoardMotion,
  useDragDrop,
  useKeys,
  useSheet,
  type ViewProps,
} from 'zolvery';
import { Bench, Dog, Face, PlaceIcon, Scenery } from './art';
import { type Case, easiest, finder, judge, nearest, people, RULES, read, solve } from './case';
import { caseFor } from './daily';
import { ground, walk } from './parks';
import bank from './puzzles.txt';
import { nameOf, paths, phrase, placeName, spoken } from './words';
import './style.css';

// `pnpm puzzles who-found-biscuit` generates these.
const puzzles = puzzleBank(bank);

export const game = defineGame(
  sheetPuzzle<Case>({
    name: 'Who Found Biscuit',
    description: 'Place the witnesses around the park to learn who was nearest the lost dog.',
    make: (level, random, day) => caseFor(puzzles, level, random, day),
    read,
    distinct: 400,
    solve,
    most: 9,
    next: easiest,
  }),
);

const folk = (n: number) => (n === 0 ? 'nobody' : n === 1 ? '1 person' : `${n} people`);

export default function View({ move, result }: ViewProps<typeof game>) {
  const sheet = useSheet<Case & Sheet>(move, { unit: { one: 'witness', many: 'witnesses' } });
  const { state: s, live } = sheet;
  const g = ground(s.park);
  const at = s.cells.map((v) => v - 1);
  const root = useRef<HTMLDivElement>(null);
  useBoardMotion(root);

  const [held, setHeld] = useState(-1);
  const [spot, setSpot] = useState(-1);
  const [noting, setNoting] = useState(false);
  const [notes, setNotes] = useState<string[]>([]);
  const [crossed, setCrossed] = useState<number[]>([]);

  const who = live ? held : -1;
  const where = live ? spot : -1;
  const now = () => s.cells.map((_, i) => sheet.at(i) - 1);
  const drop = () => {
    setHeld(-1);
    setSpot(-1);
  };

  const put = (i: number, x: number) => {
    const cur = now();
    sheet.say(null);
    if (noting) {
      const key = `${i}:${x}`;
      setNotes((n) => (n.includes(key) ? n.filter((k) => k !== key) : [...n, key]));
      return;
    }
    drop();
    if (cur[i] === x) return;
    if (!s.counts[x]) {
      sheet.say(x === s.dog ? 'Biscuit was hiding there alone.' : 'Nobody was there.');
      return;
    }
    const there = cur.flatMap((v, j) => (v === x ? [j] : []));
    const fills: SheetFill[] = [[i, x + 1]];
    if (there.length >= s.counts[x]) {
      if (s.counts[x] > 1) {
        sheet.say(`${placeName(s, x)} is full. Move someone out first.`);
        return;
      }
      fills.push([there[0], cur[i] + 1]);
    }
    sheet.fill(fills);
  };
  const take = (i: number) => {
    drop();
    if (now()[i] >= 0) sheet.fill([[i, 0]]);
  };

  const drag = useDragDrop(
    root,
    live
      ? (piece, target) => {
          if (target === 'tray') take(Number(piece));
          else put(Number(piece), Number(target));
        }
      : undefined,
    {
      accepts: (piece, target) =>
        target === 'tray' ? now()[Number(piece)] >= 0 : s.counts[Number(target)] > 0,
    },
  );
  const moving = drag.held !== null ? Number(drag.held) : who;

  const pressWho = (i: number) => {
    sheet.say(null);
    if (where >= 0) return put(i, where);
    if (who >= 0 && who !== i && at[i] >= 0 && (noting || s.counts[at[i]] === 1))
      return put(who, at[i]);
    if (who === i) return at[i] >= 0 && !noting ? take(i) : drop();
    setHeld(i);
  };
  const pressSpot = (x: number) => {
    sheet.say(null);
    if (who >= 0) return put(who, x);
    if (!s.counts[x]) {
      drop();
      sheet.say(x === s.dog ? 'Biscuit was hiding here alone.' : 'Nobody was here.');
      return;
    }
    setSpot(where === x ? -1 : x);
  };

  useKeys(
    live
      ? (key) => {
          if (key === 'Escape' && (who >= 0 || where >= 0)) {
            drop();
            return true;
          }
          if ((key === 'Backspace' || key === 'Delete') && who >= 0 && at[who] >= 0) {
            take(who);
            return true;
          }
          if (/^[a-z]$/i.test(key)) {
            const i = s.cast.findIndex(
              (_, j) => nameOf(s, j)[0].toLowerCase() === key.toLowerCase(),
            );
            if (i < 0) return false;
            pressWho(i);
            return true;
          }
        }
      : undefined,
  );

  const verdicts = s.said.map((t) => judge(s, t, at));
  const broken = verdicts.filter((v) => v === 'broken').length;
  const hero = result ? finder(s, at) : -1;
  const route = hero >= 0 ? walk(g, at[hero], s.dog) : [];
  const onRoute = (a: number, b: number) =>
    route.some(
      (x, k) => k > 0 && ((x === a && route[k - 1] === b) || (x === b && route[k - 1] === a)),
    );

  // Places a held witness's statements mention.
  const named = new Set<number>();
  if (moving >= 0)
    for (const t of s.said)
      if (people(t).includes(moving))
        t.of.forEach((v, k) => {
          if (RULES[t.says].args[k] === 'p') named.add(v);
        });

  let status = 'Tap or drag each witness to where they were.';
  if (sheet.started) status = 'Tap a placed witness twice to take them out.';
  if (broken)
    status = broken === 1 ? 'One statement doesn’t fit.' : `${broken} statements don’t fit.`;
  if (noting) status = 'Notes: pick a witness, then mark possible spots.';
  if (who >= 0)
    status = noting
      ? `Mark spots ${nameOf(s, who)} might have been.`
      : at[who] >= 0
        ? `Move ${nameOf(s, who)}, or tap again to take them out.`
        : `Where was ${nameOf(s, who)}?`;
  else if (where >= 0) status = `${placeName(s, where)}: who was there?`;

  const cx = (x: number) => ((g.places[x].col + 0.5) / g.cols) * 300;
  const cy = (x: number) => ((g.places[x].row + 0.5) / g.rows) * 100 * g.rows;

  const chip = (i: number, placed: boolean) => (
    <button
      key={i}
      type="button"
      className="b-who"
      data-who={i}
      data-grab={live ? i : undefined}
      data-wrong={sheet.isWrong(i) || undefined}
      data-hero={i === hero || undefined}
      aria-pressed={live ? who === i : undefined}
      aria-label={`${nameOf(s, i)}${placed ? `, ${placeName(s, at[i])}` : ''}${sheet.isWrong(i) ? ', wrong' : ''}${i === hero ? ', found Biscuit' : ''}`}
      disabled={!live}
      onClick={() => pressWho(i)}
    >
      <span className="b-body" data-piece={`w${i}`}>
        <Face i={i} name={nameOf(s, i)} />
        <span className="b-name">{nameOf(s, i)}</span>
      </span>
    </button>
  );

  return (
    <Board accent="stone" width={820} className="biscuit">
      <SheetHeader sheet={sheet} label="Placed" />
      <div className="b-main">
        <div className="b-left">
          <div className="b-title">
            <h2>{g.name}</h2>
            <span className="b-north" role="img" aria-label="North is up">
              N ↑
            </span>
          </div>
          {hero >= 0 && (
            <p className="b-found z-rise" role="status">
              <Dog />
              <span>
                <b>{nameOf(s, hero)} found Biscuit!</b> Just {paths(g.far[nearest(s)][s.dog])} away.
              </span>
            </p>
          )}
          <div ref={root} className="b-play">
            {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout */}
            <div
              className="b-map"
              role="group"
              aria-label={`Map of ${g.name}`}
              style={{ '--rows': g.rows } as CSSProperties}
            >
              <svg
                className="b-paths"
                viewBox={`0 0 300 ${100 * g.rows}`}
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                {g.paths.map(([a, b]) => (
                  <g key={`${a}-${b}`} data-route={onRoute(a, b) || undefined}>
                    <line
                      x1={cx(a)}
                      y1={cy(a)}
                      x2={cx(b)}
                      y2={cy(b)}
                      vectorEffect="non-scaling-stroke"
                    />
                    <line
                      x1={cx(a)}
                      y1={cy(a)}
                      x2={cx(b)}
                      y2={cy(b)}
                      vectorEffect="non-scaling-stroke"
                    />
                  </g>
                ))}
              </svg>
              {g.scenery.map((v) => (
                <div
                  key={`${v.row}-${v.col}`}
                  className="b-scene"
                  style={{ gridRow: v.row + 1, gridColumn: v.col + 1 }}
                >
                  <Scenery what={v.what} />
                </div>
              ))}
              {g.places.map((p, x) => {
                const here = at.flatMap((v, i) => (v === x ? [i] : []));
                const count = s.counts[x];
                const marks = s.cast.flatMap((_, i) =>
                  live && at[i] < 0 && notes.includes(`${i}:${x}`) ? [i] : [],
                );
                const label = [
                  placeName(s, x),
                  x === s.dog ? 'Biscuit hid here' : folk(count),
                  p.bench ? 'bench' : '',
                  g.exits[x] === 1 ? '1 path' : `${g.exits[x]} paths`,
                  `row ${p.row + 1}, column ${p.col + 1}`,
                  marks.length ? `notes ${marks.map((i) => nameOf(s, i)).join(' ')}` : '',
                ]
                  .filter(Boolean)
                  .join(', ');
                return (
                  <div
                    key={x}
                    className="b-place"
                    data-drop={x}
                    data-place={x}
                    data-empty={!count || undefined}
                    data-dog={x === s.dog || undefined}
                    data-aim={(moving >= 0 && count > 0 && at[moving] !== x) || undefined}
                    data-held={where === x || undefined}
                    data-named={named.has(x) || undefined}
                    data-hero={(hero >= 0 && at[hero] === x) || undefined}
                    style={{ gridRow: p.row + 1, gridColumn: p.col + 1 }}
                  >
                    <button
                      type="button"
                      className="b-hit"
                      data-spot={x}
                      aria-label={label}
                      aria-pressed={live && count ? where === x : undefined}
                      disabled={!live}
                      onClick={() => pressSpot(x)}
                    />
                    <div className="b-head" data-long={placeName(s, x).length > 7 || undefined}>
                      <PlaceIcon kind={p.kind} />
                      <span>{placeName(s, x)}</span>
                    </div>
                    <span
                      className="b-count"
                      data-full={(count > 0 && here.length === count) || undefined}
                    >
                      {count}
                    </span>
                    {p.bench && <Bench />}
                    <div className="b-crowd" data-n={count}>
                      {x === s.dog && (
                        <span className="b-body">
                          <Dog />
                          <span className="b-name">Biscuit</span>
                        </span>
                      )}
                      {here.map((i) => chip(i, true))}
                      {Array.from({ length: Math.max(0, count - here.length) }, (_, k) => (
                        <span key={`e${k}`} className="b-gap" />
                      ))}
                    </div>
                    {marks.length > 0 && (
                      <span className="b-notes" aria-hidden="true">
                        {marks.map((i) => nameOf(s, i)[0]).join(' ')}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
            {live && (
              <section
                className="b-tray"
                aria-label="Witnesses"
                data-drop="tray"
                style={{ '--n': s.cast.length } as CSSProperties}
              >
                {s.cast.map((_, i) => (
                  <div key={i} data-place={20 + i} className="b-wait">
                    {at[i] < 0 ? chip(i, false) : <span className="b-gone" />}
                  </div>
                ))}
              </section>
            )}
          </div>
        </div>
        <ol className="b-said" aria-label="Statements">
          {s.said.map((t, k) => {
            const v = verdicts[k];
            const off = live && crossed.includes(k);
            return (
              <li key={k}>
                <button
                  type="button"
                  className="b-say"
                  data-is={v}
                  data-off={off || undefined}
                  data-about={(moving >= 0 && people(t).includes(moving)) || undefined}
                  aria-pressed={live ? off : undefined}
                  aria-label={`${spoken(s, k)}${v === 'met' ? ' Fits.' : v === 'broken' ? ' Doesn’t fit.' : ''}`}
                  disabled={!live}
                  onClick={() => setCrossed(off ? crossed.filter((c) => c !== k) : [...crossed, k])}
                >
                  <Face i={t.by} name={nameOf(s, t.by)} />
                  <span className="b-text">
                    <b>{nameOf(s, t.by)}:</b> “
                    {phrase(s, k).map((p, j) =>
                      typeof p === 'number' ? (
                        <b key={j}>{nameOf(s, p)}</b>
                      ) : (
                        <span key={j}>{p}</span>
                      ),
                    )}
                    ”
                  </span>
                  <span className="b-verdict" aria-hidden="true">
                    {v === 'met' ? '✓' : v === 'broken' ? '✕' : ''}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>
      <SheetControls sheet={sheet} status={status}>
        <ToolButton
          tool="notes"
          aria-pressed={noting}
          onClick={() => {
            setNoting(!noting);
            drop();
          }}
        />
      </SheetControls>
    </Board>
  );
}
