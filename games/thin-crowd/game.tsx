import { type KeyboardEvent, useRef, useState } from 'react';
import {
  Board,
  Button,
  Controls,
  DIFFICULTY,
  defineGame,
  Meter,
  puzzleBank,
  refuse,
  type Strength,
  ToolButton,
  useDraft,
  useKeepFocus,
  useKeys,
  useSend,
  type ViewProps,
} from 'zolvery';
import { best, type Clue, left, PICKS, parse, shared } from './crowd';
import bank from './puzzles.txt';
import './style.css';

// `pnpm puzzles thin-crowd` generates these.
export const puzzles = puzzleBank(bank);

interface Seen {
  words: string[];
  /** The free clue, then every miss. */
  clues: Clue[];
  level: Strength | null;
  /** Shown once the game is over. */
  secret: string | null;
}
interface State extends Omit<Seen, 'secret'> {
  secret: string;
  found: boolean;
}

const picks = (s: { clues: Clue[] }) => s.clues.length - 1;
const over = (s: State) => s.found || picks(s) >= PICKS;
const letters = (n: number) => `${n} ${n === 1 ? 'letter' : 'letters'}`;
const up = (w: string) => w.toUpperCase();

export const game = defineGame({
  name: 'Thin Crowd',
  description: 'Find the secret word in a crowd. Each miss counts the letters they share.',
  settings: { level: DIFFICULTY },
  daily: {
    optional: true,
    attempts: 1,
    distinct: puzzles.count('medium'),
    content: ({ day, random }) => puzzles.pick('medium', random, day),
  },
  setup: ({ content, settings, random, daily }): State => {
    const given = content !== null && content !== undefined;
    const level = given || daily ? null : (settings.level as Strength);
    const p = parse(given ? content : puzzles.pick(level ?? 'medium', random));
    return {
      words: p.words,
      clues: [{ word: p.clue, shared: shared(p.clue, p.secret) }],
      level,
      secret: p.secret,
      found: false,
    };
  },
  moves: {
    pick(s, word: string) {
      if (typeof word !== 'string' || !s.words.includes(word)) refuse('Pick a word in the crowd');
      if (s.clues.some((c) => c.word === word)) refuse('You already picked that word');
      if (word === s.secret) s.found = true;
      else s.clues.push({ word, shared: shared(word, s.secret) });
    },
  },
  view: (s): Seen => ({
    words: s.words,
    clues: s.clues,
    level: s.level,
    secret: over(s) ? s.secret : null,
  }),
  // Results appear in public histories, so only the view reveals the secret.
  end: (s) => {
    if (s.found) {
      const n = picks(s) + 1;
      return { winners: [0], label: `Found in ${n} ${n === 1 ? 'pick' : 'picks'}` };
    }
    return over(s) ? { winners: [], label: 'Out of picks' } : null;
  },
  bot: (v, { random, strength }) => {
    if (strength === 'easy') return ['pick', random.pick(left(v.words, v.clues))];
    return ['pick', best(v.words, v.clues)];
  },
  boards: {
    today: {
      title: 'Fewest picks',
      period: 'day',
      order: 'asc',
      keep: 'first',
      when: (_, f) => f.daily && f.won,
      score: (s) => picks(s) + 1,
      tiebreak: 'time',
    },
  },
});

const NAMES: Record<Strength, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };

function Letters({ word, against }: { word: string; against?: string }) {
  return (
    <span className="t-letters">
      {[...word].map((l) => (
        <span key={l} data-lit={(against && against !== word && against.includes(l)) || undefined}>
          {up(l)}
        </span>
      ))}
    </span>
  );
}

export default function View({ state, move, myTurn, result }: ViewProps<typeof game>) {
  const { words, clues, secret } = state;
  const live = myTurn && !result;
  const send = useSend();
  const [chosen, choose] = useDraft<string | null>(null);
  const [off, setOff] = useState<string[]>([]);
  const [crossing, setCrossing] = useState(false);
  const [typed, setTyped] = useDraft('');
  const crowd = useRef<HTMLFieldSetElement>(null);
  useKeepFocus(live && clues.length);

  const last = clues[clues.length - 1];
  const clueOf = (w: string) => clues.find((c) => c.word === w);
  const ready = live && chosen && !clueOf(chosen) ? chosen : null;
  const against = live ? (chosen ?? last.word) : undefined;
  const spent = picks(state) + (result?.winners.length ? 1 : 0);

  const cross = (w: string) => {
    if (!live || clueOf(w)) return;
    setOff((o) => (o.includes(w) ? o.filter((x) => x !== w) : [...o, w]));
    if (chosen === w) choose(null);
  };
  const pick = () => {
    if (ready) send(() => move('pick', ready));
  };
  const tap = (w: string) => {
    if (!live) return;
    setTyped('');
    if (crossing && !clueOf(w)) return cross(w);
    choose(chosen === w ? null : w);
  };

  const buttons = () => [...(crowd.current?.querySelectorAll('button') ?? [])];
  const step = (from: number, k: string) => {
    const all = buttons();
    const cols = all.filter((b) => b.offsetTop === all[0].offsetTop).length || 3;
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols }[k];
    if (!by) return false;
    all[from < 0 ? 0 : Math.max(0, Math.min(all.length - 1, from + by))]?.focus();
    return true;
  };
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, w: string, i: number) => {
    if (e.key === 'Enter' && ready === w) {
      e.preventDefault();
      if (!e.repeat) pick();
    } else if (e.key === 'Backspace' || e.key === 'Delete') {
      e.preventDefault();
      cross(w);
    } else if (step(i, e.key)) e.preventDefault();
  };
  useKeys(
    live
      ? (k) => {
          if (k === 'Enter' && ready) pick();
          else if (k === 'Escape') {
            choose(null);
            setCrossing(false);
            setTyped('');
          } else if (k.startsWith('Arrow')) return step(-1, k);
          else if (/^[a-zA-Z]$/.test(k)) {
            // Typing the start of a word jumps to it.
            const find = (t: string) => words.findIndex((w) => w.startsWith(t) && !clueOf(w));
            let t = typed + k.toLowerCase();
            if (find(t) < 0) t = k.toLowerCase();
            const i = find(t);
            if (i < 0) return true;
            setTyped(t);
            setCrossing(false);
            choose(words[i]);
            buttons()[i]?.focus();
          } else return false;
          return true;
        }
      : undefined,
  );

  let status = '';
  if (secret) {
    status = result?.winners.length
      ? `${up(secret)} was hiding in the crowd.`
      : `The secret word was ${up(secret)}.`;
  } else if (live) {
    const c = chosen ? clueOf(chosen) : undefined;
    if (crossing) status = 'Tap words to cross them off.';
    else if (ready) status = `Marked letters are shared with ${up(ready)}.`;
    else if (c) status = `The secret shares ${letters(c.shared)} with ${up(c.word)}.`;
    else if (!picks(state)) {
      status = `The secret shares ${letters(last.shared)} with ${up(last.word)}. Tap a word to compare.`;
    } else {
      const more = PICKS - picks(state);
      status = `${up(last.word)} shares ${letters(last.shared)}. ${more === 1 ? 'One pick left.' : `${more} picks left.`}`;
    }
  }

  return (
    <Board accent="sea" width={600} className="crowd">
      <div className="t-head">
        <span>{state.level ? NAMES[state.level] : 'Today'}</span>
        <Meter label="Picks left" value={PICKS - spent} max={PICKS} />
      </div>

      <div className="t-play z-grow">
        <button
          type="button"
          className="t-clue"
          aria-pressed={live ? chosen === clues[0].word : undefined}
          aria-label={`Free clue ${up(clues[0].word)}, shares ${letters(clues[0].shared)}`}
          disabled={!live}
          onClick={() => tap(clues[0].word)}
        >
          <small>Free clue</small>
          <Letters word={clues[0].word} />
          <b className="t-count">{clues[0].shared}</b>
        </button>

        <fieldset className="t-crowd" aria-label="Crowd" ref={crowd}>
          {words.map((w, i) => {
            const c = clueOf(w);
            const out = !c && off.includes(w) && w !== secret;
            const found = w === secret;
            let label = up(w);
            if (c) label += `, shares ${letters(c.shared)}`;
            else if (found) label += ', the secret word';
            else if (out) label += ', crossed off';
            return (
              <button
                key={w}
                type="button"
                className={found ? 't-word z-bump' : 't-word'}
                data-miss={c ? true : undefined}
                data-off={out || undefined}
                data-found={found || undefined}
                data-over={!live || undefined}
                aria-pressed={live ? chosen === w : undefined}
                aria-label={label}
                disabled={!live}
                onClick={() => tap(w)}
                onKeyDown={(e) => onKey(e, w, i)}
              >
                <Letters word={w} against={out || c ? undefined : against} />
                {c && <b className="t-count z-appear">{c.shared}</b>}
              </button>
            );
          })}
        </fieldset>
      </div>

      <Controls status={status}>
        {live && (
          <>
            <ToolButton
              tool="notes"
              aria-pressed={crossing}
              onClick={() => {
                setCrossing(!crossing);
                choose(null);
              }}
            >
              Cross off
            </ToolButton>
            {off.length > 0 && <ToolButton tool="clear" onClick={() => setOff([])} />}
            <Button primary disabled={!ready} onClick={pick}>
              {ready ? `Pick ${up(ready)}` : 'Pick'}
            </Button>
          </>
        )}
      </Controls>
    </Board>
  );
}
