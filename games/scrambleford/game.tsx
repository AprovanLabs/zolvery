import { type ReactNode, useMemo, useState } from 'react';
import {
  type Beat,
  Beside,
  Board,
  Button,
  type Cell,
  Controls,
  countOf,
  defineGame,
  Grid,
  type Lesson,
  playSound,
  Reference,
  Row,
  type Seat,
  Seats,
  type SoundCue,
  Status,
  seatColor,
  TableBar,
  Tile,
  useBeat,
  useCoach,
  useConfirm,
  useDraft,
  useKeepFocus,
  useKeys,
  useSend,
  useSound,
  useTable,
  type ViewProps,
} from 'zolvery';
import { Coin, CraftArt, Critter, Ground, Houses, Raft } from './art';
import { botMove } from './bot';
import {
  alive,
  army,
  type Buy,
  buy,
  CRAFT_IDS,
  CRAFTS,
  cant,
  clash,
  endTurn,
  growCost,
  has,
  held,
  holder,
  income,
  KINDS,
  type Kind,
  LANDS,
  type Land,
  mapOf,
  maxHp,
  type News,
  type Order,
  order,
  outcome,
  type Plan,
  plan,
  room,
  type Shape,
  type State,
  scores,
  start,
  TOP,
  type Town,
  targets,
  townAt,
  UNITS,
  type Unit,
  unitAt,
  walks,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Scrambleford',
  description: 'Claim villages, grow your towns, and outmaneuver rivals on a new map every game.',
  seats: [2, 4],
  settings: {
    map: {
      type: 'choice',
      label: 'Map',
      description: 'One mainland, scattered islands, or open country dotted with lakes.',
      options: [
        { value: 'continent', label: 'Mainland' },
        { value: 'islands', label: 'Islands' },
        { value: 'lakes', label: 'Lakes' },
      ],
      default: 'continent',
    },
    rounds: {
      type: 'choice',
      label: 'Length',
      description: 'The most points after the last round wins.',
      options: [
        { value: '8', label: '8 rounds' },
        { value: '10', label: '10 rounds' },
        { value: '12', label: '12 rounds' },
      ],
      default: '10',
    },
  },
  setup: ({ seats, settings, random }) =>
    start(seats, (settings.map ?? 'continent') as Shape, Number(settings.rounds ?? 10), random),
  turn: (s) => s.turn,
  moves: {
    order: (s, o: Order, { seat }) => order(s, seat, o),
    buy(s, b: Buy, { seat }) {
      buy(s, seat, b);
    },
    end: (s, _, { seat }) => endTurn(s, seat),
    plan: (s, p: Plan, { seat }) => plan(s, seat, p),
  },
  end: outcome,
  bot: (s, { seat, strength, random }) => botMove(s, seat, strength, random),
  boards: {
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

const GROUND: Record<Land, string> = {
  w: '#cfe6f2',
  m: '#eef3dc',
  f: '#d3e4c4',
  h: '#e9dfcf',
};

const ABOUT: Record<Land, string> = {
  w: 'Water. Units cross it one tile a turn.',
  m: 'Meadow. Units cross it freely.',
  f: 'Woods stop any unit that enters.',
  h: 'Hill. Stops units, and they take 1 less damage here.',
};

type Table = ReturnType<typeof useTable>;

function told(e: News, t: Table) {
  const who = (a: string, b: string) => t.say(e.by, a, b);
  const unit = e.kind ? UNITS[e.kind].name.toLowerCase() : 'unit';
  const foe = e.foe ?? 0;
  if (e.took)
    return e.foe === undefined
      ? `${who('claim', 'claims')} a village.`
      : `${who('take', 'takes')} ${t.their(foe)} town.`;
  if (e.holds) return `${who('enter', 'enters')} ${t.their(foe)} town.`;
  switch (e.did) {
    case 'go':
      return `${who('move', 'moves')} ${e.paths && e.paths.length > 1 ? 'ahead' : `a ${unit}`}.`;
    case 'hit':
      return e.felled
        ? `${who('knock out', 'knocks out')} ${t.their(foe)} unit.`
        : `${who('hit', 'hits')} ${t.their(foe)} unit for ${e.n}.`;
    case 'hire':
      return `${who('hire', 'hires')} a ${unit}.`;
    case 'grow':
      return `${who('grow', 'grows')} a town to level ${e.n}.`;
    case 'learn':
      return `${who('learn', 'learns')} ${CRAFTS[e.craft!].name}.`;
    case 'spend':
      return `${who('make', 'makes')} ${e.count} purchases.`;
    default:
      return `${who('end', 'ends')} the turn.`;
  }
}

function soundOf(e: News | null): SoundCue | null {
  if (!e) return null;
  if (e.won) return 'chime';
  if (e.took) return 'collect';
  if (e.holds) return 'alert';
  if (e.did === 'hit')
    return e.felled
      ? { sound: 'knockHeavy', delay: e.paths ? 150 : 0 }
      : { sound: e.kind === 'slinger' ? 'tok' : 'clack', delay: e.paths ? 150 : 0 };
  if (e.did === 'grow') return 'stack';
  if (e.did === 'hire') return 'coin';
  if (e.did === 'learn') return 'page';
  if (e.did === 'spend') return 'coins';
  return null;
}

interface Moment {
  round: number;
  live: boolean;
  picked: boolean;
  moved: boolean;
  canGrow: boolean;
  canHire: boolean;
  canHit: boolean;
  siege: boolean;
  holding: boolean;
}

const LESSONS: Lesson<Moment>[] = [
  {
    id: 'siege',
    when: (m) => m.live && m.siege && !m.picked,
    text: 'A rival is in your town! Knock them out before their next turn.',
  },
  {
    id: 'holding',
    when: (m) => m.live && m.holding && !m.picked,
    text: 'Stay in that town until your next turn to take it.',
  },
  {
    id: 'pick',
    when: (m) => m.live && !m.picked && !m.moved,
    done: (m) => m.moved || m.round > 1,
    text: 'Tap your guard to move it.',
  },
  {
    id: 'go',
    when: (m) => m.live && m.picked && !m.moved,
    done: (m) => m.moved || m.round > 1,
    text: 'Head for a grey village. Walking in claims it.',
  },
  {
    id: 'spend',
    when: (m) => m.live && !m.picked && m.moved && (m.canHire || m.canGrow),
    done: (m) => m.round > 1,
    text: 'Spend coins to grow a town or hire help, then end your turn.',
  },
  {
    id: 'goal',
    when: (m) => m.live && !m.picked && m.round === 2,
    done: (m) => m.round > 2,
    text: 'Each town level is 1 point and 1 coin a turn.',
  },
  {
    id: 'hit',
    when: (m) => m.live && m.canHit,
    text: 'Tap a ringed rival to attack.',
  },
];

const stats = (s: State, u: { seat: Seat; kind: Kind; hp?: number }) => {
  const k = UNITS[u.kind];
  const hp = u.hp === undefined ? `${maxHp(s, u)}` : `${u.hp}/${maxHp(s, u)}`;
  return `${hp} health, hits ${k.hit}, moves ${k.move}${k.range > 1 ? `, range ${k.range}` : ''}`;
};

type Offer = 'grow' | Kind | (typeof CRAFT_IDS)[number];

export default function View({ state: s, me, result, move, seq, seats }: ViewProps<typeof game>) {
  const table = useTable();
  const { g } = mapOf(s.size);
  const over = !!result || s.over;
  const mine = (seat: Seat) => !!seats[seat]?.local;
  const coast = useMemo(() => g.cells.map((i) => (s.land[i] === 'w' ? 0 : 1)), [g, s.land]);

  useSound(seq, (was, now) => (now > was ? soundOf(s.news) : null));
  const beat = useBeat<State>(s, (was, now) => {
    const e = now.news;
    if (!e || now.over) return null;
    const out: Beat[] = [];
    const own = mine(e.by) && !table.shared;
    if (!own && e.did !== 'end') {
      const hurts = e.foe !== undefined && mine(e.foe) && !table.shared;
      out.push({
        by: e.by,
        at: e.foe,
        text: told(e, table),
        tone: hurts && (e.holds || e.felled) ? 'bad' : undefined,
        sound: false,
        hold: false,
      });
    }
    if (e.won) {
      const lost = e.won.map((i) => townAt(was, i)!.owner);
      const gone = lost.find((x) => !alive(now, x));
      const hurts = !table.shared && lost.some(mine);
      out.push({
        by: now.turn,
        at: lost,
        text: `${table.say(now.turn, 'take', 'takes')} ${e.won.length > 1 ? `${e.won.length} towns` : `${table.their(lost[0])} town`}.`,
        detail: gone === undefined ? undefined : `${table.say(gone, 'are', 'is')} out.`,
        tone: hurts ? 'bad' : mine(now.turn) && !table.shared ? 'good' : undefined,
        sound: false,
        hold: false,
      });
    }
    return out;
  });

  const live = table.active && me !== null && !over;
  const [error, setError] = useDraft('');
  const send = useSend((o) => setError(o.ok ? '' : o.reason));
  useKeepFocus(live && seq);

  const seat = live ? me! : table.shared ? s.turn : table.bottom;
  const turnKey = `${s.round}:${s.turn}`;
  const [picked, setPicked] = useDraft<number | null>(null, turnKey);
  const [home, setHome] = useDraft<number | null>(null, turnKey);
  const [look, setLook] = useDraft<number | null>(null);
  const [aim, setAim] = useState<number | null>(null);
  const [hover, setHover] = useState<Offer | null>(null);
  const [shop, setShop] = useState<'town' | 'crafts'>('town');

  const side = s.sides[seat];
  const band = s.units.filter((u) => u.seat === seat);
  const towns = s.towns.filter((t) => t.owner === seat);
  const canAct = (u: Unit) =>
    u.did < 2 && (targets(s, u).length > 0 || (!u.did && walks(s, u).reached.length > 0));
  const ready = live ? band.filter(canAct) : [];
  const chosen = ready.find((u) => u.id === picked);
  const way = chosen ? walks(s, chosen) : null;
  const foes = chosen ? targets(s, chosen) : [];

  // The shop serves the chosen town, or else whichever suits each purchase.
  const fixed = towns.find((t) => t.at === home);
  const open = towns.filter((t) => !holder(s, t));
  const growAt =
    fixed ?? open.filter((t) => t.level < TOP).sort((a, b) => a.level - b.level)[0] ?? towns[0];
  const hireAt = fixed ?? open.find((t) => !unitAt(s, t.at)) ?? towns[0];

  const buyOf = (o: Offer): Buy =>
    o === 'grow'
      ? { grow: growAt?.at ?? -1 }
      : o in CRAFTS
        ? { learn: o as (typeof CRAFT_IDS)[number] }
        : { hire: o as Kind, at: hireAt?.at ?? -1 };
  const why = (o: Offer) => cant(s, seat, buyOf(o));
  const purchase = useConfirm<Offer>((o) => {
    const b = buyOf(o);
    setHover(null);
    if ('hire' in b) setHome(null);
    send(() => move('buy', b));
  });
  const offer = (o: Offer) => {
    if (!live) return;
    const no = why(o);
    if (no) {
      purchase.clear();
      playSound('nope', { force: 0.5 });
      setError(`${no}.`);
      return;
    }
    setError('');
    purchase.press(o);
  };

  const press = (i: number) => {
    setError('');
    purchase.clear();
    const u = unitAt(s, i);
    const t = townAt(s, i);
    if (live && chosen) {
      if (foes.some((f) => f.at === i)) {
        setPicked(null);
        return send(() => move('order', { from: chosen.at, hit: i }));
      }
      if (way!.steps[i] > 0) {
        setHome(null);
        return send(() => move('order', { from: chosen.at, to: i }));
      }
    }
    if (live && t?.owner === seat) {
      setHome(t.at);
      setShop('town');
    }
    if (live && u && ready.includes(u)) {
      if (t?.owner !== seat) setHome(null);
      setPicked(u === chosen ? null : u.id);
      if (u !== chosen) playSound('tap', { force: 0.5 });
      setLook(null);
      return;
    }
    setPicked(null);
    setLook(look === i ? null : i);
  };

  const finish = () => live && send(() => move('end'));
  useKeys(
    live
      ? (k, e) => {
          if (e.repeat) return;
          if (k === 'e' || k === 'E') finish();
          else if (k === 'Escape' && (chosen || fixed)) {
            setPicked(null);
            setHome(null);
          } else if ((k === 'n' || k === 'N') && ready.length) {
            const at = chosen ? ready.indexOf(chosen) : -1;
            setPicked(ready[(at + 1) % ready.length].id);
          } else return;
          return true;
        }
      : undefined,
  );

  const siege = towns.some((t) => holder(s, t));
  const holding = band.some((u) => {
    const t = townAt(s, u.at);
    return t && t.owner !== seat;
  });
  const coach = useCoach(
    LESSONS,
    {
      round: s.round,
      live,
      picked: !!chosen,
      moved: band.some((u) => u.did > 0),
      canGrow: live && !why('grow'),
      canHire: live && !why('guard'),
      canHit: foes.length > 0,
      siege,
      holding,
    },
    over,
  );

  const e = s.news;
  const fresh = new Set<number>(e?.won ?? []);
  if (e && e.at >= 0 && !e.paths) fresh.add(e.at);
  for (const p of e?.paths ?? []) {
    fresh.add(p[0]);
    fresh.add(p[p.length - 1]);
  }
  if (e?.did === 'hit') fresh.add(e.at);

  const cell = (i: number): Cell => {
    const land = s.land[i] as Land;
    const t = townAt(s, i);
    const u = unitAt(s, i);
    const go = !!way && way.steps[i] > 0;
    const hit = foes.some((f) => f.at === i);
    const prize = go && !!t && t.owner !== seat;
    const besieged = !!t && !!u && t.owner !== u.seat;
    const spent = !!u && live && u.seat === seat && !ready.includes(u);
    const said: string[] = [];
    if (t)
      said.push(t.owner < 0 ? 'Free village' : `${table.whose(t.owner)} town, level ${t.level}`);
    else said.push(LANDS[land]);
    if (u) said.push(`${table.whose(u.seat)} ${UNITS[u.kind].name}, ${u.hp} health`);
    if (besieged) said.push('under siege');
    if (spent) said.push('done');
    if (go) said.push(prize ? 'claim' : 'move here');
    if (hit) said.push('attack');
    said.push(g.name(i));
    const shopHere = live && towns.length > 1 && fixed?.at === i;
    return {
      label: said.join(', '),
      color:
        t && t.owner >= 0 ? `color-mix(in srgb, ${seatColor(t.owner)} 55%, white)` : GROUND[land],
      selected: chosen?.at === i,
      tone: prize ? 'hold' : hit ? 'bad' : undefined,
      mark: hit ? 'ring' : go && !prize ? 'dot' : undefined,
      piece: u ? `u${u.id}` : false,
      count: u ? 1 : undefined,
      won: over && !!u && !!result?.winners.includes(u.seat),
      className:
        [
          !chosen && !over && fresh.has(i) && 'sf-fresh',
          shopHere && 'sf-shop',
          look === i && 'sf-look',
          besieged && 'sf-siege',
          u && ready.includes(u) && 'sf-ready',
          go && 'sf-go',
        ]
          .filter(Boolean)
          .join(' ') || undefined,
      content: (
        <span className="sf-in" data-both={(t && u) || undefined}>
          {t ? (
            <>
              <Houses level={t.level} owner={t.owner} />
              {t.owner >= 0 && <b className="sf-level">{t.level}</b>}
            </>
          ) : (
            !u && <Ground land={land} at={i} />
          )}
          {u && (
            <span className="sf-unit" data-piece={`u${u.id}`} data-spent={spent || undefined}>
              {land === 'w' && <Raft />}
              <Critter kind={u.kind} seat={u.seat} />
              <b data-hurt={u.hp < maxHp(s, u) || undefined}>{u.hp}</b>
            </span>
          )}
        </span>
      ),
    };
  };

  const describe = (i: number) => {
    const t = townAt(s, i);
    const u = unitAt(s, i);
    const town = (t: Town) =>
      t.owner < 0
        ? 'Free village. Walk in to claim it.'
        : `${table.whose(t.owner)} town: ${countOf(t.level, 'point')}, ${countOf(t.level, 'coin')} a turn.`;
    if (u) {
      const name = `${table.whose(u.seat)} ${UNITS[u.kind].name.toLowerCase()}`;
      if (t && t.owner !== u.seat)
        return s.round === s.rounds
          ? `${name} is in this town, too late to take it.`
          : `${name} takes this town next turn unless knocked out.`;
      return `${name}: ${stats(s, u)}.`;
    }
    return t ? town(t) : ABOUT[s.land[i] as Land];
  };

  const offerText = (o: Offer) => {
    if (o === 'grow') return `Grow a town to level ${growAt.level + 1}: +1 point, +1 coin a turn.`;
    if (o in CRAFTS) return CRAFTS[o as (typeof CRAFT_IDS)[number]].long;
    return `${UNITS[o as Kind].name}: ${stats(s, { seat, kind: o as Kind })}.`;
  };
  let hint = '';
  let busy = false;
  const aimed = live && chosen && aim !== null ? aim : null;
  if (over) {
    hint =
      result?.forfeit !== undefined
        ? 'The match ended early.'
        : (result?.label ?? outcome(s)?.label ?? '');
  } else if (!alive(s, seat) && !table.shared) hint = 'Your last town fell. Watch how it ends.';
  else if (!live) hint = e && !mine(e.by) && e.did !== 'end' ? told(e, table) : table.waiting;
  else if (purchase.held) {
    hint = `${offerText(purchase.held)} Tap again to buy.`;
    busy = true;
  } else if (hover && live && !why(hover)) {
    hint = offerText(hover);
    busy = true;
  } else if (chosen) {
    const foe = aimed === null ? undefined : foes.find((f) => f.at === aimed);
    const t = aimed === null ? undefined : townAt(s, aimed);
    if (foe) {
      const c = clash(s, chosen, foe);
      hint = c.fells
        ? 'Knocks it out.'
        : `Deals ${c.dealt}${c.back ? ` and takes ${c.back} back` : ''}.`;
      busy = true;
    } else if (t && t.owner !== seat && way!.steps[t.at] > 0) {
      hint =
        t.owner < 0
          ? 'Claims this village.'
          : s.round === s.rounds
            ? 'Too late to take this town.'
            : 'Hold this town until next turn to take it.';
      busy = true;
    } else if (chosen.did) hint = 'Attack, or choose another unit.';
    else hint = `${UNITS[chosen.kind].name}: ${stats(s, chosen)}.`;
  } else if (look !== null) {
    hint = describe(look);
    busy = true;
  } else if (e?.won && e.by !== seat)
    hint = `${table.say(seat, 'took', 'takes')} ${e.won.length > 1 ? `${e.won.length} towns` : 'a town'}.`;
  else if (siege) hint = 'A rival is in your town! Drive them out.';
  else if (e && e.by === seat && e.did !== 'go') hint = told(e, table);
  else if (e && e.by === seat && (e.took || e.holds)) hint = told(e, table);
  else if (!ready.length) hint = 'End your turn when ready.';
  else if (s.round === s.rounds) hint = 'Last round. Make every point count.';
  else hint = `${table.turnOf(seat)} Choose a unit.`;

  const flip = g.row(s.towns[table.bottom].at) < s.size / 2;
  const playing = seats.some((x) => x.local) && !over;

  const tile = (
    o: Offer,
    name: string,
    cost: number | null,
    art: ReactNode,
    note?: string,
    about?: string,
  ) => {
    const no = why(o);
    const price = cost === null ? note : `${countOf(cost, 'coin')}`;
    return (
      <span
        key={o}
        className="sf-offer"
        data-off={(live && no) || undefined}
        onPointerEnter={(ev) => ev.pointerType === 'mouse' && setHover(o)}
        onPointerLeave={() => setHover(null)}
      >
        <Tile
          disabled={!live}
          selected={purchase.held === o || undefined}
          label={`${name}${about ? ` (${about})` : ''}, ${price}${no && live ? `. ${no}` : ''}`}
          onClick={() => offer(o)}
          caption={
            cost === null ? (
              note
            ) : (
              <span className="sf-price">
                {cost}
                <Coin size={14} />
              </span>
            )
          }
        >
          {art}
          <span>{name}</span>
          {about && <em>{about}</em>}
        </Tile>
      </span>
    );
  };

  const panel = (
    <>
      <Seats
        compact
        beat={beat}
        scores={scores(s)}
        notes={s.sides.map((_, i) => (alive(s, i) ? countOf(held(s, i), 'town') : 'Out'))}
      />
      <Status
        className="sf-hint"
        error={!!error}
        done={over}
        turn={live && !busy && !chosen ? me : null}
        beat={busy || chosen ? undefined : beat}
        coach={busy ? undefined : coach}
      >
        {error || hint}
      </Status>
      {playing && (
        <>
          <TableBar className="sf-bar">
            <span
              className="sf-purse"
              role="img"
              aria-label={`${countOf(side.coins, 'coin')}, ${income(s, seat)} more each turn`}
            >
              <Coin size={22} />
              <b key={side.coins} className="z-bump">
                {side.coins}
              </b>
              <small>+{income(s, seat)}</small>
            </span>
            <span>
              Round {s.round}/{s.rounds}
            </span>
            <span>
              Units {army(s, seat)}/{room(s, seat)}
            </span>
          </TableBar>
          {shop === 'town' ? (
            <Row columns={4} className="sf-tray">
              {tile(
                'grow',
                'Grow',
                growAt && growAt.level < TOP ? growCost(growAt) : null,
                <Houses level={Math.min(TOP, (growAt?.level ?? 1) + 1)} owner={seat} />,
                'Full',
              )}
              {KINDS.map((k) =>
                tile(k, UNITS[k].name, UNITS[k].cost, <Critter kind={k} seat={seat} />),
              )}
            </Row>
          ) : (
            <Row columns={3} className="sf-tray sf-crafts">
              {CRAFT_IDS.map((c) =>
                tile(
                  c,
                  CRAFTS[c].name,
                  has(s, seat, c) ? null : CRAFTS[c].cost,
                  <CraftArt id={c} />,
                  'Learned',
                  CRAFTS[c].about,
                ),
              )}
            </Row>
          )}
          <Controls className="sf-controls">
            <Button
              onClick={() => {
                purchase.clear();
                setError('');
                setHover(null);
                setShop(shop === 'town' ? 'crafts' : 'town');
              }}
            >
              {shop === 'town' ? 'Crafts' : 'Town'}
            </Button>
            <Button primary={live && !ready.length} disabled={!live} onClick={finish}>
              {live ? 'End turn' : alive(s, seat) ? 'Waiting…' : 'Out'}
            </Button>
          </Controls>
        </>
      )}
      {!playing && !over && (
        <TableBar className="sf-bar">
          <span>
            Round {s.round}/{s.rounds}
          </span>
        </TableBar>
      )}
      <Reference title="Field guide">
        <ul className="sf-help">
          {KINDS.map((k) => (
            <li key={k}>
              <Critter kind={k} seat={seat} size={30} />
              <span>
                <b>{UNITS[k].name}</b> · {stats(s, { seat, kind: k })}
              </span>
            </li>
          ))}
          {CRAFT_IDS.map((c) => (
            <li key={c}>
              <CraftArt id={c} size={30} />
              <span>
                <b>{CRAFTS[c].name}</b> · {CRAFTS[c].long}
              </span>
            </li>
          ))}
          {(['f', 'h', 'w'] as Land[]).map((l) => (
            <li key={l}>
              <i className="sf-key" style={{ background: GROUND[l] }}>
                <Ground land={l} at={0} />
              </i>
              <span>{ABOUT[l]}</span>
            </li>
          ))}
        </ul>
      </Reference>
    </>
  );

  return (
    <Board accent="stone" width={1040} className="sf">
      <Beside width={400} side={panel}>
        <Grid
          columns={s.size}
          maxCell={60}
          label="Map"
          className="sf-map"
          regions={coast}
          flip={flip}
          cell={cell}
          paths={e?.paths}
          motion="glide"
          onCell={press}
          onAim={setAim}
        />
      </Beside>
    </Board>
  );
}
