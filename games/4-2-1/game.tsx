import {
  Badge,
  Board,
  Button,
  Controls,
  choiceSetting,
  countOf,
  DiceFoot,
  DiceRanking,
  defineGame,
  Meter,
  Panel,
  RerollDice,
  ROUND_WINS,
  RollButton,
  RoundBar,
  roundsResult,
  type Seat,
  Seats,
  SeatTag,
  useBeat,
  useKeys,
  useReroll,
  useTable,
  type ViewProps,
} from 'zolvery';
import * as r from './rules';
import './style.css';

export const game = defineGame({
  name: '4-2-1',
  description: 'Win rounds with three dice to hand your tokens to whoever rolled worst.',
  seats: [2, 5],
  settings: {
    tokens: choiceSetting(
      'Tokens each',
      [10, 6, 15].map((n) => ({ value: n, label: `${n} tokens` })),
    ),
  },
  setup: ({ seats, settings }) => r.start(seats, Number(settings.tokens)),
  turn: (s) => s.tally.turn,
  moves: {
    roll: (s, keep: number[], { random }) => r.roll(s, keep, random),
    stop: (s) => r.stop(s),
  },
  end: (s) => roundsResult(s.tally),
  bot: (s, { strength, random }) => r.choose(s, strength, random),
  boards: { wins: ROUND_WINS },
});

const GUIDE: { kind: r.Kind; dice: number[]; name: string; value: string }[] = [
  { kind: 'top', dice: [4, 2, 1], name: '4-2-1', value: '8' },
  { kind: 'aces', dice: [1, 1, 1], name: 'Three ones', value: '7' },
  { kind: 'pair', dice: [1, 1, 5], name: 'Two ones and a die', value: '2–6' },
  { kind: 'triple', dice: [5, 5, 5], name: 'Three of a kind', value: '2–6' },
  { kind: 'run', dice: [6, 5, 4], name: 'Straight', value: '2' },
  { kind: 'plain', dice: [6, 6, 5], name: 'Anything else', value: '1' },
];
const tokens = (n: number) => countOf(n, 'token');
const rolls = (n: number) => countOf(n, 'roll');

export default function View({ state: s, seats, result, move, myTurn }: ViewProps<typeof game>) {
  const table = useTable();
  const t = s.tally;
  const mine = (seat: Seat) => !table.shared && !!seats[seat]?.local;
  const news = (e: r.Ended) =>
    `${table.name(e.winner)} won with ${r.short(r.standing(e.hands).top.dice)} and gave ${table.them(e.loser)} ${tokens(e.moved)}.`;
  const beat = useBeat(s, (was, now) => {
    const e = now.last;
    if (e && now.tally.past.length > was.tally.past.length)
      return {
        by: e.winner,
        at: e.loser,
        text: news(e),
        mark: `−${e.moved}`,
        hit: `+${e.moved}`,
        tone: mine(e.winner) ? 'good' : mine(e.loser) ? 'bad' : undefined,
        sound: 'coin',
        long: true,
      };
    if (now.hands.length > was.hands.length) {
      const h = now.hands[now.hands.length - 1];
      if (mine(h.seat) && now.hands.length > 1) return null;
      return {
        by: h.seat,
        text: `${table.name(h.seat)} stopped on ${r.short(h.dice)}.`,
        detail: now.hands.length === 1 ? `Everyone gets ${rolls(h.rolls)}.` : undefined,
        mark: r.short(h.dice),
      };
    }
    return null;
  });

  const live = myTurn && !result && !beat.busy;
  const waiting = !s.turn.dice.length;
  const recap = waiting && !s.hands.length ? s.last : null;
  const k = useReroll(s.turn, (keep) => move('roll', keep), {
    active: live,
    auto: true,
    wait: recap ? 1800 : 700,
  });
  const choosing = live && !waiting;
  const stop = () => choosing && k.send(() => move('stop'));
  useKeys((key, e) => {
    if (e.repeat || key.toLowerCase() !== 's' || !choosing) return;
    stop();
    return true;
  });

  const hands = recap ? recap.hands : s.hands;
  const { top, low } = r.standing(hands);
  const opening = !s.hands.length;
  const shown: r.Hand | null = !waiting
    ? { seat: t.turn, dice: s.turn.dice, rolls: s.turn.rolls }
    : recap
      ? top
      : (s.hands[s.hands.length - 1] ?? null);
  const read = shown && r.read(shown.dice);
  const limit = recap ? recap.hands[0].rolls : s.turn.limit;

  let hint: string;
  if (result?.forfeit !== undefined) hint = 'The game ended early.';
  else if (result) hint = s.last ? news(s.last) : '';
  else if (waiting) hint = recap ? news(recap) : live ? 'Roll the dice.' : table.waiting;
  else if (!live) hint = table.waiting;
  else if (k.picked.length) hint = `Keeping ${k.faces.join(' and ')}. ${rolls(k.left)} left.`;
  else if (opening)
    hint =
      s.turn.rolls === 1
        ? 'You open. Stop now and everyone gets one roll.'
        : 'Stop here, or keep dice and roll again.';
  else {
    const here = r.standing([...s.hands, shown!]);
    hint =
      here.top === shown
        ? `You lead. Stop, or try for more?`
        : here.low === shown
          ? 'You have the worst roll. Try again?'
          : `Safe for now. ${r.short(top.dice)} leads.`;
  }

  const notes = t.scores.map((_, i) => {
    const h = hands.find((x) => x.seat === i);
    return h ? r.short(h.dice) : '–';
  });

  return (
    <Board accent="stone" width={460} className="quatre">
      <Seats compact scores={t.scores} notes={notes} beat={beat} label="Tokens held" />
      <RoundBar tally={t}>First to 0 tokens wins</RoundBar>
      <Panel className="q-tray">
        <div className="q-head">
          <span className="q-name">
            {shown && <SeatTag seat={shown.seat} />}
            <b>{shown ? r.nameOf(shown.dice) : 'Open the round'}</b>
          </span>
          <span className="q-worth">
            {read && (
              <Badge tone={read.kind === 'plain' ? undefined : 'good'}>{tokens(read.worth)}</Badge>
            )}
          </span>
        </div>
        <RerollDice {...k.dice} last={shown && r.ordered(shown.dice)} />
        <Meter
          label="Rolls"
          value={shown && !waiting ? shown.rolls : recap ? limit : 0}
          max={limit}
        />
        <div className="q-table">
          {top ? (
            <>
              <span>
                {recap ? 'Won' : 'Best'} <SeatTag seat={top.seat}>{r.short(top.dice)}</SeatTag>
              </span>
              {hands.length > 1 && (
                <span>
                  {recap ? 'Lost' : 'Worst'} <SeatTag seat={low.seat}>{r.short(low.dice)}</SeatTag>
                </span>
              )}
            </>
          ) : (
            <span>
              {live && !waiting ? `Stop now: ${rolls(s.turn.rolls)} each` : `Up to ${rolls(limit)}`}
            </span>
          )}
        </div>
      </Panel>
      <Controls status={hint} beat={beat} height={100}>
        {live && <RollButton {...k.button} primary={!choosing || k.picked.length > 0} />}
        {choosing && (
          <Button primary={!k.picked.length} onClick={stop} aria-keyshortcuts="S">
            Stop here
          </Button>
        )}
      </Controls>
      <DiceFoot auto>
        <DiceRanking ranks={GUIDE.map((g) => ({ ...g, now: g.kind === read?.kind }))}>
          Higher faces win within a kind, and two ones beat three of the same face.
        </DiceRanking>
      </DiceFoot>
    </Board>
  );
}
