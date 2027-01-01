import {
  Board,
  Button,
  Controls,
  choiceSetting,
  countOf,
  Dice,
  DiceFoot,
  defineGame,
  hasPlayed,
  ROUND_WINS,
  RoundBar,
  RoundSheet,
  Seats,
  SeatTag,
  Stat,
  Stats,
  sumDice,
  Tile,
  useAuto,
  useBeat,
  useDraft,
  useKeepFocus,
  useKeys,
  useSend,
  useSound,
  useTable,
  type ViewProps,
} from 'zolvery';
import * as r from './rules';
import './style.css';

export const game = defineGame({
  name: 'Shut the Box',
  description: 'Roll the dice and flip down numbered tiles that add up to your roll.',
  seats: [1, 4],
  settings: {
    rounds: choiceSetting('Rounds', [
      { value: 'usual', label: 'Standard' },
      { value: '1', label: '1 round' },
      { value: '3', label: '3 rounds' },
      { value: '5', label: '5 rounds' },
    ]),
  },
  daily: { optional: true, attempts: 1, distinct: 365 },
  setup: ({ seats, settings, daily }) =>
    r.start(
      seats,
      daily
        ? r.DAILY_ROUNDS
        : settings.rounds === 'usual'
          ? r.usualRounds(seats)
          : Number(settings.rounds),
    ),
  turn: (s) => s.tally.turn,
  moves: {
    roll: (s, _, { random }) => r.roll(s, random),
    shut: (s, tiles: number[], { random }) => r.shut(s, tiles, random),
  },
  end: r.outcome,
  bot: (s, { strength, random }) =>
    s.dice.length ? ['shut', r.choose(s, strength, random)] : ['roll'],
  boards: {
    today: {
      title: "Today's box",
      period: 'day',
      keep: 'first',
      order: 'asc',
      tiebreak: 'time',
      when: (_, f) => f.daily,
      score: (s, f) => s.tally.scores[f.seat],
    },
    wins: ROUND_WINS,
  },
});

const ROWS = [r.TILES.slice(0, 5), r.TILES.slice(5)];

export default function View({
  state: s,
  seats,
  result,
  move,
  myTurn,
  seq,
  daily,
}: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const t = s.tally;
  const solo = t.scores.length === 1;
  const news = (e: r.Ended) =>
    e.points
      ? `${solo ? 'No tiles make' : `${table.name(e.seat)} couldn't make`} ${sumDice(e.dice)}. ${countOf(e.points)} left.`
      : solo
        ? 'You shut the box!'
        : `${table.name(e.seat)} shut the box!`;
  const beat = useBeat(s, (was, now) => {
    const e = now.last;
    if (!e || now.turns === was.turns) return null;
    const mine = !table.shared && !!seats[e.seat]?.local;
    return {
      by: solo ? null : e.seat,
      text: news(e),
      mark: e.points ? `+${e.points}` : 'Shut!',
      tone: e.points ? (mine ? 'bad' : undefined) : mine ? 'good' : undefined,
      sound: e.points ? (mine ? 'bad' : 'thud') : 'bonus',
      long: true,
    };
  });
  useSound(s.shut.join() && `${s.throws}`, (_, now) => !!now && 'clack');

  const live = myTurn && !result && !beat.busy;
  const waiting = !s.dice.length;
  // The finished box stays up until the next roll.
  const ghost = waiting && s.last && (s.rolls === 0 || t.over) ? s.last : null;
  const open = ghost ? ghost.open : s.open;
  const dice = ghost ? ghost.dice : s.dice;
  const total = sumDice(s.dice);
  const choosing = live && !waiting;
  const [picked, setPicked] = useDraft<number[]>([]);
  const sum = sumDice(picked);
  const fits = choosing && sum === total;
  const usable = choosing ? r.ways(s.open, total).flat() : [];
  useKeepFocus(live && `${seq}`);

  const roll = () => live && waiting && send(() => move('roll'));
  const shut = () => fits && send(() => move('shut', picked));
  const press = (n: number) => {
    if (!choosing || !usable.includes(n)) return;
    if (picked.includes(n)) setPicked(picked.filter((p) => p !== n));
    else setPicked(sum + n > total ? [n] : [...picked, n]);
  };
  const auto = useAuto(live && waiting && (() => send(() => move('roll'))), {
    auto: true,
    wait: ghost ? 900 : 350,
  });
  useKeys((k, e) => {
    if (e.repeat || !live) return;
    if (k.toLowerCase() === 'r' && waiting) roll();
    else if (k === 'Enter' && fits) shut();
    else if (/^[1-9]$/.test(k) && choosing) press(Number(k));
    else if (k === 'Escape' && picked.length) setPicked([]);
    else return;
    return true;
  });

  const over = !!result && !beat.busy;
  let hint: string;
  if (result?.forfeit !== undefined) hint = 'The game ended early.';
  else if (result) hint = s.last ? news(s.last) : '';
  else if (!live) hint = ghost ? news(ghost) : table.waiting;
  else if (waiting)
    hint = ghost
      ? news(ghost)
      : daily && !s.throws
        ? 'Everyone gets the same rolls today.'
        : r.diceFor(s.open) === 1
          ? 'Six or fewer left, so roll one die.'
          : 'Roll the dice.';
  else if (fits) hint = sum === sumDice(s.open) ? 'That shuts the box!' : `That makes ${total}.`;
  else if (picked.length) hint = `${total - sum} more to make ${total}.`;
  else hint = `Choose tiles that add up to ${total}.`;

  const owner = ghost ? ghost.seat : t.turn;
  const notes = t.scores.map((_, i) => {
    if (hasPlayed(t, i)) return `+${t.change[i]}`;
    const before = t.past[t.past.length - 1];
    return before && !t.taken ? `+${before[i]}` : '–';
  });

  return (
    <Board accent={solo ? 'sand' : 'stone'} width={460} className="box">
      {solo ? (
        <Stats>
          <Stat label="Round" value={`${t.round}/${t.rounds}`} />
          <Stat label="Points" value={t.scores[0]} />
        </Stats>
      ) : (
        <>
          <Seats compact scores={t.scores} notes={notes} beat={beat} label="Points left open" />
          <RoundBar tally={t}>Fewest points wins</RoundBar>
        </>
      )}

      {over && result?.forfeit === undefined && t.past.length > 1 ? (
        <RoundSheet tally={t} />
      ) : (
        <div className="b-box" data-ghost={ghost ? true : undefined}>
          <div className="b-head">
            {solo ? <span>Open</span> : <SeatTag seat={owner}>Open</SeatTag>}
            <b>{sumDice(open)}</b>
          </div>
          {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout */}
          <div className="b-tiles" role="group" aria-label="Tiles">
            {ROWS.map((row) => (
              <div key={row[0]} className="b-row">
                {row.map((n) => {
                  const up = open.includes(n);
                  const can = choosing && usable.includes(n);
                  return (
                    <Tile
                      key={n}
                      className={`b-tile${up ? '' : ' b-shut'}${!ghost && s.shut.includes(n) ? ' b-fresh' : ''}`}
                      label={up ? `Tile ${n}` : `Tile ${n}, shut`}
                      selected={can ? picked.includes(n) : undefined}
                      onClick={can ? () => press(n) : undefined}
                    >
                      {n}
                    </Tile>
                  );
                })}
              </div>
            ))}
          </div>
          <div className="b-tray">
            <Dice values={dice} count={r.diceFor(open)} roll={s.throws} total />
          </div>
        </div>
      )}

      <Controls status={hint} beat={beat} toolbar={false} height={100}>
        {live && waiting && (
          <Button primary={!auto} onClick={roll} aria-keyshortcuts="R">
            {r.diceFor(s.open) === 1 ? 'Roll one die' : 'Roll'}
          </Button>
        )}
        {choosing && (
          <Button primary={fits} disabled={!fits} onClick={shut}>
            {fits
              ? `Shut ${picked
                  .slice()
                  .sort((a, b) => a - b)
                  .join(' + ')}`
              : `Shut ${sum} of ${total}`}
          </Button>
        )}
      </Controls>
      <DiceFoot auto />
    </Board>
  );
}
