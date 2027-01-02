import { useState } from 'react';
import {
  type Beat,
  Board,
  Button,
  type Cell,
  Controls,
  Council,
  countVotes,
  defineGame,
  discussionSetting,
  Figure,
  type FigureName,
  Grid,
  Meter,
  Private,
  puzzleBank,
  type Random,
  Reference,
  RoleHeader,
  Roster,
  type RosterSeat,
  recordSetting,
  SIDE_WINS,
  type Stance,
  Steady,
  Talk,
  useBeat,
  useCover,
  useDraft,
  useKeys,
  usePace,
  useRecord,
  useSend,
  useStanceBeat,
  useStanceWords,
  useTable,
  type ViewProps,
  VoteHistory,
  type VoteRound,
} from 'zolvery';
import { choose } from './bot';
import { isleOf, mirror } from './island';
import bank from './maps.txt';
import {
  type Assault,
  end,
  FORTS,
  join,
  type Launch,
  launch,
  type Role,
  repulsed,
  SCOUT,
  setup,
  speak,
  type Table,
  tableFor,
  taken,
  turn,
  view,
  vote,
} from './rules';
import './style.css';

/**
 * Islands written a row at a time from the north, `.` for land and `~` for
 * water. Each tested close to the usual balance in bot play
 * (`pnpm puzzles crooked-front`).
 */
export const COASTS = puzzleBank(bank);

/** The coast of an island for a new war. */
function pickCoast(random: Random): string {
  const coast = COASTS.pick('medium', random);
  return random.next() < 0.5 ? mirror(coast) : coast;
}

export const game = defineGame({
  name: 'Crooked Front',
  description:
    'Lead paired assaults across an island of hidden forts while traitors in your ranks try to stop the advance.',
  seats: [4, 6],
  settings: {
    talk: discussionSetting(),
    record: recordSetting('Show past assaults during play'),
  },
  setup: ({ seats, settings, random }) => setup(seats, settings, random, pickCoast(random)),
  turn,
  moves: {
    launch: (s, order: Launch, { seat }) => launch(s, seat, order),
    join: (s, betray: boolean, { seat }) => join(s, seat, betray),
    speak: (s, said: { stance?: Stance | null }, { seat }) => speak(s, seat, said),
    vote: (s, target: number, { seat }) => vote(s, seat, target),
  },
  view,
  end,
  bot: (v, { seat, strength, random }) => choose(v, seat, strength, random),
  boards: { wins: SIDE_WINS },
});

const ROLE: Record<Role, string> = { warden: 'Warden', raider: 'Raider' };
const ART: Record<Role, FigureName> = { warden: 'shield', raider: 'sword' };
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const inIt = (a: Assault, i: number) => a.seat === i || a.ally === i;
const HEX = 'M50 4l40 23v46l-40 23-40-23V27z';

/** Fields held, along a bar split into what each stretch means at the end. */
function Track({ held, t }: { held: number; t: Table }) {
  const zones = [
    {
      id: 'raiders',
      from: 0,
      to: t.foothold - 1,
      span: `0–${t.foothold - 1}`,
      text: 'Raiders win',
    },
    {
      id: 'vote',
      from: t.foothold,
      to: t.conquest - 1,
      span: `${t.foothold}–${t.conquest - 1}`,
      text: 'Vote decides',
    },
    {
      id: 'wardens',
      from: t.conquest,
      to: t.conquest,
      span: `${t.conquest}+`,
      text: 'Wardens win',
    },
  ];
  return (
    <div className="cf-track">
      <p className="cf-count">
        <b>{held}</b> <span>{held === 1 ? 'field taken' : 'fields taken'}</span>
      </p>
      <div className="cf-zones">
        {zones.map((z) => {
          const start = Math.max(1, z.from);
          return (
            <div
              key={z.id}
              className="cf-zone"
              data-here={(held >= z.from && (held <= z.to || z.id === 'wardens')) || undefined}
              style={{ flexGrow: Math.max(2, z.to - start + 1) }}
            >
              <Meter
                bar
                hideLabel
                tone="accent"
                label={`${z.text} at ${z.span}`}
                value={held - start + 1}
                max={z.to - start + 1}
              />
              <span className="cf-zone-name">
                <b>{z.span}</b> {z.text}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

interface Draft {
  cell: number | null;
  who: number | null;
  stance: Stance | null;
}
const BLANK: Draft = { cell: null, who: null, stance: null };

export default function View({
  state: v,
  me,
  result,
  move,
  myTurn,
  turn: now,
}: ViewProps<typeof game>) {
  const table = useTable();
  const cover = useCover();
  const record = useRecord();
  const words = useStanceWords();
  const [error, setError] = useState('');
  const send = useSend((o) => setError(o.ok ? '' : o.reason));
  const pace = usePace(v.assaults, 0, 600, true);
  const stanceBeat = useStanceBeat();
  const [d, setD] = useDraft(BLANK, `${v.phase}:${v.assaults.length}:${v.turn}`);
  const set = (next: Partial<Draft>) => setD({ ...d, ...next });
  useKeys((key) => {
    if (key === 'Escape') set({ cell: null, who: null });
  });

  const t = tableFor(v.seats);
  const { hex, isShore, canAttack, cutOff } = isleOf(v.coast);
  const assaults = v.assaults.slice(0, pace.shown);
  const name = (i: number) => (i === me ? 'you' : table.name(i));
  const pair = (a: number, b: number) =>
    b === me ? `You and ${table.name(a)}` : `${table.name(a)} and ${table.name(b)}`;
  const told = (a: Assault) => {
    const who = pair(a.seat, a.ally);
    if (!a.won) return `${who} were driven back.`;
    return a.cut.length
      ? `${who} took a field and cut off ${a.cut.length} more.`
      : `${who} took a field.`;
  };

  const beat = useBeat(v, (a, b) => {
    const out: Beat[] = [];
    if (b.phase === 'join' && a.phase !== 'join' && b.turn !== me)
      out.push({
        by: b.turn,
        at: b.ally,
        text: `${table.say(b.turn, 'ask', 'asks')} ${name(b.ally)} to join an assault.`,
        detail:
          b.ally === me
            ? 'You would attack the marked field together.'
            : 'They would attack the marked field together.',
        mark: 'Leads',
        hit: 'Joins',
      });
    if (b.assaults.length > a.assaults.length) {
      const x = b.assaults[b.assaults.length - 1];
      const got = taken(b.land);
      const ended = b.phase !== 'lead';
      out.push({
        by: x.seat,
        at: x.ally,
        text: told(x),
        detail: b.tried
          ? `${plural(got, 'field')} taken. A vote will decide the war.`
          : x.won
            ? `The wardens hold ${plural(got, 'field')}.`
            : 'A hidden fort, or a betrayal?',
        mark: x.won ? 'Won' : 'Failed',
        hit: x.won ? 'Won' : 'Failed',
        tone: x.won ? 'good' : 'bad',
        long: ended,
      });
    }
    if (a.phase === 'talk' && a.turn !== me && (b.phase !== 'talk' || b.turn !== a.turn))
      out.push(stanceBeat(a.turn, b.said[a.turn]));
    if (a.phase === 'vote' && b.phase === 'over')
      out.push({
        at: b.named,
        text: b.named.length
          ? `The vote named ${b.named.map(name).join(' and ')}.`
          : 'The vote was tied.',
        detail: b.winner === 'warden' ? 'A raider is caught.' : 'The raiders escaped.',
        hit: 'Named',
        tone: b.winner === 'warden' ? 'good' : 'bad',
        long: true,
      });
    return out;
  });
  const busy = pace.busy || beat.busy;

  const over = !!result && !busy;
  const phase = pace.busy
    ? 'lead'
    : beat.busy && v.phase === 'over'
      ? v.tried
        ? 'vote'
        : 'lead'
      : v.phase;
  const war = (phase === 'lead' || phase === 'join') && !over;
  const trial = (phase === 'talk' || phase === 'vote') && !over;
  const active = myTurn && !result && !busy && me !== null;
  const role = me === null ? null : v.roles[me];
  const open = over || (cover.open && !result);
  const full = record && !(result && busy);
  const raider = role === 'raider';

  let land = v.land;
  if (pace.busy) {
    land = hex.fill((c) => (isShore(c) ? 1 : 0));
    for (const a of assaults) if (a.won) for (const c of [a.cell, ...a.cut]) land[c] = 1;
  }
  const held = taken(land);
  const fails = repulsed(assaults);
  const last: Assault | undefined = assaults[assaults.length - 1];
  const leader = pace.busy ? (pace.next ?? v.turn) : v.turn;
  const leading = active && phase === 'lead';
  const joining = active && phase === 'join';
  const target = leading ? d.cell : phase === 'join' && !over ? v.target : null;
  const cuts = target === null ? [] : cutOff(land, target);
  const focus = war ? null : (d.who ?? (phase === 'talk' ? (d.stance?.target ?? null) : null));

  const list = (seats: number[]) => seats.map((i) => table.name(i)).join(' and ');
  const traitors = t.raiders === 1 ? 'the raider' : 'a raider';

  const go = (betray: boolean, cell = d.cell!, ally = d.who!) =>
    send(() => move('launch', betray ? { cell, ally, betray } : { cell, ally }));
  const plotting = raider && open;
  // Choosing both a field and an ally starts the assault, unless a raider has orders to give.
  const aim = (cell: number | null, who: number | null) => {
    set({ cell, who: cell === null ? null : who });
    if (cell !== null && who !== null && !plotting) go(false, cell, who);
  };
  const press = (c: number) => {
    if (leading && canAttack(land, c)) aim(d.cell === c ? null : c, d.who);
  };

  const cell = (c: number): Cell => {
    const mine = land[c] === 1;
    if (isShore(c))
      return {
        tone: 'accent',
        label: 'Shore, held by the wardens',
        content: <span className="cf-camp" />,
        piece: false,
        disabled: true,
        className: 'cf-held',
      };
    const here = assaults.filter((a) => a.cell === c);
    const won = here.some((a) => a.won);
    const lost = fails[c];
    const known = open && !won && (over || !mine) ? v.forts[c] : null;
    // A raider sees the whole island, so only its forts are marked.
    const secret = !over && known !== null && (known || !raider);
    const fort = known === true;
    const clear = secret && !fort;
    const chosen = target === c;
    const can = leading && canAttack(land, c);
    const lied = (over || open) && here.some((a) => a.betrayed.length);
    const lit = focus !== null && here.some((a) => inIt(a, focus));
    const latest = war && !chosen && last?.cell === c;

    let art: FigureName | null = null;
    if (fort) art = 'tower';
    else if (chosen) art = 'sword';
    else if (mine) art = 'flag';
    else if (lost) art = 'cross';
    else if (clear) art = 'check';

    const label = [
      `Field ${hex.name(c).toUpperCase()}`,
      mine ? 'held by wardens' : 'held by raiders',
    ];
    if (fort) label.push(over ? 'fort' : 'hidden fort');
    if (clear) label.push('scouted clear');
    if (lost) label.push(`${plural(lost, 'assault')} failed here`);
    if (lied) label.push(over ? 'betrayed' : 'you betrayed it');
    if (cuts.includes(c)) label.push('would be cut off');
    if (lit) label.push(`${table.name(focus!)} fought here`);

    return {
      tone: mine ? 'accent' : undefined,
      selected: can ? chosen : chosen || undefined,
      mark: can && !chosen && !art ? 'dot' : undefined,
      disabled: leading ? !can : war && !canAttack(land, c),
      dim: focus !== null && !lit,
      label: label.join(', '),
      className: mine ? 'cf-held' : 'cf-wild',
      piece: art && !chosen ? art : false,
      won: over && mine && v.winner === 'warden',
      content: (
        <span className="cf-in">
          {(secret || lit || latest || cuts.includes(c)) && (
            <svg
              className="cf-ring"
              data-kind={lit || latest ? 'lit' : cuts.includes(c) ? 'cut' : 'secret'}
              viewBox="0 0 100 100"
              aria-hidden="true"
            >
              <path d={HEX} />
            </svg>
          )}
          {art && (
            <Figure
              name={art}
              className={`cf-art cf-${art}`}
              color={art === 'cross' ? 'var(--z-ink)' : 'var(--z-paper)'}
            />
          )}
          {lost > 0 && art !== 'cross' && (
            <b className="cf-fails" aria-hidden="true">
              {lost > 1 ? `×${lost}` : '×'}
            </b>
          )}
          {lost > 1 && art === 'cross' && (
            <b className="cf-fails" aria-hidden="true">
              {lost}
            </b>
          )}
          {lied && <i className="cf-lied" data-secret={!over || undefined} aria-hidden="true" />}
          {cuts.includes(c) && !art && (
            <b className="cf-plus" aria-hidden="true">
              +1
            </b>
          )}
        </span>
      ),
    };
  };

  const tally = (i: number) => {
    const all = assaults.filter((a) => inIt(a, i));
    const won = all.filter((a) => a.won).length;
    return all.length ? `${won} won · ${all.length - won} lost` : 'No assaults';
  };

  const seat = (i: number): RosterSeat => {
    const known = v.roles[i];
    const base: RosterSeat = { color: 'light' };
    if (over) {
      const n = countVotes(v.votes, i);
      const lies = assaults.filter((a) => a.betrayed.includes(i)).length;
      return {
        ...base,
        color: known === 'raider' ? 'dark' : 'light',
        role: known ? ROLE[known] : undefined,
        id: known ?? undefined,
        note: known === 'raider' ? (lies ? `Betrayed ${lies}` : 'Never betrayed') : tally(i),
        mark: n ? plural(n, 'vote') : undefined,
        won: !!v.winner && !!result?.winners.includes(i),
      };
    }
    base.secret = open && i !== me && known === 'raider' ? 'Raider' : undefined;
    if (war) {
      const shown = !pace.busy || pace.next !== null;
      const fought = last && inIt(last, i) && phase === 'lead' && !(shown && leader === i);
      return {
        ...base,
        now: shown && leader === i && !leading && leader !== me,
        team: phase === 'join' && (i === v.turn || i === v.ally),
        mark:
          shown && leader === i ? 'Leads' : phase === 'join' && i === v.ally ? 'Joins' : undefined,
        note: fought ? (last.won ? 'Won last' : 'Lost last') : full ? tally(i) : undefined,
      };
    }
    const st = v.said[i];
    return {
      ...base,
      role: st ? words(st) : undefined,
      note: tally(i),
      now: phase === 'talk' && v.turn === i,
      done: phase === 'vote' && v.acted[i] && 'voted',
    };
  };

  let title = `Assault ${Math.min(assaults.length + 1, t.turns)} of ${t.turns}`;
  let news = last
    ? told(last)
    : t.raiders === 1
      ? 'One of you is secretly a raider.'
      : `${t.raiders} of you are secretly raiders.`;
  if (trial) {
    title = phase === 'talk' ? 'Discussion' : 'Final vote';
    const stakes = `Catch ${traitors} and the wardens win. Miss and the raiders win.`;
    news = phase === 'talk' && last && !v.acted.some(Boolean) ? `${told(last)} ${stakes}` : stakes;
  }
  if (over) {
    const hid = v.roles.flatMap((r, i) => (r === 'raider' ? [i] : []));
    if (!v.winner) {
      title = 'Game over';
      news = 'The war stopped early.';
    } else {
      title = me === null ? 'All revealed' : result!.winners.includes(me) ? 'You win' : 'You lose';
      if (v.tried) {
        const caught = v.named.some((i) => v.roles[i] === 'raider');
        const who = !v.named.length
          ? 'The vote was tied.'
          : v.named.length === 1
            ? `The vote named ${name(v.named[0])}, ${caught ? 'a raider' : 'a warden'}.`
            : `The vote tied between ${v.named.map(name).join(' and ')}${caught ? ', catching a raider' : ', both wardens'}.`;
        news = `${who} The ${caught ? 'wardens' : 'raiders'} win.`;
      } else {
        const was = hid.length
          ? ` ${list(hid)} ${hid.length > 1 || hid[0] === me ? 'were' : 'was'} ${hid.length > 1 ? 'the raiders' : 'the raider'}.`
          : '';
        news =
          v.winner === 'warden'
            ? `The wardens conquered ${held} fields.${was}`
            : `The wardens took only ${plural(held, 'field')}, short of the ${t.foothold} they needed.${was}`;
      }
    }
  }

  const gain = 1 + cuts.length;
  let prompt = '';
  if (war) {
    if (leading) {
      const what = `take ${plural(gain, 'field')}`;
      if (d.cell === null) prompt = 'Choose a field to attack.';
      else if (d.who === null)
        prompt = plotting
          ? 'Choose an ally to attack with you.'
          : `Choose an ally to attack now for ${plural(gain, 'field')}.`;
      else prompt = `Attack with ${name(d.who)} to ${what}?`;
    } else if (joining) prompt = `${table.name(v.turn)} asks you to join this assault.`;
    else if (phase === 'join')
      prompt = `${table.name(v.ally)} is joining ${v.turn === me ? 'your' : table.whose(v.turn)} assault…`;
    else if (pace.busy && pace.next === null && (v.phase !== 'lead' || result))
      prompt = 'The last assault is over.';
    else prompt = `${table.say(leader, 'are', 'is')} planning an assault…`;
  } else if (phase === 'talk') {
    if (!active) prompt = `${table.name(v.turn)} is speaking…`;
    else if (d.who !== null) prompt = `What do you make of ${name(d.who)}?`;
    else prompt = d.stance ? 'Ready to say it?' : 'Pick a player to speak about, or stay quiet.';
  } else if (active)
    prompt = d.who === null ? `Who is ${traitors}?` : `Vote that ${name(d.who)} is ${traitors}?`;
  else prompt = `Waiting for ${plural(now.length, 'player')}…`;

  const ballot = phase === 'vote' && me !== null ? v.votes[me] : null;
  const mates = v.roles.flatMap((r, i) => (r === 'raider' && i !== me ? [i] : []));
  const secret =
    ballot !== null
      ? `You voted for ${name(ballot)}.`
      : raider
        ? mates.length
          ? `${list(mates)} is with you. You see every fort.`
          : 'You see every fort and may betray assaults.'
        : role
          ? `You scouted ${SCOUT[0]} forts and ${SCOUT[1]} clear field.`
          : undefined;
  const goal =
    role === 'warden'
      ? `Win by taking ${t.foothold} fields and catching ${traitors} in the final vote, or by taking ${t.conquest}.`
      : `Win by holding the wardens under ${t.foothold} fields, or by escaping the final vote.`;

  // Tall islands shrink to the height of six rows.
  const tall = hex.row(hex.size - 1) - hex.row(0) + 1;
  const map = (
    <div className="cf-map">
      <Track held={held} t={t} />
      <Grid
        hex={hex}
        look="raised"
        maxCell={Math.min(84, Math.round(504 / tall))}
        motion="place"
        label="Island"
        className="cf-grid"
        cell={cell}
        onCell={war ? press : undefined}
      />
    </div>
  );

  const pickable = (leading && d.cell !== null) || trial || over;
  const roster = (
    <Roster
      seat={seat}
      beat={beat}
      picked={d.who}
      onPick={
        pickable
          ? (i) => {
              const who = d.who === i ? null : i;
              if (leading) aim(d.cell, who);
              else set({ who });
            }
          : undefined
      }
      canPick={(i) => !(active && i === me)}
    />
  );

  const header = (
    <RoleHeader
      title={title}
      prompt={prompt}
      error={error || null}
      held={busy}
      beat={beat}
      active={active}
      news={news}
      secret={secret}
      goal={role ? goal : undefined}
      role={role ? ROLE[role] : null}
      art={role ? <Figure name={ART[role]} color="var(--z-paper)" /> : undefined}
      tone={raider ? 'bad' : undefined}
      cover={cover}
    />
  );

  const orders = (act: (betray: boolean) => void, ready = true) =>
    plotting ? (
      <Private label="Your secret order" className="cf-orders">
        <div className="cf-row">
          <Button disabled={!ready} onClick={() => act(false)}>
            Fight
          </Button>
          <Button disabled={!ready} onClick={() => act(true)}>
            Betray
          </Button>
        </div>
      </Private>
    ) : (
      <Button primary disabled={!ready} onClick={() => act(false)}>
        Fight
      </Button>
    );

  const history: VoteRound[] = full
    ? assaults.map((a, k) => {
        const fort = open && v.forts[a.cell];
        const what = a.won
          ? `took ${plural(1 + a.cut.length, 'field')}`
          : a.betrayed.length && open
            ? 'betrayed'
            : fort
              ? 'hit a fort'
              : 'failed';
        return {
          title: k + 1,
          cells: v.roles.map((_, i) =>
            !inIt(a, i)
              ? null
              : open && a.betrayed.includes(i)
                ? { show: '×', label: `${i === a.seat ? 'led and ' : ''}betrayed`, tone: 'bad' }
                : i === a.seat
                  ? { show: 'L', label: 'led' }
                  : { show: '•', label: 'joined' },
          ),
          outcome: {
            tone: a.won ? 'accent' : 'soft',
            text: what,
            art: a.won ? 'flag' : fort && !a.betrayed.length ? 'tower' : 'cross',
          },
          label: `${pair(a.seat, a.ally)}: ${what}`,
        };
      })
    : [];
  const log = full && (
    <VoteHistory
      rounds={history}
      most={over ? 12 : 6}
      title="L led · • joined · × betrayed"
      empty="Each assault will show here."
      total="Result"
    />
  );

  const help = (
    <Reference title="How it works">
      <ul className="cf-help">
        <li>
          <Figure name="flag" size={20} color="var(--z-accent)" />
          <span>
            Two players attack a field on the border. If both fight and no fort stands there, the
            wardens take it.
          </span>
        </li>
        <li>
          <Figure name="tower" size={20} color="var(--z-paper)" />
          <span>
            {FORTS} hidden forts stop every assault. Only surrounding a fort takes it: any raider
            field with no raider neighbor surrenders.
          </span>
        </li>
        <li>
          <Figure name="sword" size={20} color="var(--z-paper)" />
          <span>A raider in an assault may secretly betray it, which looks just like a fort.</span>
        </li>
        <li>
          <Figure name="eye" size={20} color="var(--z-paper)" />
          <span>
            Take {t.conquest} fields and the wardens win at once. With fewer than {t.foothold} after
            the last assault, the raiders win. In between, a vote decides: catching {traitors} wins
            for the wardens.
          </span>
        </li>
      </ul>
    </Reference>
  );

  if (war)
    return (
      <Board accent="sky" width={1000} className="cf">
        <Council
          head={header}
          side={
            <>
              {me !== null && (
                <Steady height={raider ? 108 : 56}>
                  {joining || (leading && (plotting || d.who !== null)) ? (
                    <Controls>
                      {leading
                        ? orders(go, d.who !== null)
                        : orders((b) => send(() => move('join', b)))}
                    </Controls>
                  ) : (
                    <p className="cf-idle" key={`${phase}:${assaults.length}:${leading}`}>
                      <Figure
                        name={
                          phase === 'join' || leading || !last
                            ? 'sword'
                            : last.won
                              ? 'flag'
                              : 'cross'
                        }
                        size={24}
                        color="var(--z-accent)"
                      />
                      {leading
                        ? d.cell === null
                          ? 'Pick a marked field'
                          : 'Pick an ally below'
                        : phase === 'join'
                          ? `${pair(v.turn, v.ally)} are attacking`
                          : last
                            ? `${pair(last.seat, last.ally)}: ${last.won ? `+${1 + last.cut.length}` : 'driven back'}`
                            : 'No assaults yet'}
                    </p>
                  )}
                </Steady>
              )}
              {roster}
              {log}
              {help}
            </>
          }
        >
          {map}
        </Council>
      </Board>
    );

  return (
    <Board accent="sky" width={1000} className="cf">
      <Council
        head={header}
        side={
          <>
            {map}
            {!over && help}
          </>
        }
      >
        {roster}
        {!over && (
          <Controls height={me !== null ? 64 : undefined}>
            {!active ? null : phase === 'talk' ? (
              <Talk
                about={d.who}
                stance={d.stance}
                onStance={(stance) => set({ stance, who: null })}
                said={d.stance ? `I ${d.stance.kind} ${table.name(d.stance.target)}.` : ''}
                onSay={(some) => send(() => move('speak', some ? { stance: d.stance } : {}))}
                onClear={() => setD(BLANK)}
              />
            ) : (
              <Button
                primary
                disabled={d.who === null}
                onClick={() => send(() => move('vote', d.who!))}
              >
                {d.who === null ? 'Pick a player' : `Vote for ${table.name(d.who)}`}
              </Button>
            )}
          </Controls>
        )}
        {log}
      </Council>
    </Board>
  );
}
