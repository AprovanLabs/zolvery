import { useMemo, useRef, useState } from 'react';
import {
  Board,
  Button,
  type Cell,
  defineGame,
  Grid,
  playSound,
  puzzleBank,
  SheetControls,
  Stat,
  Stats,
  stepPuzzle,
  type Trail,
  useKeys,
  useSteps,
  type ViewProps,
} from 'zolvery';
import { Ground, SPOTS, Walker } from './art';
import bank from './puzzles.txt';
import {
  crossed,
  dictionary,
  endOf,
  find,
  isPond,
  isTop,
  LIMIT,
  LONGEST,
  NEAR,
  type Path,
  problem,
  SHORTEST,
  solver,
  spell,
  trace,
  type Valley,
  valley,
  walkerAt,
} from './valley';
import list from './words.txt';
import './style.css';

export const words = dictionary(list);
// `pnpm puzzles spellfoot` grows and playtests these valleys.
export const valleys = puzzleBank(bank);
export const { read, solve, hint } = solver(words, bank);

const up = (w: string) => w.toUpperCase();
const many = (n: number) => `${n} ${n === 1 ? 'word' : 'words'}`;

export const game = defineGame(
  stepPuzzle<Valley, Path>({
    name: 'Spellfoot',
    description: 'Cross a valley in as few words as you can by spelling through its letters.',
    make: (level, random, day) => valleys.pick(level, random, day),
    read,
    solve,
    distinct: valleys.count('medium'),
    problem: (s, step) => problem(words, s, step),
    done: crossed,
    help: hint,
    fewest: 'Fewest words',
    label: (s) => {
      const n = s.steps.length;
      const how = n < s.par ? ', under par' : n === s.par ? ', right on par' : '';
      return `Crossed in ${many(n)}${how}`;
    },
  }),
);

interface Draft {
  mark: string;
  path: Path;
  /** Other ways to spell a typed word. Empty when the path was traced by hand. */
  ways: Path[];
}

export default function View({ move, result }: ViewProps<typeof game>) {
  // Letters are heard before the shared undo keys, so U and Z can be typed.
  const keys = useRef<(k: string) => boolean>(() => false);
  useKeys((k) => keys.current(k));
  const play = useSteps<ViewProps<typeof game>['state']>(move);
  const { state: s, live } = play;
  const { letters, steps, par } = s;
  const at = walkerAt(s);
  const n = steps.length;
  const over = crossed(s);
  const walking = live && !over && n < LIMIT;

  const mark = `${letters} ${steps.join(' ')}`;
  const blank: Draft = { mark, path: [], ways: [] };
  const [saved, save] = useState<Draft>(blank);
  const stroke = useRef({ id: 0, on: false, led: false });
  // Several keys or squares can arrive before the next render.
  const latest = useRef(saved);
  const draft = saved.mark === mark ? saved : blank;
  if (latest.current.mark !== mark) latest.current = draft;

  const set = (path: Path, ways: Path[] = []) => {
    if (path.length > latest.current.path.length) {
      playSound('note', { pitch: path.length * 2 - 4, force: 0.35 });
    }
    latest.current = { mark, path, ways };
    save(latest.current);
    play.say(null);
  };
  const now = () => ({ ...s, steps: play.now() });
  const here = () => walkerAt(now());
  const beside = (a: number, b: number) => valley.distance(a, b) === 1;
  const free = (i: number, p: Path) => !isPond(letters, i) && !p.includes(i);

  const submit = (drop = false) => {
    const p = latest.current.path;
    if (!p.length) return;
    const why = problem(words, now(), p);
    if (why) {
      if (drop) set([]);
      playSound('bad', { force: 0.5 });
      play.say(`${why}.`);
      return;
    }
    set([]);
    play.add(p);
  };
  const erase = () => {
    const d = latest.current;
    if (!d.path.length) return play.undo();
    const p = d.path.slice(0, -1);
    set(p, d.ways.length && p.length ? trace(now(), spell(letters, p)) : []);
  };

  const tap = (i: number) => {
    const { path: p, ways } = latest.current;
    // Another landing for the same typed word.
    const other =
      p.length >= SHORTEST &&
      i !== endOf(p) &&
      words.has(spell(letters, p)) &&
      ways.find((w) => endOf(w) === i);
    if (other) return set(other, ways);
    const k = p.indexOf(i);
    if (k >= 0) return set(p.slice(0, k === p.length - 1 ? k : k + 1));
    if (isPond(letters, i)) return play.say('Ponds are in the way. Go around.');
    if (p.length && beside(endOf(p), i)) {
      if (p.length >= LONGEST) return play.say('Use six letters at most.');
      return set([...p, i]);
    }
    if (beside(here(), i)) return set([i]);
    if (i === here()) return set([]);
    play.say(
      p.length ? 'Each letter must touch the last.' : 'Start on a letter beside your walker.',
    );
  };

  const paint = (to: number, from: number, id: number) => {
    const p = latest.current.path;
    if (stroke.current.id !== id) {
      const w = here();
      stroke.current = { id, on: true, led: from === w };
      if (p.length && endOf(p) === from) set(p);
      else if (from === w) set([]);
      else if (beside(w, from) && free(from, [])) set([from]);
      else {
        stroke.current.on = false;
        play.say(
          isPond(letters, from)
            ? 'Ponds are in the way. Go around.'
            : 'Start on a letter beside your walker.',
        );
      }
      return;
    }
    if (!stroke.current.on) return;
    const head = p.length ? endOf(p) : here();
    if (to === head) return;
    // Dragging back takes a letter off. The walker's own letter counts unless the drag began there.
    const back = p.length > 1 ? p[p.length - 2] : stroke.current.led ? here() : -1;
    if (p.length && to === back) return set(p.slice(0, -1));
    if (!free(to, p) || p.length >= LONGEST) return;
    const far = valley.distance(head, to);
    if (far === 1) return set([...p, to]);
    // A quick drag can skip a letter on a straight run.
    const run = far === 2 ? valley.line(head, to) : null;
    if (run && free(run[1], p) && p.length + 2 <= LONGEST) set([...p, run[1], to]);
  };
  const release = (from: number, to: number, ended: boolean) => {
    if (!ended || !stroke.current.on) return;
    const p = latest.current.path;
    // A cancelled drag ends where it began, so a path that does waits for Walk.
    if (to !== from && p.length >= SHORTEST) submit(true);
  };

  keys.current = (k) => {
    if (!live) return false;
    const d = latest.current;
    if (/^[a-zA-Z]$/.test(k)) {
      if (!walking) return false;
      const word = spell(letters, d.path) + k.toLowerCase();
      if (word.length > LONGEST) {
        play.say('Use six letters at most.');
        return true;
      }
      if (d.path.length && !d.ways.length) {
        const j = NEAR[endOf(d.path)].find(
          (c) => letters[c] === word[word.length - 1] && free(c, d.path),
        );
        if (j !== undefined) {
          set([...d.path, j]);
          return true;
        }
      }
      const ways = trace(now(), word);
      if (ways.length) set(ways[0], ways);
      else play.say(`No letters from here spell ${up(word)}.`);
    } else if (k === 'Enter') {
      if (!d.path.length) return false;
      submit();
    } else if (k === 'Backspace') erase();
    else if (k === 'Escape') set([]);
    else if (
      k === ' ' &&
      d.ways.length > 1 &&
      d.path.length >= SHORTEST &&
      words.has(spell(letters, d.path))
    ) {
      const i = d.ways.findIndex((w) => endOf(w) === endOf(d.path));
      set(d.ways[(i + 1) % d.ways.length], d.ways);
    } else return false;
    return true;
  };

  const path = walking ? draft.path : [];
  const word = spell(letters, path);
  const ready = path.length >= SHORTEST && words.has(word);
  const others = ready ? draft.ways.map(endOf).filter((i) => i !== endOf(path)) : [];

  const stranded = useMemo(() => {
    let out = true;
    find(
      words.common,
      letters,
      NEAR[at],
      () => {
        out = false;
        return true;
      },
      { left: 4000 },
    );
    return out;
  }, [letters, at]);

  const trails: Trail[] = [];
  steps.forEach((p, k) => {
    const from = k ? endOf(steps[k - 1]) : s.start;
    const last = k === n - 1 && !path.length;
    trails.push({
      cells: [from, ...p],
      width: last || over ? 0.2 : 0.14,
      color: last || over ? 'var(--z-deep)' : 'var(--z-accent)',
    });
  });
  if (path.length) trails.push({ cells: [at, ...path], width: 0.28, color: 'var(--z-ink)' });
  const walked = new Set(steps.flat());
  const stops = new Set([s.start, ...steps.map(endOf)]);
  const ground = useMemo(() => <Ground letters={letters} />, [letters]);

  const cell = (i: number): Cell => {
    const where = `row ${valley.row(i) + 1}, column ${valley.col(i) + 1}`;
    if (isPond(letters, i)) {
      return { label: `Pond, ${where}`, piece: false, className: 'sf-cell sf-pond', content: null };
    }
    const l = up(letters[i]);
    const k = path.indexOf(i);
    const mine = i === at;
    const open = walking && !path.length && beside(at, i);
    const lands = ready && k === path.length - 1;
    const other = others.includes(i);
    const state = lands ? 'land' : other ? 'other' : k >= 0 ? 'on' : open ? 'open' : undefined;
    const notes = [
      l,
      where,
      mine && 'your walker',
      isTop(i) && 'finish',
      open && 'start here',
      k >= 0 && `letter ${k + 1}`,
      other && 'another landing',
    ];
    return {
      label: notes.filter(Boolean).join(', '),
      piece: mine ? 'walker' : false,
      won: mine && !!result,
      className: mine ? 'sf-cell sf-here' : 'sf-cell',
      content: (
        <>
          <span
            className="sf-stone"
            data-is={mine ? undefined : state}
            data-walked={(walked.has(i) && k < 0) || undefined}
            data-stop={(stops.has(i) && !mine) || undefined}
          >
            <b>{l}</b>
          </span>
          {mine && <Walker on={state} />}
          {mine && (
            <b className="sf-under" data-is={state}>
              {l}
            </b>
          )}
        </>
      ),
    };
  };

  let status = 'Drag through letters beside your walker to spell a word.';
  if (over) status = `${n - par} over par. Finish, or undo and look for a shorter way.`;
  else if (n >= LIMIT) status = 'That walk is too long. Undo a few words.';
  else if (ready && others.length) status = 'Space or a tap on a dashed letter moves the landing.';
  else if (ready)
    status = isTop(endOf(path))
      ? `${up(word)} reaches the finish.`
      : `Your walker lands on the ringed ${up(letters[endOf(path)])}.`;
  else if (path.length) {
    const more = SHORTEST - path.length;
    status = more > 0 ? `Add ${more} more ${more === 1 ? 'letter' : 'letters'}.` : 'Keep spelling.';
  } else if (stranded) status = 'No everyday words lead out of here. Try Undo.';
  else if (n >= par) status = `Par is ${par}. Keep going, or undo and try another way.`;
  else if (n) status = 'Spell on from your new spot. Land in the top row.';

  const bar = {
    ...play,
    undo: erase,
    clear: () => {
      set([]);
      play.clear();
    },
    hint: () => {
      set([]);
      play.hint();
    },
    canUndo: play.canUndo || path.length > 0,
    started: play.started || path.length > 0,
  };

  const last = n ? up(spell(letters, steps[n - 1])) : '';
  const said = steps.map((p) => up(spell(letters, p)));
  const route = said.join(' · ');
  const brief = n > 5 ? `… · ${said.slice(-4).join(' · ')}` : route;

  return (
    <Board accent="sky" width={460} className="spellfoot">
      <div className="sf-bar">
        <Stats className="sf-stats">
          <Stat label="Words" value={n} />
          <Stat label="Par" value={par} />
        </Stats>
        {over || !live ? (
          <div className="sf-word sf-route" role="img" aria-label={`Route ${route}`}>
            <span>{brief}</span>
          </div>
        ) : (
          <div
            className="sf-word"
            role="img"
            aria-label={word ? `Word ${up(word)}` : 'No word yet'}
            data-ready={ready || undefined}
          >
            {word ? <span>{up(word)}</span> : <em>{last ? `✓ ${last}` : 'Spell a word'}</em>}
          </div>
        )}
        {live &&
          (over ? (
            <Button primary onClick={play.finish}>
              Finish
            </Button>
          ) : (
            <Button primary disabled={!walking || path.length < SHORTEST} onClick={() => submit()}>
              Walk
            </Button>
          ))}
      </div>
      <Grid
        label="Valley"
        className="sf-valley"
        places={SPOTS}
        ground={ground}
        maxCell={56}
        cell={cell}
        trail={trails}
        motion="glide"
        paths={n ? [[n > 1 ? endOf(steps[n - 2]) : s.start, ...steps[n - 1]]] : undefined}
        {...(walking
          ? {
              onCell: tap,
              onPaint: paint,
              onDrag: release,
              // Enter plays a typed word even while a letter has focus.
              onKey: (k: string) =>
                (k === 'Enter' || k === ' ') && latest.current.ways.length > 0
                  ? keys.current(k) || k === ' '
                  : false,
            }
          : {})}
      />
      <SheetControls sheet={bar} status={status} />
    </Board>
  );
}
