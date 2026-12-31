import {
  AutoSwitch,
  Badge,
  Board,
  Button,
  Die,
  defineGame,
  Panel,
  Reference,
  Row,
  Scorecard,
  Seats,
  Stat,
  Stats,
  Status,
  TableBar,
  useAuto,
  useDraft,
  useKeepFocus,
  useKeys,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import * as r from './rules';
import './style.css';

export const game = defineGame({
  name: 'Ones and Fives',
  description: 'Keep the dice that score, then bank your points or risk them on another roll.',
  seats: [1, 4],
  settings: {
    rounds: {
      type: 'choice',
      label: 'Rounds',
      options: [
        { value: '8', label: '8 rounds' },
        { value: '5', label: '5 rounds' },
        { value: '12', label: '12 rounds' },
      ],
      default: '8',
    },
  },
  daily: { optional: true, attempts: 1, distinct: 365 },
  setup: ({ seats, settings, daily }) => r.start(seats, daily ? 8 : Number(settings.rounds)),
  turn: (s) => s.turn,
  moves: {
    roll: (s, keep: number[], { random }) => r.roll(s, keep, random),
    bank: (s, keep: number[], { random }) => r.bank(s, keep, random),
  },
  end: r.outcome,
  bot: (s, { strength, random }) => {
    if (!s.dice.length) return ['roll', []];
    const c = r.choose(s, strength, random);
    return [c.bank ? 'bank' : 'roll', c.keep];
  },
  boards: {
    today: {
      title: "Today's dice",
      period: 'day',
      keep: 'first',
      tiebreak: 'time',
      when: (_, f) => f.daily,
      score: (s, f) => r.total(s.turns[f.seat]),
    },
    wins: {
      title: 'Most wins',
      period: 'week',
      keep: 'sum',
      forfeits: true,
      when: (_, f) => f.humans >= 2 && f.won,
      score: () => 1,
    },
  },
});

const GUIDE = [
  { label: 'Each 1', value: 100 },
  { label: 'Each 5', value: 50 },
  { label: 'Three 1s', value: 1000 },
  { label: 'Three 2s … three 6s', value: '200 … 600' },
  { label: 'Each extra matching die', value: 'Doubles it' },
  { label: 'Three pairs', value: 750 },
  { label: 'Straight, 1 to 6', value: 1500 },
  { label: 'Two sets of three', value: 2500 },
  { label: 'All six dice kept', value: 'Roll all six again' },
];

const fmt = (n: number) => String(n).replace(/\B(?=(\d{3})+$)/g, ',');
const SLOTS = [0, 1, 2, 3, 4, 5];

export default function View({
  state: s,
  me,
  result,
  move,
  myTurn,
  seq,
  daily,
}: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const [picked, setPicked] = useDraft<number[]>([]);
  const live = myTurn && !result;
  const solo = s.turns.length === 1;
  const totals = s.turns.map(r.total);
  useKeepFocus(live && `${seq}`);

  const waiting = !s.dice.length;
  const choosing = live && !waiting;
  const points = r.score(picked.map((i) => s.dice[i]));
  const pot = s.pot + points;
  const rest = r.DICE - s.kept.length - picked.length;
  const again = rest || r.DICE;
  const lastRoll = s.rolls >= r.MAX_ROLLS;
  const combo = r.combo(s.dice);

  const roll = () => {
    if (live && (waiting || (points && !lastRoll))) send(() => move('roll', picked));
  };
  const bank = () => {
    if (choosing && points) send(() => move('bank', picked));
  };
  const press = (i: number) => {
    if (choosing && i < s.dice.length) setPicked(r.toggle(s.dice, picked, i));
  };
  const auto = useAuto(live && waiting && roll, { wait: s.last ? 1400 : 400 });
  useKeys((k, e) => {
    if (e.repeat || !live) return;
    const key = k.toLowerCase();
    if (key === 'r') roll();
    else if (key === 'b') bank();
    else if (/^[1-6]$/.test(key)) press(Number(key) - 1);
    else if (key === 'a' && choosing) {
      const all = r.choices(s.dice);
      const worth = (c: number[]) => r.score(c.map((i) => s.dice[i]));
      setPicked(all.reduce((a, b) => (worth(b) > worth(a) ? b : a)));
    } else return;
    return true;
  });

  const last = s.last;
  const news = !last
    ? ''
    : last.bust
      ? `${table.name(last.seat)} busted${last.lost ? ` and lost ${fmt(last.lost)}` : ''}.`
      : `${table.name(last.seat)} banked ${fmt(last.banked)}.`;

  let hint: string;
  let tone: 'good' | 'bad' | undefined;
  if (result) hint = result.forfeit !== undefined ? 'The game ended early.' : news;
  else if (!live) hint = waiting && news ? news : `${table.name(s.turn)} is rolling…`;
  else if (waiting) {
    if (last) {
      hint = `${news} ${auto ? '' : 'Roll for the next turn.'}`.trim();
      if (last.seat === me) tone = last.bust ? 'bad' : 'good';
    } else hint = daily ? "Today's rolls are the same for everyone." : 'Roll all six dice.';
  } else if (!points) {
    if (auto && s.rolls === 1 && news) hint = `${news} Keep dice that score.`;
    else
      hint = combo ? `${combo.name}! Keep dice that score.` : 'Tap dice that score to keep them.';
  } else if (lastRoll) hint = `That was roll ${r.MAX_ROLLS}. Time to bank.`;
  else if (!rest) {
    hint = 'Every die scored. Bank, or roll all six again.';
    tone = 'good';
  } else hint = `+${fmt(points)}. Bank now, or risk it all?`;

  if (result?.forfeit === undefined && result) {
    const rounds = Array.from({ length: s.rounds }, (_, i) => i);
    return (
      <Board accent={solo ? 'leaf' : 'stone'} width={480} className="fives">
        {solo ? (
          <Stats>
            <Stat label="Total" value={fmt(totals[0])} big />
          </Stats>
        ) : (
          <Seats compact scores={totals.map(fmt)} label="Final scores" />
        )}
        <Scorecard
          columns={solo ? undefined : s.turns.map((_, i) => table.name(i))}
          rows={rounds.map((i) => ({
            label: `Round ${i + 1}`,
            value: s.turns.map((t) => (t[i] ? fmt(t[i]) : 'Bust')),
          }))}
        />
        <Status done>{news}</Status>
      </Board>
    );
  }

  const ghost = waiting ? last : null;
  const kept = ghost ? ghost.kept : s.kept;
  // Banked dice are already among those kept.
  const dice = ghost ? (ghost.bust ? ghost.dice : []) : s.dice;

  return (
    <Board accent={solo ? 'leaf' : 'stone'} width={480} className="fives">
      {solo ? (
        <Stats>
          <Stat label="Round" value={`${s.round}/${s.rounds}`} />
          <Stat label="Banked" value={fmt(totals[0])} />
        </Stats>
      ) : (
        <>
          <Seats
            compact
            scores={totals.map(fmt)}
            notes={s.turns.map((t) =>
              t.length ? (t[t.length - 1] ? `+${fmt(t[t.length - 1])}` : 'Bust') : '–',
            )}
            label="Scores"
          />
          <TableBar>
            <span>
              Round {s.round} of {s.rounds}
            </span>
            <span>{table.turnOf(s.turn).slice(0, -1)}</span>
          </TableBar>
        </>
      )}

      <Panel className="f-tray">
        <div className="f-head">
          <Stat
            label={ghost ? (ghost.bust ? 'Busted' : 'Banked') : 'This turn'}
            value={fmt(ghost ? ghost.banked : pot)}
            big
          />
          <span className="f-badge">
            {ghost?.bust && ghost.lost > 0 && <Badge tone="bad">Lost {fmt(ghost.lost)}</Badge>}
            {combo && <Badge tone="good">{combo.name}</Badge>}
            {!combo && points > 0 && !rest && <Badge tone="good">All six scored</Badge>}
          </span>
        </div>
        <fieldset className="f-dice" aria-label="Dice" data-ghost={ghost ? true : undefined}>
          {kept.map((v, i) => (
            <Die key={`k${i}`} value={v} spent />
          ))}
          {dice.length
            ? dice.map((v, i) => (
                <Die
                  key={`${s.throws}:${i}`}
                  value={v}
                  roll={s.throws}
                  selected={choosing ? picked.includes(i) : undefined}
                  disabled={choosing && !r.usable(s.dice, i)}
                  onClick={choosing ? () => press(i) : undefined}
                />
              ))
            : SLOTS.slice(kept.length).map((i) => <i key={i} className="f-empty" />)}
        </fieldset>
      </Panel>

      <Status turn={live && me} tone={tone}>
        {hint}
      </Status>
      {!result && (
        <Row className="f-acts">
          <Button
            primary={waiting || !points || (!rest && !lastRoll)}
            disabled={!live || (!waiting && (!points || lastRoll))}
            onClick={roll}
          >
            {waiting || !points ? 'Roll' : `Roll ${again}`}
          </Button>
          <Button primary={points > 0 && (rest > 0 || lastRoll)} disabled={!points} onClick={bank}>
            {points ? `Bank ${fmt(pot)}` : 'Bank'}
          </Button>
        </Row>
      )}
      <div className="f-foot">
        <Reference title="What scores">
          <Scorecard rows={GUIDE} />
        </Reference>
        <AutoSwitch />
      </div>
    </Board>
  );
}
