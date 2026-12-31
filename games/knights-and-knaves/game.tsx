import { useState } from 'react';
import {
  Badge,
  Board,
  Button,
  Controls,
  defineGame,
  Figure,
  Meter,
  ToolButton,
  useEdits,
  type ViewProps,
} from 'zolvery';
import { bit, type Court, KNAVE, KNIGHT, type Mark, marked, NAMES, say, TRIES } from './claims';
import { court } from './court';
import './style.css';

export const game = defineGame(court());

const LEVEL = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
const HAIR = [
  'M11 22c0-9 6-14 13-14s13 5 13 14c-5-1-9-4-11-8-3 5-8 7-15 8z',
  'M11 24c-2-11 5-17 13-17s15 6 13 17c-2-6-4-9-6-10-5 3-13 3-17 1-2 2-3 5-3 9z',
  'M12 19c1-7 6-11 12-11s11 4 12 11c-8-3-16-3-24 0z',
  'M10 30V21c0-9 6-14 14-14s14 5 14 14v9h-4V20c-6 0-11-3-13-6-2 4-6 6-11 6v10z',
  'M11 21c-3-4 0-9 4-9 1-5 7-6 9-3 3-3 9-1 9 3 5 0 7 6 4 9-6-4-20-4-26 0z',
];

function Face({ name, kind }: { name: string; kind: number }) {
  const look = Math.max(0, NAMES.indexOf(name)) % HAIR.length;
  return (
    <svg
      className="k-face"
      viewBox="0 0 48 48"
      aria-hidden="true"
      stroke="var(--z-ink)"
      strokeWidth={2.6}
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <circle
        cx="24"
        cy="24"
        r="22"
        fill={
          kind === KNIGHT ? 'var(--z-accent)' : kind === KNAVE ? 'var(--z-used)' : 'var(--z-soft)'
        }
      />
      <path d="M12 26a12 13 0 0 0 24 0v-4a12 12 0 0 0-24 0z" fill="var(--z-paper)" />
      <path d={HAIR[look]} fill="var(--z-ink)" />
      {kind === KNAVE ? (
        <>
          <path d="M8 23h32v4c0 4-9 5-12 1h-8c-3 4-12 3-12-1z" fill="var(--z-ink)" />
          <path d="M16 26h3M29 26h3" stroke="var(--z-paper)" />
          <path d="M21 34c3 1 5 0 7-2" fill="none" />
        </>
      ) : (
        <>
          <path d="M19 26v1M29 26v1" />
          <path d={kind === KNIGHT ? 'M20 32c2 3 6 3 8 0' : 'M21 33h6'} fill="none" />
        </>
      )}
      {kind === KNIGHT && (
        <path d="M11 22c0-10 6-15 13-15s13 5 13 15zM24 7v15" fill="var(--z-accent)" />
      )}
    </svg>
  );
}

export default function View({ state, move, myTurn, result }: ViewProps<typeof game>) {
  const edits = useEdits<Court, Mark>(marked, (list) => move('mark', list), 40);
  const s = edits.state;
  const live = myTurn && !result;
  const [tried, setTried] = useState<{ cells: string; misses: number } | null>(null);
  const [sending, setSending] = useState(false);
  const ready = s.cells.every(Boolean);
  const missed = !!tried && state.misses === tried.misses && s.cells.join() === tried.cells;
  const left = TRIES - s.misses;

  const pick = (i: number, v: number) => edits.add([i, s.cells[i] === v ? 0 : v]);
  const submit = () => {
    if (sending) return;
    setSending(true);
    setTried({ cells: s.cells.join(), misses: state.misses + 1 });
    void edits.after(() => move('answer')).then(() => setSending(false));
  };

  let status = 'Knights always tell the truth. Knaves always lie.';
  if (missed) status = `That can't be right. ${left} ${left === 1 ? 'try' : 'tries'} left.`;
  else if (ready) status = 'Everyone is marked. Hand in your answer when you are sure.';
  else if (s.cells.some(Boolean)) status = 'Mark each person as a knight or a knave.';

  return (
    <Board accent="sky" width={520} className="court">
      <div className="z-sheet-head">
        <span>{s.level ? LEVEL[s.level] : 'Today'}</span>
        <Meter label="Tries left" value={left} max={TRIES} />
      </div>
      <ol className="k-list" aria-label="People">
        {s.claims.map((c, i) => {
          const v = s.cells[i];
          const name = s.names[i];
          return (
            <li key={name} className="k-row" data-kind={v || undefined}>
              <Face name={name} kind={v} />
              <div className="k-say">
                <b>{name}</b>
                <q>{say(c, s.names, bit(s.flip, i) === 1)}</q>
              </div>
              {live ? (
                <fieldset className="k-pick" aria-label={`What is ${name}?`}>
                  <button
                    type="button"
                    aria-pressed={v === KNIGHT}
                    aria-label={`${name} is a knight`}
                    onClick={() => pick(i, KNIGHT)}
                  >
                    <Figure name="shield" size={18} color="var(--z-paper)" />
                    Knight
                  </button>
                  <button
                    type="button"
                    aria-pressed={v === KNAVE}
                    aria-label={`${name} is a knave`}
                    data-knave
                    onClick={() => pick(i, KNAVE)}
                  >
                    <svg className="k-mask" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M2 8c4-2 7-1 10 1 3-2 6-3 10-1 0 6-3 9-6 9-2 0-3-2-4-3-1 1-2 3-4 3-3 0-6-3-6-9zM7 12h2M15 12h2" />
                    </svg>
                    Knave
                  </button>
                </fieldset>
              ) : (
                v > 0 && (
                  <span className="k-was">
                    <Badge tone={v === KNIGHT ? 'accent' : 'soft'}>
                      {v === KNIGHT ? 'Knight' : 'Knave'}
                    </Badge>
                  </span>
                )
              )}
            </li>
          );
        })}
      </ol>
      <Controls
        status={live ? status : result && !result.winners.length ? 'Here is who was who.' : null}
        tone={missed ? 'bad' : undefined}
      >
        {live && (
          <>
            <ToolButton
              tool="clear"
              disabled={!s.cells.some(Boolean)}
              onClick={() => edits.add(...s.cells.map((_, i): Mark => [i, 0]))}
            />
            <Button primary disabled={!ready || missed || sending} onClick={submit}>
              Hand in answer
            </Button>
          </>
        )}
      </Controls>
    </Board>
  );
}
