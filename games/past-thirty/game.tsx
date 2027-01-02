import {
  Board,
  Button,
  Controls,
  choiceSetting,
  countOf,
  DiceFoot,
  Die,
  defineGame,
  hasPlayed,
  Meter,
  Panel,
  RerollDice,
  RivalChoice,
  ROUND_WINS,
  RollButton,
  RoundBar,
  RoundSheet,
  roundsResult,
  type Seat,
  Seats,
  SeatTag,
  sumDice,
  useBeat,
  useDraft,
  useKeys,
  useReroll,
  useSound,
  useTable,
  type ViewProps,
} from 'zolvery';
import * as r from './rules';
import './style.css';

export const game = defineGame({
  name: 'Past Thirty',
  description: 'Push six dice past 30 to hand penalties to a rival, or pay for falling short.',
  seats: [2, 5],
  settings: {
    rounds: choiceSetting('Rounds', [
      { value: 'usual', label: 'Standard' },
      { value: '2', label: '2 rounds' },
      { value: '5', label: '5 rounds' },
      { value: '8', label: '8 rounds' },
    ]),
  },
  setup: ({ seats, settings }) =>
    r.start(seats, settings.rounds === 'usual' ? r.usualRounds(seats) : Number(settings.rounds)),
  turn: (s) => s.tally.turn,
  moves: {
    roll: (s, keep: number[], { random }) => r.roll(s, keep, random),
    keep: (s) => r.keepAll(s),
    give: (s, to: Seat) => r.give(s, to),
  },
  end: (s) => roundsResult(s.tally),
  bot: (s, { strength, random }) => r.choose(s, strength, random),
  boards: { wins: ROUND_WINS },
});

const penalties = (n: number) => countOf(n, 'penalty', 'penalties');
const faces = (f: number) =>
  f === 6 ? 'sixes' : `${['', 'one', 'two', 'three', 'four', 'five'][f]}s`;

export default function View({ state: s, seats, result, move, myTurn }: ViewProps<typeof game>) {
  const table = useTable();
  const t = s.tally;
  const mine = (seat: Seat | null) => seat !== null && !table.shared && !!seats[seat]?.local;
  const news = (e: r.Ended) => {
    const who = table.name(e.seat);
    if (e.total < r.GOAL) return `${who} made ${e.total} and took ${penalties(e.points)}.`;
    if (e.total === r.GOAL) return `${who} made exactly 30. Nobody pays.`;
    if (!e.hits) return `${who} made ${e.total} but hit no ${faces(e.total - r.GOAL)}.`;
    return `${who} hit ${countOf(e.hits, 'time')} and gave ${table.them(e.to!)} ${penalties(e.points)}.`;
  };
  const beat = useBeat(s, (was, now) => {
    if (was.phase === 'climb' && now.phase === 'hunt')
      return {
        by: now.tally.turn,
        text: `${table.name(now.tally.turn)} made ${r.GOAL + now.target}!`,
        detail: `Now hunting ${faces(now.target)}.`,
        mark: String(r.GOAL + now.target),
        tone: mine(now.tally.turn) ? 'good' : undefined,
        sound: 'bonus',
      };
    const e = now.last;
    if (!e || now.turns === was.turns) return null;
    const struck = e.hits > 0;
    return {
      by: e.seat,
      at: struck ? e.to : null,
      text: news(e),
      mark: struck ? countOf(e.hits, 'hit') : e.points ? `+${e.points}` : 'Even',
      hit: struck ? `+${e.points}` : undefined,
      tone: mine(e.to) ? 'bad' : struck && mine(e.seat) ? 'good' : undefined,
      sound: mine(e.to) ? 'bad' : struck ? 'hit' : e.points ? 'thud' : false,
      long: true,
    };
  });
  useSound(r.hitsOf(s), (was, now) => now > was && 'good');

  const live = myTurn && !result && !beat.busy;
  const hunting = s.phase !== 'climb';
  const waiting = !s.turn.dice.length;
  const ghost = waiting && !hunting ? s.last : null;
  const k = useReroll(s.turn, (keep) => move('roll', keep), {
    active: live && s.phase !== 'give',
    forced: s.phase === 'hunt',
    auto: true,
    wait: ghost || (hunting && waiting) ? 1100 : 650,
  });
  const [rival, setRival] = useDraft<Seat | null>(null);
  const giving = live && s.phase === 'give';
  const choosing = live && !hunting && !waiting;
  const all = choosing && k.ready && k.rest === 0;
  const keepAll = () => all && k.send(() => move('keep'));
  const give = () => giving && rival !== null && k.send(() => move('give', rival));
  useKeys((key, e) => {
    if (e.repeat || key !== 'Enter' || !(all || (giving && rival !== null))) return;
    if (all) keepAll();
    else give();
    return true;
  });

  const target = ghost ? Math.max(0, ghost.total - r.GOAL) : s.target;
  const hits = ghost ? ghost.hits : r.hitsOf(s);
  const sum = ghost ? ghost.total : hunting ? r.GOAL + s.target : sumDice(k.held);
  const over = sum - r.GOAL;
  const worth = hits * target;

  let hint: string;
  if (result?.forfeit !== undefined) hint = 'The game ended early.';
  else if (result) hint = s.last ? news(s.last) : '';
  else if (!live) hint = ghost ? news(ghost) : table.waiting;
  else if (giving)
    hint =
      rival === null
        ? `Who takes ${penalties(worth)}?`
        : `Press again to give ${worth} to ${table.them(rival)}.`;
  else if (hunting)
    hint = waiting
      ? `Past 30! Each ${s.target} you roll is ${penalties(s.target)} for a rival.`
      : `${countOf(hits, 'hit')} so far. Roll on while you keep hitting.`;
  else if (waiting) hint = ghost ? news(ghost) : 'Roll all six dice.';
  else if (!k.ready) hint = 'Choose at least one die to keep.';
  else if (all)
    hint =
      over < 0
        ? `That costs you ${penalties(-over)}.`
        : over
          ? `That lets you hunt ${faces(over)}.`
          : 'Exactly 30. Nobody pays.';
  else
    hint =
      over >= 0
        ? `${sum} already. Keep more, or roll on.`
        : `${-over} to go with ${countOf(k.rest, 'die', 'dice')}.`;

  const notes = t.scores.map((_, i) => {
    const before = t.past[t.past.length - 1];
    const n = t.change[i] || (hasPlayed(t, i) ? 0 : null);
    if (n !== null) return n ? `+${n}` : '0';
    return before && !t.taken ? (before[i] ? `+${before[i]}` : '0') : '–';
  });
  const owner = ghost ? ghost.seat : t.turn;
  const done = !!result && !beat.busy && result.forfeit === undefined;

  return (
    <Board accent="stone" width={460} className="thirty">
      <Seats compact scores={t.scores} notes={notes} beat={beat} label="Penalties" />
      <RoundBar tally={t}>Fewest penalties wins</RoundBar>
      {done ? (
        <RoundSheet tally={t} />
      ) : (
        <Panel className="t-tray">
          <div className="t-head">
            <div className="t-sum">
              <SeatTag seat={owner} />
              <b>{sum}</b>
              {!target && <span className="t-goal">of 30</span>}
              {target > 0 && (
                <span className="t-target" role="img" aria-label={`Hunting ${faces(target)}`}>
                  <Die value={target} />
                  <span>{worth ? penalties(worth) : `Hunt ${faces(target)}`}</span>
                </span>
              )}
            </div>
            <Meter
              label="Climb to 30"
              hideLabel
              bar
              value={sum}
              max={r.GOAL}
              seat={owner}
              tone={over > 0 ? 'good' : undefined}
            />
          </div>
          <RerollDice
            {...k.dice}
            lit={target > 0 && !(hunting && waiting)}
            last={hunting ? s.climbed : ghost?.dice}
            lastKept={hunting ? s.climbed.map(() => true) : ghost?.kept}
          />
        </Panel>
      )}
      <Controls status={hint} beat={beat} height={100}>
        {live && !giving && !all && <RollButton {...k.button} />}
        {all && (
          <RollButton onClick={() => void keepAll()}>
            {over < 0 ? `Take ${-over}` : `Stop at ${sum}`}
          </RollButton>
        )}
        {choosing && !all && (
          <Button onClick={() => k.pick(r.highest(s.turn, r.DICE))}>
            Keep all ({sumDice(s.turn.dice)})
          </Button>
        )}
        {giving && (
          <RivalChoice
            tally={t}
            value={rival}
            onChange={setRival}
            confirm={`Give ${worth}`}
            onConfirm={(to) => void k.send(() => move('give', to))}
            label="Who takes the penalties"
          />
        )}
      </Controls>
      <DiceFoot auto />
    </Board>
  );
}
