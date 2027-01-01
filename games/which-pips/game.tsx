import { useRef, useState } from 'react';
import {
  Board,
  Controls,
  DIFFICULTY,
  Die,
  defineGame,
  HintButton,
  Keypad,
  Meter,
  Panel,
  puzzleBank,
  Reference,
  type Strength,
  TableBar,
  ToolButton,
  useDraft,
  useSend,
  type ViewProps,
} from 'zolvery';
import { counted, FAMILIES, HOW, ruleOf, sayRule } from './grammar';
import bank from './puzzles.txt';
import * as r from './rules';
import './style.css';

// `pnpm puzzles which-pips` generates these.
export const puzzles = puzzleBank(bank);

export const game = defineGame({
  name: 'Which Pips',
  description: 'Study a few scored rows of dice, work out the secret rule, and score three more.',
  settings: { level: DIFFICULTY },
  daily: {
    optional: true,
    attempts: 1,
    distinct: r.distinctDays(puzzles),
    content: ({ day }) => r.forDay(puzzles, day),
  },
  setup: ({ content, settings, random, daily }) => {
    if (content !== null && content !== undefined) return r.start(r.checked(r.read(content)));
    const level = daily ? 'medium' : (settings.level as Strength);
    return r.start(r.read(puzzles.pick(level, random)));
  },
  moves: {
    guess: (s, n: number) => r.guess(s, n),
    hint: (s) => r.hint(s),
  },
  view: r.see,
  end: r.outcome,
  bot: (v) => ['guess', r.solve(v)],
  boards: {
    today: {
      title: 'Fewest misses and hints',
      period: 'day',
      order: 'asc',
      keep: 'first',
      tiebreak: 'time',
      when: (_, f) => f.daily && f.won,
      score: (s) => s.misses.length + s.hints,
    },
  },
});

const PAD = [
  ['1', '2', '3', '4', '5', 'Backspace'],
  ['6', '7', '8', '9', '0', 'Enter'],
];

function Dice({
  dice,
  lit,
  marks,
  onMark,
  roll,
}: {
  dice: number[];
  lit?: boolean[] | null;
  marks?: number;
  onMark?: (i: number) => void;
  roll?: number;
}) {
  return (
    <span className="p-dice" data-lit={lit ? true : undefined}>
      {dice.map((v, i) =>
        lit ? (
          <Die key={i} value={v} spent={!lit[i]} className={lit[i] ? 'p-on' : undefined} />
        ) : (
          <Die
            key={i}
            value={v}
            roll={roll}
            selected={onMark ? !!(marks! & (1 << i)) : undefined}
            onClick={onMark && (() => onMark(i))}
          />
        ),
      )}
    </span>
  );
}

const said = (dice: number[], lit?: boolean[] | null) =>
  dice.map((v, i) => (lit?.[i] ? `${v} (counts)` : `${v}`)).join(', ');

export default function View({ state: v, move, myTurn, result }: ViewProps<typeof game>) {
  const send = useSend();
  const live = myTurn && !result;
  const rule = v.rule ? ruleOf(v.rule)! : null;
  const turn = `${v.done}.${v.misses}`;
  const [draft, setDraft] = useState({ turn, text: '', error: '' });
  const typed = draft.turn === turn ? draft.text : '';
  const error = draft.turn === turn ? draft.error : '';
  const now = useRef({ turn, text: typed });
  now.current = { turn, text: typed };
  const [marks, setMarks] = useDraft<Record<string, number>>({}, 0);
  const marked = Object.values(marks).some(Boolean);

  const edit = (text: string, error = '') => {
    now.current = { turn, text };
    setDraft({ turn, text, error });
  };
  const press = (k: string) => {
    if (!live) return;
    const t = now.current.text;
    if (k === 'Backspace') edit(t.slice(0, -1));
    else if (k === 'Enter') {
      if (!t) edit(t, 'Enter a score first');
      else if (v.tried.includes(Number(t))) edit('', `You already tried ${t}`);
      else send(() => move('guess', Number(t)));
    } else {
      edit(t === '0' || t.length > 1 ? k : t + k);
    }
  };
  const mark = (key: string) =>
    live ? (i: number) => setMarks({ ...marks, [key]: (marks[key] ?? 0) ^ (1 << i) }) : undefined;

  const { hows, families } = r.partsFor(v.level);
  const left = r.TRIES - v.misses;
  const current = v.tests[v.done];
  const won = v.done === r.TESTS;

  let status = `Find the rule. It ${hows.length > 2 ? 'adds, counts, or takes a gap' : 'adds or counts'}.`;
  let tone: 'good' | 'bad' | undefined;
  if (rule) {
    status = won ? 'You found the rule.' : 'Out of tries. Here is the rule.';
    tone = won ? 'good' : 'bad';
  } else if (v.last === 'miss') {
    status = `Not ${v.tried[v.tried.length - 1]}. ${left === 1 ? 'Last try.' : `${left} tries left.`}`;
    tone = 'bad';
  } else if (v.last === 'right') {
    status = `${v.tests[v.done - 1].score} is right. ${v.hints ? r.hintWords(v) : `${r.TESTS - v.done} to go.`}`;
    tone = 'good';
  } else if (v.last === 'hint') status = r.hintWords(v);

  const line = (
    dice: number[],
    score: number,
    key: string,
    lit: boolean[] | null,
    mine?: boolean,
  ) => (
    <li
      key={key}
      className="p-row"
      data-mine={mine}
      aria-label={`${said(dice, lit)} scores ${score}`}
    >
      <Dice dice={dice} lit={lit} marks={marks[key] ?? 0} onMark={mark(key)} />
      <b className="p-score">{score}</b>
    </li>
  );

  return (
    <Board accent="sea" width={440} className="pips">
      <TableBar className="p-bar">
        <Meter label="Scored" value={v.done} max={r.TESTS} tone="good" />
        <Meter label="Tries" value={left} max={r.TRIES} figure="heart" />
      </TableBar>
      {rule && <p className="p-rule z-rise">{sayRule(rule)}</p>}
      <ol className="p-sheet" aria-label="Scored rows">
        {v.shown.map((x, i) =>
          line(
            x.dice,
            x.score,
            `s${i}`,
            rule ? counted(rule.which, x.dice) : v.lit?.row === i ? v.lit.dice : null,
          ),
        )}
        {rule &&
          v.tests.map((x, i) =>
            line(x.dice, x.score!, `t${i}`, counted(rule.which, x.dice), i < v.done),
          )}
      </ol>
      {!rule && current && (
        <Panel className="p-test">
          <div className="p-head">
            <span>
              Row {v.done + 1} of {r.TESTS}
            </span>
            {v.tried.length > 0 && (
              <span
                className="p-tried"
                role="img"
                aria-label={`Already tried ${v.tried.join(' and ')}`}
              >
                {v.tried.map((n, i) => (
                  <s key={i}>{n}</s>
                ))}
              </span>
            )}
          </div>
          <div className="p-row">
            <Dice
              key={v.done}
              dice={current.dice}
              roll={v.done}
              marks={marks[`t${v.done}`] ?? 0}
              onMark={mark(`t${v.done}`)}
            />
            <b
              key={`${turn}${error}`}
              className={`p-entry${error || (v.last === 'miss' && !typed) ? ' z-shake' : ''}`}
              role="img"
              aria-label={`Your score: ${typed || 'empty'}`}
              data-typed={typed ? true : undefined}
            >
              {typed || '?'}
            </b>
          </div>
        </Panel>
      )}
      <Controls status={status} tone={tone} error={error || null} className="p-controls">
        <ToolButton tool="clear" disabled={!marked} onClick={() => setMarks({})}>
          Clear marks
        </ToolButton>
        <HintButton disabled={v.hints >= r.HINTS} onClick={() => send(() => move('hint'))}>
          {v.hints >= r.HINTS ? 'No hints' : `Hint (${r.HINTS - v.hints})`}
        </HintButton>
      </Controls>
      {live && (
        <Keypad
          className="p-pad"
          label="Digits"
          rows={PAD}
          listen
          onKey={press}
          describe={(k) => (k === 'Enter' ? { content: 'Score', label: 'Score' } : undefined)}
        />
      )}
      {!rule && (
        <Reference title="Possible rules">
          <div className="p-parts">
            <p>Every rule picks some dice and scores them one way. Tap dice to mark your ideas.</p>
            <dl>
              {hows.map((h) => (
                <div key={h} data-on={v.how === h || undefined}>
                  <dt>{HOW[h].name}</dt>
                  <dd>{HOW[h].about}</dd>
                </div>
              ))}
            </dl>
            {families.map((f) => (
              <section key={f.family} data-on={v.family === f.family || undefined}>
                <h3>{FAMILIES[f.family].name}</h3>
                <ul>
                  {f.which
                    .filter((x) => !/^f[3-6]$/.test(x.id))
                    .map((x) => (
                      <li key={x.id}>
                        {x.id === 'f2' ? 'Any one face from 2 to 6' : r.partWords(x)}
                      </li>
                    ))}
                </ul>
              </section>
            ))}
          </div>
        </Reference>
      )}
    </Board>
  );
}
