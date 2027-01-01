import {
  Badge,
  Board,
  Button,
  Choice,
  Controls,
  choiceSetting,
  DiceCup,
  DiceFoot,
  DiceRanking,
  defineGame,
  Meter,
  Panel,
  ROUND_WINS,
  RollButton,
  RoundBar,
  roundsResult,
  type Seat,
  Seats,
  SeatTag,
  useAuto,
  useBeat,
  useDraft,
  useKeepFocus,
  useKeys,
  useRecap,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import * as r from './rules';
import './style.css';

export const game = defineGame({
  name: 'Meyer',
  description: 'Peek under the cup, claim a higher roll than the last, and pass it on.',
  seats: [2, 6],
  settings: {
    lives: choiceSetting(
      'Lives',
      [3, 2, 5].map((n) => ({ value: n, label: `${n} lives` })),
    ),
  },
  setup: ({ seats, settings }) => r.start(seats, Number(settings.lives)),
  turn: (s) => s.tally.turn,
  moves: {
    roll: (s, _, { random }) => r.roll(s, random),
    pass: (s) => r.pass(s),
    claim: (s, value: number) => r.claim(s, value),
    lift: (s) => r.lift(s),
  },
  view: r.see,
  end: (s) => roundsResult(s.tally),
  bot: (v, { seat, strength, random }) => r.choose(v, seat, strength, random),
  boards: { wins: ROUND_WINS },
});

const GROUPS = [
  { id: 'low', label: '31–43', has: (v: number) => v > 30 && v < 50 },
  { id: 'five', label: '50s', has: (v: number) => v > 50 && v < 55 },
  { id: 'six', label: '60s', has: (v: number) => v > 60 && v < 66 },
  { id: 'pair', label: 'Pairs', has: r.isPair },
  { id: 'top', label: '21', has: (v: number) => v === r.MEYER },
];
const groupOf = (v: number) => GROUPS.find((g) => g.has(v))!;

const GUIDE = [
  { dice: [2, 1], name: 'Meyer', value: 'Best', id: 'top' },
  { dice: [6, 6], name: 'Pairs, 66 down to 11', id: 'pair' },
  { dice: [6, 5], name: '65 down to 61', id: 'six' },
  { dice: [5, 4], name: '54 down to 51', id: 'five' },
  { dice: [4, 3], name: '43 down to 31', value: 'Worst', id: 'low' },
];

export default function View({ state: v, me, result, move, myTurn, seq }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const t = v.tally;
  const done = v.past.length;
  const recap = useRecap(done);
  const at = result ? (t.over ? done - 1 : null) : recap.at;
  const shown = at === null ? null : v.past[at];
  const news = (e: r.Ended) =>
    e.lied
      ? `${table.say(e.claim.seat, 'were', 'was')} bluffing and ${e.claim.seat === me ? 'lose' : 'loses'} a life.`
      : `It was true. ${table.say(e.caller, 'lose', 'loses')} a life.`;
  const beat = useBeat(v, (was, now) => {
    if (now.past.length > was.past.length) {
      const e = now.past[now.past.length - 1];
      return {
        by: e.caller,
        at: e.claim.seat,
        text: `${table.name(e.caller)} lifted the cup.`,
        mark: 'Lifts',
        hit: e.lied ? '−1' : undefined,
        tone: e.loser === me ? 'bad' : e.caller === me || e.claim.seat === me ? 'good' : undefined,
      };
    }
    const c = now.claim;
    if (c && now.claims > was.claims && c.seat !== me)
      return {
        by: c.seat,
        text: c.blind
          ? `${table.name(c.seat)} passed it on unseen as ${r.nameOf(c.value)}.`
          : `${table.name(c.seat)} claims ${r.nameOf(c.value)}.`,
        mark: r.nameOf(c.value),
        sound: 'slide',
      };
    return null;
  });

  const live = myTurn && !result && !shown && !beat.busy;
  const claiming = live && v.holding;
  const facing = live && !v.holding;
  useKeepFocus(live && `${seq}`);

  const known = v.dice.length ? r.rollOf(v.dice) : null;
  const open = r.above(v.claim?.value ?? null);
  const first = known !== null && open.includes(known) ? known : open[0];
  const [draft, setDraft] = useDraft<number | null>(null);
  const pick = draft ?? first;
  const groups = GROUPS.filter((g) => open.some(g.has));
  const group = pick ? groupOf(pick) : null;
  const inGroup = group ? open.filter(group.has) : [];

  const roll = () => facing && v.claim?.value !== r.MEYER && send(() => move('roll'));
  const pass = () => facing && v.claim && v.claim.value !== r.MEYER && send(() => move('pass'));
  const lift = () => facing && v.claim && send(() => move('lift'));
  const claim = () => claiming && send(() => move('claim', pick));
  const auto = useAuto(facing && !v.claim && (() => send(() => move('roll'))), { auto: true });
  useKeys((key, e) => {
    if (e.repeat) return;
    const k = key.toLowerCase();
    if (shown && !result && k === 'enter') recap.next();
    else if (facing && k === 'r') roll();
    else if (facing && v.claim && k === 'l') lift();
    else if (facing && v.claim && k === 'p') pass();
    else if (claiming && k === 'enter') claim();
    else if (claiming && (k === 'arrowright' || k === 'arrowleft')) {
      const i = open.indexOf(pick) + (k === 'arrowright' ? 1 : -1);
      if (open[i]) setDraft(open[i]);
    } else return;
    return true;
  });

  // Lives as they stood after the round on show.
  const lives: number[] = t.scores.map(() => t.start);
  for (const e of v.past.slice(0, at === null ? done : at + 1)) lives[e.loser]--;
  const c = shown ? shown.claim : v.claim;
  const holder: Seat = shown ? shown.claim.seat : t.turn;
  const peek = !shown && known !== null;

  let hint: string;
  let tone: 'good' | 'bad' | undefined;
  if (shown) {
    hint = news(shown);
    if (shown.loser === me) tone = 'bad';
    else if (shown.caller === me || shown.claim.seat === me) tone = 'good';
  } else if (result) hint = 'The game ended early.';
  else if (!live) hint = table.waiting;
  else if (claiming) {
    if (known === null) hint = 'Claim higher without looking.';
    else if (r.rankOf(pick) > r.rankOf(known))
      hint = open.includes(known)
        ? `That's a bluff. You have ${known}.`
        : `You have ${known}, so you'll have to bluff.`;
    else if (pick !== known) hint = `You have ${r.nameOf(known)}. Claiming less is allowed.`;
    else hint = `You rolled ${r.nameOf(known)}. Only you can see it.`;
  } else if (!c) hint = 'Roll to open the round.';
  else if (c.value === r.MEYER) hint = 'Nothing beats Meyer. Lift the cup.';
  else if (known !== null) hint = `You know it's ${r.nameOf(known)} under there.`;
  else hint = c.blind ? 'Passed on unseen. Believe it?' : 'Believe it, or lift the cup?';

  return (
    <Board accent="stone" width={460} className="meyer">
      <Seats
        compact
        notes={lives.map((n) => (
          <Meter label="Lives" hideLabel value={n} max={t.start} figure="heart" />
        ))}
        beat={beat}
        turn={shown ? [] : undefined}
        label="Lives left"
      />
      <RoundBar tally={at === null ? t : { ...t, round: at + 1 }}>Most lives wins</RoundBar>
      <Panel className="m-table">
        <div className="m-claim">
          <span className="m-who">
            {c ? (
              <SeatTag seat={c.seat}>{c.blind ? 'Unseen' : 'Claim'}</SeatTag>
            ) : (
              <span>No claim yet</span>
            )}
          </span>
          <b
            key={`${done}:${c?.value}`}
            className={!c ? 'm-none' : c.value === r.MEYER ? 'z-bump m-word' : 'z-bump'}
          >
            {c ? r.nameOf(c.value) : '–'}
          </b>
          <span className="m-verdict">
            {shown ? (
              <Badge tone={shown.lied ? 'bad' : 'good'}>
                {`${shown.lied ? 'Bluff' : 'True'}: ${r.rollOf(shown.dice)}`}
              </Badge>
            ) : (
              peek && <Badge>You see {known}</Badge>
            )}
          </span>
        </div>
        <DiceCup
          dice={shown ? shown.dice : v.dice}
          open={!!shown || (peek && v.holding)}
          secret={!shown}
          roll={v.throws}
          seat={holder}
          onPress={facing && !c ? () => void roll() : undefined}
          label="Roll"
        />
      </Panel>
      <Controls status={hint} tone={tone} beat={shown ? undefined : beat} height={176}>
        {shown && !result && (
          <Button primary onClick={recap.next}>
            Next round
          </Button>
        )}
        {facing && c?.value !== r.MEYER && (
          <RollButton onClick={() => void roll()} primary={!!c || !auto}>
            Roll
          </RollButton>
        )}
        {facing && c && (
          <Button primary={c.value === r.MEYER} onClick={lift} aria-keyshortcuts="L">
            Lift cup
          </Button>
        )}
        {facing && c && c.value !== r.MEYER && (
          <Button onClick={pass} aria-keyshortcuts="P">
            Pass unseen
          </Button>
        )}
        {claiming && group && (
          <div className="m-pick">
            <Choice
              label="Kind of roll"
              value={group.id}
              options={groups.map((g) => ({ value: g.id, label: g.label }))}
              onChange={(id) => {
                const g = GROUPS.find((x) => x.id === id)!;
                setDraft(
                  known !== null && g.has(known) && open.includes(known)
                    ? known
                    : open.find(g.has)!,
                );
              }}
            />
            <Choice label="Claim" value={pick} options={inGroup} onChange={setDraft} />
            <Button primary onClick={claim}>
              Claim {r.nameOf(pick)}
            </Button>
          </div>
        )}
      </Controls>
      <DiceFoot auto>
        <DiceRanking ranks={GUIDE.map((g) => ({ ...g, now: !!c && groupOf(c.value).id === g.id }))}>
          Read the higher die first. A claim holds if the dice are at least that high.
        </DiceRanking>
      </DiceFoot>
    </Board>
  );
}
