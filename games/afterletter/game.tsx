import { type KeyboardEvent, useRef, useState } from 'react';
import {
  Board,
  Button,
  Controls,
  defineGame,
  refuse,
  ToolButton,
  useDraft,
  useKeys,
  useSend,
  type ViewProps,
} from 'zolvery';
import {
  advance,
  after,
  type Deal,
  draw,
  forDay,
  isVowel,
  isWord,
  LONGEST,
  POINTS,
  points,
  problem,
  SHORTEST,
  spell,
  TURNS,
  type Turn,
  tilesFor,
  total,
} from './words';
import './style.css';

interface State extends Deal {
  rack: string;
  turns: Turn[];
}

const pts = (n: number) => `${n} point${n === 1 ? '' : 's'}`;

function take(s: State, word: string, tiles: number[]) {
  s.rack = advance(s.rack, tiles);
  s.turns = [...s.turns, { word, tiles }];
}

export const game = defineGame({
  name: 'Afterletter',
  description: 'Spell six words. Every letter you use turns into the next one.',
  daily: { optional: true, attempts: 1 },
  setup: ({ daily, day, random }): State => {
    const d = daily ? forDay(day) : draw(random);
    return { ...d, rack: d.start, turns: [] };
  },
  moves: {
    play(s, tiles: number[]) {
      if (s.turns.length >= TURNS) refuse('No turns left');
      const why = problem(s.rack, tiles);
      if (why) refuse(why);
      take(s, spell(s.rack, tiles), tiles.slice());
    },
    skip(s) {
      if (s.turns.length >= TURNS) refuse('No turns left');
      take(
        s,
        '',
        Array.from(s.rack, (_, i) => i),
      );
    },
  },
  end: (s) =>
    s.turns.length >= TURNS ? { winners: [0], label: `Scored ${pts(total(s.turns))}` } : null,
  bot: (s) => {
    const tiles = tilesFor(s.rack, s.sample[s.turns.length] ?? '');
    return tiles && !problem(s.rack, tiles) ? ['play', tiles] : ['skip'];
  },
  boards: {
    today: {
      title: "Today's score",
      period: 'day',
      keep: 'first',
      tiebreak: 'time',
      when: (_, f) => f.daily,
      score: (s) => total(s.turns),
    },
  },
});

const NONE: number[] = [];
const up = (s: string) => s.toUpperCase();

export default function View({ state, move, myTurn, result, daily }: ViewProps<typeof game>) {
  const send = useSend();
  const [picked, setPicked] = useDraft(NONE);
  const [asking, setAsking] = useDraft(false);
  const [error, setError] = useState('');
  // After typing, Enter plays the word even when a tile has focus.
  const typing = useRef(false);
  const { rack, turns, goal } = state;
  const live = myTurn && !result;
  const score = total(turns);
  const word = spell(rack, picked);
  const valid = picked.length >= SHORTEST && isWord(word);
  const last: Turn | undefined = turns[turns.length - 1];
  const final = turns.length === TURNS - 1;

  const edit = (next: number[]) => {
    setError('');
    setAsking(false);
    setPicked(next);
  };
  const add = (i: number) => {
    if (picked.length >= LONGEST) return setError('Use seven letters at most');
    edit([...picked, i]);
  };
  const drop = (i: number) => edit(picked.filter((t) => t !== i));
  const submit = () => {
    const why = problem(rack, picked);
    if (why) return setError(why);
    setError('');
    send(() => move('play', picked));
  };
  const skip = () => {
    setError('');
    if (!asking) return setAsking(true);
    send(() => move('skip'));
  };

  useKeys(
    live
      ? (k, e) => {
          if (k === 'Enter') {
            if (!e.repeat) submit();
            return true;
          }
          if (k === 'Backspace') {
            edit(picked.slice(0, -1));
            return true;
          }
          if (k === 'Escape') {
            edit(NONE);
            return true;
          }
          if (!/^[a-zA-Z]$/.test(k)) return;
          const l = k.toLowerCase();
          let i = rack.indexOf(l);
          while (i >= 0 && picked.includes(i)) i = rack.indexOf(l, i + 1);
          typing.current = true;
          if (i < 0) setError(`No ${up(l)} left to use`);
          else add(i);
          return true;
        }
      : undefined,
  );

  const onTileKey = (e: KeyboardEvent) => {
    if (e.key === 'Tab') typing.current = false;
    if (e.key !== 'Enter' || !typing.current) return;
    e.preventDefault();
    if (!e.repeat) submit();
  };

  let status: string;
  if (!live) {
    const gap = score - goal;
    status =
      turns.length < TURNS
        ? ''
        : gap > 0
          ? `${pts(gap)} past the goal. Well played!`
          : gap === 0
            ? 'Right on the goal. Well played!'
            : `${pts(-gap)} short of the goal.`;
  } else if (asking) {
    status = final
      ? 'Skip your last turn for no points?'
      : 'Skip for no points and move every letter on?';
  } else if (picked.length) {
    if (picked.length < SHORTEST) status = 'Words need three letters or more.';
    else if (!valid) status = 'Keep spelling.';
    else status = final ? 'Your last word.' : 'The dashed tiles show what comes next.';
  } else if (!last) {
    status = `${daily ? "Today's letters. " : ''}Spell a word. Used letters move on.`;
  } else {
    const did = last.word ? `${up(last.word)} scored ${points(last.word)}.` : 'Skipped.';
    const left = TURNS - turns.length;
    status = `${did} ${left === 1 ? 'One word left.' : `${left} words left.`}`;
  }

  const tiles = Array.from(rack, (l, i) => ({ l, i }));
  const row = (vowels: boolean) => (
    <div className="a-row">
      {tiles
        .filter((t) => isVowel(t.l) === vowels)
        .map(({ l, i }) => {
          const used = live && picked.includes(i);
          const turned = !!last && last.tiles.includes(i) && !used;
          const next = after(l);
          return (
            <button
              key={i}
              type="button"
              className="a-tile"
              data-vowel={vowels || undefined}
              data-turned={turned || undefined}
              aria-pressed={used}
              aria-label={
                used
                  ? `${up(l)}, in your word${final ? '' : `, becomes ${up(next)}`}`
                  : `${up(l)}${final || !live ? '' : `, then ${up(next)}`}`
              }
              disabled={!live}
              onClick={() => (used ? drop(i) : add(i))}
            >
              {used ? (
                <>
                  <b>{final ? '' : up(next)}</b>
                  <small>{final ? '' : 'next'}</small>
                </>
              ) : (
                <>
                  <b key={`${turns.length}${l}`}>{up(l)}</b>
                  <small>{final || !live ? '' : `→${up(next)}`}</small>
                </>
              )}
            </button>
          );
        })}
    </div>
  );

  return (
    <Board fill className="afterletter" width={460}>
      <div className="a-head">
        <div className="a-score" role="img" aria-label={`Score ${score}`}>
          <span>Score</span>
          <b>{score}</b>
        </div>
        <div
          className="a-score a-goal"
          role="img"
          aria-label={`Goal ${goal}`}
          data-met={score >= goal || undefined}
        >
          <span>{score >= goal ? '✓ Goal' : 'Goal'}</span>
          <b>{goal}</b>
        </div>
      </div>

      <ol className="a-turns" aria-label="Words">
        {Array.from({ length: TURNS }, (_, i) => {
          const t = turns[i];
          return (
            <li
              key={i}
              data-used={t ? true : undefined}
              data-now={(live && i === turns.length) || undefined}
              aria-label={
                !t
                  ? `Turn ${i + 1}: open`
                  : t.word
                    ? `Turn ${i + 1}: ${up(t.word)}, ${pts(points(t.word))}`
                    : `Turn ${i + 1}: skipped`
              }
            >
              {t ? (
                <>
                  <span>{t.word ? up(t.word) : 'Skip'}</span>
                  <b>{points(t.word)}</b>
                </>
              ) : (
                i + 1
              )}
            </li>
          );
        })}
      </ol>

      {live && (
        <fieldset
          className="a-word"
          aria-label={word ? `Word ${up(word)}` : 'Word'}
          data-valid={valid || undefined}
        >
          {picked.length ? (
            picked.map((i) => (
              <button
                key={i}
                type="button"
                aria-label={`Remove ${up(rack[i])}`}
                onClick={() => drop(i)}
              >
                {up(rack[i])}
              </button>
            ))
          ) : (
            <span>Tap or type letters</span>
          )}
        </fieldset>
      )}

      <fieldset className="a-rack" aria-label="Letters" onKeyDown={onTileKey}>
        {row(true)}
        {row(false)}
      </fieldset>

      <Controls status={status} tone={asking ? 'hold' : undefined} error={error || null}>
        {live && (
          <>
            <ToolButton tool="skip" onClick={skip} aria-pressed={asking}>
              {asking ? 'Yes, skip' : 'Skip'}
            </ToolButton>
            <ToolButton
              tool={asking ? undefined : 'clear'}
              disabled={!picked.length && !asking}
              onClick={() => edit(NONE)}
            >
              {asking ? 'Cancel' : 'Clear'}
            </ToolButton>
            <Button primary className="a-play" disabled={picked.length < SHORTEST} onClick={submit}>
              {valid ? `Play +${points(word)}` : 'Play'}
            </Button>
          </>
        )}
      </Controls>

      {live && (
        <dl className="a-scale" aria-label="Points by length">
          {[3, 4, 5, 6, 7].map((n) => (
            <div key={n} data-on={(valid && word.length === n) || undefined}>
              <dt>{n} letters</dt>
              <dd>{POINTS[n]}</dd>
            </div>
          ))}
        </dl>
      )}
    </Board>
  );
}
