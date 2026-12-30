import { useRef, useState } from 'react';
import {
  Badge,
  Board,
  Button,
  type Cell,
  defineGame,
  Figure,
  Grid,
  SheetControls,
  SheetHeader,
  stepPuzzle,
  type Trail,
  useKeys,
  useSteps,
  type ViewProps,
} from 'zolvery';
import {
  boardOf,
  caught,
  collected,
  done,
  gemAt,
  gemCells,
  help,
  LONGEST,
  type Path,
  type Puzzle,
  problem,
  SHORTEST,
  spell,
  trace,
} from './gems';
import { load, puzzles, solve, words } from './words';
import './style.css';

export const game = defineGame(
  stepPuzzle<Puzzle, Path>({
    name: 'Gemcount',
    description: 'Trace words through touching letters to collect gems of the same length.',
    make: (level, random, day) => puzzles.pick(level, random, day),
    read: load,
    solve,
    problem: (s, step) => problem(words, s, step),
    done,
    help,
  }),
);

const up = (w: string) => w.toUpperCase();
const many = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;
const HUES: Record<number, string> = {
  4: 'var(--z-seat-0)',
  5: 'var(--z-seat-1)',
  6: 'var(--z-seat-3)',
  7: 'var(--z-seat-4)',
};

interface Draft {
  mark: string;
  path: Path;
  /** True while the path comes from typing, so it may move to a better route. */
  typed: boolean;
}

export default function View({ move, result }: ViewProps<typeof game>) {
  // Letters are heard before the shared undo keys, so U and Z can be typed.
  const keys = useRef<(k: string) => boolean>(() => false);
  useKeys((k) => keys.current(k));
  const play = useSteps<ViewProps<typeof game>['state']>(move);
  const { state: s, live } = play;
  const b = boardOf(s.letters.length)!;
  const mark = s.steps.join(' ');
  const blank: Draft = { mark, path: [], typed: false };
  const [saved, save] = useState<Draft>(blank);
  const [peek, setPeek] = useState(-1);
  const stroke = useRef({ id: 0, at: -1 });
  // Several keys or cells can arrive before the next render.
  const latest = useRef(saved);
  const draft = saved.mark === mark ? saved : blank;
  if (latest.current.mark !== mark) latest.current = draft;
  const set = (path: Path, typed = false) => {
    latest.current = { mark, path, typed };
    save(latest.current);
    setPeek(-1);
    play.say(null);
  };
  const now = () => ({ ...s, steps: play.now() });

  const submit = (drop = false) => {
    const p = latest.current.path;
    if (!p.length) return;
    const why = problem(words, now(), p);
    if (why) {
      if (drop) set([]);
      play.say(`${why}.`);
      return;
    }
    set([]);
    play.add(p);
  };
  const erase = () => {
    const d = latest.current;
    if (d.path.length) set(d.path.slice(0, -1), d.typed);
    else play.undo();
  };

  const extend = (i: number) => {
    const p = latest.current.path;
    if (p.length >= LONGEST) play.say('Use seven letters at most.');
    else set([...p, i]);
  };
  const tap = (i: number) => {
    const p = latest.current.path;
    const k = p.indexOf(i);
    if (k >= 0) set(p.slice(0, k === p.length - 1 ? k : k + 1));
    else if (p.length && b.h.distance(p[p.length - 1], i) === 1) extend(i);
    else set([i]);
  };

  const paint = (to: number, from: number, id: number) => {
    const p = latest.current.path;
    if (stroke.current.id !== id) {
      stroke.current = { id, at: from };
      set(p[p.length - 1] === from ? p : [from]);
      return;
    }
    stroke.current.at = to;
    const head = p[p.length - 1];
    if (to === head) return;
    if (to === p[p.length - 2]) return set(p.slice(0, -1));
    if (p.includes(to) || p.length >= LONGEST) return;
    const far = b.h.distance(head, to);
    if (far === 1) return set([...p, to]);
    // A quick drag can skip a letter on a straight run.
    const run = far === 2 ? b.h.line(head, to) : null;
    if (run && !p.includes(run[1]) && p.length + 2 <= LONGEST) set([...p, run[1], to]);
  };
  const release = (from: number, to: number, ended: boolean) => {
    if (!ended) return;
    const p = latest.current.path;
    if (to === from && stroke.current.at !== from) return set([]);
    if (p.length >= SHORTEST) submit(true);
  };

  keys.current = (k) => {
    if (!live) return false;
    const d = latest.current;
    if (/^[a-zA-Z]$/.test(k)) {
      const word = spell(s.letters, d.path) + k.toLowerCase();
      if (word.length > LONGEST) {
        play.say('Use seven letters at most.');
        return true;
      }
      const head = d.path[d.path.length - 1];
      let next: Path | null = null;
      if (!d.typed && d.path.length) {
        const j = b.near[head].find(
          (c) => s.letters[c] === word[word.length - 1] && !d.path.includes(c),
        );
        if (j !== undefined) next = [...d.path, j];
        if (next) set(next);
      }
      if (!next) {
        next = trace(now(), word, d.path);
        if (next) set(next, true);
        else play.say(`No touching letters spell ${up(word)}.`);
      }
    } else if (k === 'Enter') submit();
    else if (k === 'Backspace') erase();
    else if (k === 'Escape') set([]);
    else return false;
    return true;
  };

  const path = draft.path;
  const word = spell(s.letters, path);
  const got = collected(s);
  const gems = gemCells(s.gems);
  const have = gems.filter((i) => got[i]).length;
  const over = !!result || done(s);
  const count = s.steps.length;
  const gain = caught(s.gems, path).filter((i) => !got[i]);
  const ready = gain.length > 0 && words.has(word);

  // How many new gems each played word collected.
  const gains = s.steps.map((p, k) => {
    const before = collected({ ...s, steps: s.steps.slice(0, k) });
    return caught(s.gems, p).filter((i) => !before[i]).length;
  });

  const shown = peek >= 0 && peek < count ? peek : count - 1;
  const trails: Trail[] = [];
  if (over) {
    for (const p of s.steps) {
      trails.push({
        cells: p,
        width: 0.26,
        color: HUES[p.length],
      });
    }
  } else if (path.length) {
    trails.push({ cells: path, width: 0.3, color: 'var(--z-ink)' });
  } else if (shown >= 0) {
    trails.push({ cells: s.steps[shown], width: 0.3, color: HUES[s.steps[shown].length] });
  }
  const past = !over && !path.length && shown >= 0 ? s.steps[shown] : [];

  const cell = (i: number): Cell => {
    const g = gemAt(s.gems, i);
    const k = path.indexOf(i);
    const l = up(s.letters[i]);
    const hit = gain.includes(i);
    const is = !g ? undefined : got[i] ? 'got' : hit ? (ready ? 'ready' : 'match') : undefined;
    const where = `row ${b.h.row(i) + 1}`;
    return {
      label: `${l}, ${where}${g ? `, gem ${g}${got[i] ? ' collected' : ''}` : ''}${k >= 0 ? `, letter ${k + 1}` : ''}`,
      piece: false,
      className: 'g-cell',
      content: (
        <span
          className="g-stone"
          data-gem={g || undefined}
          data-is={is}
          data-on={k >= 0 || undefined}
          data-over={over || undefined}
          data-past={past.includes(i) || undefined}
        >
          <b>{l}</b>
          {g > 0 && (
            <i key={got[i] ? 'got' : 'open'}>
              {got[i] ? (
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="m6 12.5 4 4L18 8" />
                </svg>
              ) : (
                g
              )}
            </i>
          )}
        </span>
      ),
    };
  };

  let status = 'Drag through touching letters. A gem needs a word of exactly that many letters.';
  let news: string | null = null;
  if (path.length) {
    const ahead = path.find((i) => !got[i] && gemAt(s.gems, i) > path.length);
    const behind = path.find((i) => !got[i] && gemAt(s.gems, i) && gemAt(s.gems, i) < path.length);
    if (ready) news = `${up(word)} collects ${many(gain.length, 'gem')}.`;
    else if (gain.length) status = `${many(path.length, 'letter')}. Keep spelling.`;
    else if (ahead !== undefined) {
      const more = gemAt(s.gems, ahead) - path.length;
      status = `${many(more, 'more letter')} for that ${s.gems[ahead]}.`;
    } else if (behind !== undefined) {
      status = `${many(path.length, 'letter')} is too many for that ${s.gems[behind]}.`;
    } else status = `${many(path.length, 'letter')}. Pass through a gem.`;
  } else if (count) {
    const last = up(spell(s.letters, s.steps[count - 1]));
    status = `${last} collected ${many(gains[count - 1], 'gem')}. ${many(count, 'word')} used, par ${s.par}.`;
  }

  const bar = {
    ...play,
    undo: erase,
    clear: () => {
      set([]);
      play.clear();
    },
    canUndo: play.canUndo || path.length > 0,
    started: play.started || path.length > 0,
    news,
    tone: news ? ('good' as const) : undefined,
  };

  return (
    <Board accent="sea" width={520} className="gemcount">
      <SheetHeader sheet={bar} label="Gems" value={have} max={gems.length} figure="gem" />
      {!over && (
        <div className="g-bar">
          <div
            className="g-word"
            role="img"
            aria-label={word ? `Word ${up(word)}` : 'No word yet'}
            data-ready={ready || undefined}
          >
            {word ? (
              <>
                <span>{up(word)}</span>
                <small>{word.length}</small>
              </>
            ) : (
              <em>Trace a word</em>
            )}
          </div>
          <Button primary disabled={!live || path.length < SHORTEST} onClick={() => submit()}>
            Collect
          </Button>
        </div>
      )}
      <Grid
        hex={b.h}
        look="pegs"
        label="Letters"
        maxCell={b.size > 22 ? 84 : 88}
        motion={false}
        cell={cell}
        trail={trails}
        {...(live && !over
          ? {
              onCell: tap,
              onPaint: paint,
              onDrag: release,
              // Enter plays a typed word even while a letter has focus.
              onKey: (k: string) =>
                k === 'Enter' && latest.current.typed && latest.current.path.length > 0
                  ? keys.current(k)
                  : false,
            }
          : {})}
      />
      <ol className="g-found" aria-label="Words played">
        {s.steps.map((p, k) => {
          const w = up(spell(s.letters, p));
          const body = (
            <>
              {w}
              <small>
                <Figure name="gem" color={HUES[p.length]} size={16} />
                {gains[k]}
              </small>
            </>
          );
          const label = `${w}, ${many(gains[k], 'gem')}`;
          return (
            <li key={p.join()}>
              {over ? (
                <span role="img" aria-label={label}>
                  {body}
                </span>
              ) : (
                <button
                  type="button"
                  aria-label={label}
                  aria-pressed={k === shown && !path.length}
                  onClick={() => {
                    set([]);
                    setPeek(k);
                  }}
                >
                  {body}
                </button>
              )}
            </li>
          );
        })}
        {!over && <li className="g-par">Par {s.par}</li>}
      </ol>
      {over && (
        <Badge tone={count <= s.par ? 'good' : 'soft'}>
          {many(count, 'word')}, par {s.par}
        </Badge>
      )}
      <SheetControls sheet={bar} status={status} />
    </Board>
  );
}
