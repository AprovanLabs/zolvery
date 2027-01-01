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
import { Boat, Coin, CraftArt, Critter, Ground, Houses, Mist, Stash, Walls } from './art';
import { botMove } from './bot';
import {
  alive,
  army,
  type Buy,
  buy,
  CRAFT_IDS,
  CRAFTS,
  type Craft,
  cacheAt,
  cant,
  clash,
  endTurn,
  GIFTS,
  type Gift,
  giftsFor,
  growCost,
  has,
  held,
  holder,
  income,
  KINDS,
  type Kind,
  LANDS,
  type Land,
  LOOT_COINS,
  learnable,
  MEET_COINS,
  mapOf,
  maxHp,
  type News,
  type Order,
  order,
  outcome,
  type Plan,
  pace,
  plan,
  points,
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
  look as viewOf,
  walks,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Scrambleford',
  description: 'Explore a hidden map, grow your towns, and outmaneuver rivals in a dozen turns.',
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
        { value: '10', label: '10 rounds' },
        { value: '12', label: '12 rounds' },
        { value: '15', label: '15 rounds' },
      ],
      default: '12',
    },
  },
  setup: ({ seats, settings, random }) =>
    start(seats, (settings.map ?? 'continent') as Shape, Number(settings.rounds ?? 12), random),
  turn: (s) => s.turn,
  moves: {
    order: (s, o: Order, { seat }) => order(s, seat, o),
    buy(s, b: Buy, { seat }) {
      buy(s, seat, b);
    },
    end: (s, _, { seat }) => endTurn(s, seat),
    plan: (s, p: Plan, { seat }) => plan(s, seat, p),
  },
  view: viewOf,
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

const MIST = '#dcdfe6';
const GROUND: Record<Land, string> = {
  w: '#cfe6f2',
  m: '#eef3dc',
  f: '#d3e4c4',
  h: '#e9dfcf',
};

const ABOUT: Record<Land, string> = {
  w: 'Water. Learn Sails to cross it by boat.',
  m: 'Meadow. Units cross it freely.',
  f: 'Woods stop any unit that enters.',
  h: 'Hill. Stops units, shows farther, and blocks 1 damage.',
};

const EDGE: Record<Kind, string> = {
  guard: 'Takes 1 less from riders.',
  slinger: 'Hits from 2 tiles away.',
  rider: 'Hits slingers for 1 more.',
  bruiser: 'Joins when a town reaches level 3.',
};

type Table = ReturnType<typeof useTable>;

function found(e: News) {
  if (e.loot === 'craft' && e.craft) return `Found a stash and learned ${CRAFTS[e.craft].name}.`;
  if (e.loot === 'recruit') return 'Found a stash. A rider joins you.';
  if (e.loot === 'chart') return 'Found an old map and 2 coins.';
  return `Found a stash with ${LOOT_COINS} coins.`;
}

function told(e: News, t: Table, own = false) {
  const who = (a: string, b: string) => t.say(e.by, a, b);
  const unit = e.kind ? UNITS[e.kind].name.toLowerCase() : 'unit';
  const foe = e.foe ?? 0;
  if (e.loot) return own ? found(e) : `${who('open', 'opens')} a stash.`;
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
      if (e.gift === 'statue') return `${who('raise', 'raises')} a statue. +1 point.`;
      return e.gift
        ? `${who('grow', 'grows')} a town and ${own ? 'choose' : 'chooses'} ${GIFTS[e.gift].name}.`
        : `${who('grow', 'grows')} a town to level ${e.n}.`;
    case 'learn':
      return `${who('learn', 'learns')} ${CRAFTS[e.craft!].name}.`;
    case 'spend':
      return e.count
        ? `${who('make', 'makes')} ${e.count} purchases.`
        : `${who('build', 'builds')} up.`;
    default:
      return `${who('end', 'ends')} the turn.`;
  }
}

const MET = `You meet a rival. +${MEET_COINS} coins.`;

function soundOf(e: News | null): SoundCue | null {
  if (!e) return null;
  if (e.won) return 'chime';
  if (e.loot) return 'bonus';
  if (e.took) return 'collect';
  if (e.holds) return 'alert';
  if (e.met !== undefined || e.greet !== undefined) return 'reveal';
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
  canRaise: boolean;
  canHire: boolean;
  canLearn: boolean;
  canHit: boolean;
  village: boolean;
  stash: boolean;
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
    text: (m) =>
      m.village
        ? 'Head for the grey village. Walking in claims it.'
        : 'Walk toward the clouds to explore.',
  },
  {
    id: 'spend',
    when: (m) => m.live && !m.picked && m.moved && (m.canHire || m.canGrow),
    done: (m) => m.round > 1,
    text: 'Spend coins to grow a town or hire help, then end your turn.',
  },
  {
    id: 'explore',
    when: (m) => m.live && m.round >= 2 && !m.canHit,
    done: (m) => m.round > 3,
    text: 'Explore the clouds to find villages, stashes, and rivals.',
  },
  {
    id: 'stash',
    when: (m) => m.live && m.stash,
    text: 'Walk into that stash to open it.',
  },
  {
    id: 'hit',
    when: (m) => m.live && m.canHit,
    text: 'Tap a ringed rival to attack.',
  },
  {
    id: 'crafts',
    when: (m) => m.live && !m.picked && m.round >= 3 && m.canLearn,
    done: (m) => m.round > 5,
    text: 'Open Crafts to unlock riders, slingers, and boats.',
  },
  {
    id: 'statue',
    when: (m) => m.live && !m.picked && m.canRaise,
    text: 'Your towns are fully grown. Spend spare coins on statues for 1 point each.',
  },
  {
    id: 'goal',
    when: (m) => m.live && !m.picked && m.round >= 4,
    done: (m) => m.round > 6,
    text: 'Each town level is 1 point and 1 coin a turn.',
  },
];

const stats = (u: { kind: Kind; hp?: number; padded?: boolean }, move = UNITS[u.kind].move) => {
  const k = UNITS[u.kind];
  const hp = u.hp === undefined ? `${maxHp(u)}` : `${u.hp}/${maxHp(u)}`;
  return `${hp} health, hits ${k.hit}, moves ${move}${k.range > 1 ? `, range ${k.range}` : ''}`;
};

type Offer = 'grow' | Kind | Craft | `gift:${Gift}`;

export default function View({ state: s, me, result, move, seq, seats }: ViewProps<typeof game>) {
  const table = useTable();
  const { g } = mapOf(s.size);
  const over = !!result || s.over;
  const mine = (seat: Seat) => !!seats[seat]?.local;
  const coast = useMemo(
    () => g.cells.map((i) => (s.land[i] === '?' ? 2 : s.land[i] === 'w' ? 0 : 1)),
    [g, s.land],
  );

  useSound(seq, (was, now) => (now > was ? soundOf(s.news) : null));
  const beat = useBeat<State>(s, (was, now) => {
    const e = now.news;
    if (!e || now.over) return null;
    const out: Beat[] = [];
    if (!mine(e.by) && e.did !== 'end') {
      const hurts = e.foe !== undefined && mine(e.foe);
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
      const lost = e.won.map((w) => w.from);
      const gone = lost.find((x) => !alive(now, x));
      out.push({
        by: now.turn,
        at: lost,
        text: `${table.say(now.turn, 'take', 'takes')} ${e.won.length > 1 ? `${e.won.length} towns` : `${table.their(lost[0])} town`}.`,
        detail: gone === undefined ? undefined : `${table.say(gone, 'are', 'is')} out.`,
        tone: lost.some(mine) ? 'bad' : mine(now.turn) ? 'good' : undefined,
        sound: false,
        hold: false,
      });
    } else {
      const gone = now.sides.findIndex((_, i) => alive(was, i) && !alive(now, i));
      if (gone >= 0)
        out.push({
          by: gone,
          text: `${table.say(gone, 'are', 'is')} out.`,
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

  const seat = me ?? table.bottom;
  const playing = me !== null && seats.some((x) => x.local) && !over;
  const turnKey = `${s.round}:${s.turn}`;
  const [picked, setPicked] = useDraft<number | null>(null, turnKey);
  const [home, setHome] = useDraft<number | null>(null, turnKey);
  const [growing, setGrowing] = useDraft<number | null>(null);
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
  const padded = has(s, seat, 'padding');

  // The shop serves the chosen town, or else whichever suits each purchase.
  const fixed = towns.find((t) => t.at === home);
  const open = towns.filter((t) => !holder(s, t));
  const growAt =
    fixed ??
    open.slice().sort((a, b) => a.level - b.level || (a.statues ?? 0) - (b.statues ?? 0))[0] ??
    towns[0];
  const grown = !!growAt && growAt.level >= TOP;
  const hireAt = fixed ?? open.find((t) => !unitAt(s, t.at)) ?? towns[0];
  const rising = live && growing !== null ? townAt(s, growing) : undefined;

  const buyOf = (o: Offer): Buy => {
    if (o === 'grow')
      return { grow: growAt?.at ?? -1, gift: giftsFor((growAt?.level ?? 1) + 1)[0] };
    if (o.startsWith('gift:')) return { grow: growing ?? -1, gift: o.slice(5) as Gift };
    return o in CRAFTS ? { learn: o as Craft } : { hire: o as Kind, at: hireAt?.at ?? -1 };
  };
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
      const needs = o in UNITS ? UNITS[o as Kind].needs : undefined;
      if (needs && !has(s, seat, needs)) {
        setHover(null);
        setShop('crafts');
        setError(`Learn ${CRAFTS[needs].name} to hire ${UNITS[o as Kind].name.toLowerCase()}s.`);
        return;
      }
      playSound('nope', { force: 0.5 });
      setError(`${no}.`);
      return;
    }
    setError('');
    if (o === 'grow' && !grown) {
      purchase.clear();
      setHover(null);
      setPicked(null);
      setLook(null);
      setGrowing(growAt.at);
      return;
    }
    // Choosing a reward is already the second step.
    if (o.startsWith('gift:')) {
      setHover(null);
      return send(() => move('buy', buyOf(o)));
    }
    purchase.press(o);
  };

  const press = (i: number) => {
    setError('');
    purchase.clear();
    setGrowing(null);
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
          else if (k === 'Escape' && (chosen || fixed || rising)) {
            setPicked(null);
            setHome(null);
            setGrowing(null);
          } else if ((k === 'n' || k === 'N') && ready.length) {
            const at = chosen ? ready.indexOf(chosen) : -1;
            setGrowing(null);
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
      canGrow: live && !grown && !why('grow'),
      canRaise: live && grown && !fixed && shop === 'town' && !why('grow'),
      canHire: live && !why('guard'),
      canLearn: live && shop === 'town' && learnable(s, seat).some((c) => !why(c)),
      canHit: foes.length > 0,
      village: s.towns.some((t) => t.owner < 0),
      stash: s.caches.length > 0,
      siege,
      holding,
    },
    over,
  );

  const e = s.news;
  const fresh = new Set<number>((e?.won ?? []).map((w) => w.at));
  if (e && e.at >= 0 && !e.paths) fresh.add(e.at);
  for (const p of e?.paths ?? []) {
    fresh.add(p[0]);
    fresh.add(p[p.length - 1]);
  }
  if (e?.did === 'hit') fresh.add(e.at);

  const cell = (i: number): Cell => {
    if (s.land[i] === '?')
      return {
        label: `Unexplored, ${g.name(i)}`,
        color: MIST,
        piece: false,
        className: look === i ? 'sf-fog sf-look' : 'sf-fog',
        content: (
          <span className="sf-in">
            <Mist at={i} />
          </span>
        ),
      };
    const land = s.land[i] as Land;
    const t = townAt(s, i);
    const u = unitAt(s, i);
    const stash = !!cacheAt(s, i);
    const go = !!way && way.steps[i] > 0;
    const hit = foes.some((f) => f.at === i);
    const prize = go && (stash || (!!t && t.owner !== seat));
    const besieged = !!t && !!u && t.owner !== u.seat;
    const spent = !!u && live && u.seat === seat && !ready.includes(u);
    const said: string[] = [];
    if (t) {
      said.push(t.owner < 0 ? 'Free village' : `${table.whose(t.owner)} town, level ${t.level}`);
      if (t.market) said.push('market');
      if (t.walls) said.push('walls');
      if (t.statues) said.push(countOf(t.statues, 'statue'));
    } else said.push(stash ? 'Stash' : LANDS[land]);
    if (u) said.push(`${table.whose(u.seat)} ${UNITS[u.kind].name}, ${u.hp} health`);
    if (besieged) said.push('under siege');
    if (spent) said.push('done');
    if (go) said.push(stash ? 'open' : prize ? 'claim' : 'move here');
    if (hit) said.push('attack');
    said.push(g.name(i));
    const shopHere = rising ? rising.at === i : live && towns.length > 1 && fixed?.at === i;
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
              {t.walls && <Walls />}
              {t.owner >= 0 && <b className="sf-level">{t.level}</b>}
              {!!t.statues && <b className="sf-statues">+{t.statues}</b>}
              {t.market && (
                <i className="sf-market">
                  <Coin />
                </i>
              )}
            </>
          ) : stash ? (
            <Stash />
          ) : (
            !u && <Ground land={land} at={i} />
          )}
          {u && (
            <span
              className="sf-unit"
              data-piece={`u${u.id}`}
              data-spent={spent || undefined}
              data-afloat={land === 'w' || undefined}
            >
              {land === 'w' && <Boat seat={u.seat} />}
              <Critter kind={u.kind} seat={u.seat} />
              <b data-hurt={u.hp < maxHp(u) || undefined}>{u.hp}</b>
            </span>
          )}
        </span>
      ),
    };
  };

  const describe = (i: number) => {
    if (s.land[i] === '?') return 'Unexplored. Move a unit closer to see it.';
    if (cacheAt(s, i)) return 'A stash. Walk in to find coins, a craft, a rider, or a map.';
    const t = townAt(s, i);
    const u = unitAt(s, i);
    const town = (t: Town) =>
      t.owner < 0
        ? 'Free village. Walk in to claim it.'
        : `${table.whose(t.owner)} town: ${countOf(points(t), 'point')}, ${countOf(t.level + (t.market ? 1 : 0), 'coin')} a turn${t.walls ? ', walled' : ''}${t.statues ? `, ${countOf(t.statues, 'statue')}` : ''}.`;
    if (u) {
      const name = `${table.whose(u.seat)} ${UNITS[u.kind].name.toLowerCase()}`;
      if (t && t.owner !== u.seat)
        return s.round === s.rounds
          ? `${name} is in this town, too late to take it.`
          : `${name} takes this town next turn unless knocked out.`;
      return `${name}: ${stats(u, pace(s, u))}.`;
    }
    if (!t && s.land[i] === 'w' && has(s, seat, 'sails'))
      return 'Water. Boats sail 3 tiles a turn.';
    return t ? town(t) : ABOUT[s.land[i] as Land];
  };

  const offerText = (o: Offer) => {
    if (o === 'grow' && grown) return GIFTS.statue.long;
    if (o === 'grow') return `Grow a town to level ${growAt.level + 1} and pick a reward.`;
    if (o.startsWith('gift:')) return GIFTS[o.slice(5) as Gift].long;
    if (o in CRAFTS) return CRAFTS[o as Craft].long;
    const k = o as Kind;
    return `${UNITS[k].name}: ${stats({ kind: k, padded })}. ${EDGE[k]}`;
  };

  let hint = '';
  let busy = false;
  const aimed = live && chosen && aim !== null ? aim : null;
  if (over) {
    hint =
      result?.forfeit !== undefined
        ? 'The match ended early.'
        : (result?.label ?? outcome(s)?.label ?? '');
  } else if (me === null) hint = 'The map is hidden until the match ends.';
  else if (!alive(s, seat)) hint = 'Your last town fell. Watch how it ends.';
  else if (!live) hint = e && !mine(e.by) && e.did !== 'end' ? told(e, table) : table.waiting;
  else if (purchase.held) {
    hint = `${offerText(purchase.held)} Tap again to buy.`;
    busy = true;
  } else if (hover && !why(hover)) {
    hint = offerText(hover);
    busy = true;
  } else if (rising) {
    hint = `Level ${rising.level + 1}: +1 point, +1 coin a turn. Pick a reward.`;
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
    } else if (aimed !== null && cacheAt(s, aimed) && way!.steps[aimed] > 0) {
      hint = 'Opens this stash.';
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
    else hint = `${UNITS[chosen.kind].name}: ${stats(chosen, pace(s, chosen))}.`;
  } else if (look !== null) {
    hint = describe(look);
    busy = true;
  } else if (e?.won && e.by !== seat)
    hint = `You took ${e.won.length > 1 ? `${e.won.length} towns` : 'a town'}.`;
  else if (siege) hint = 'A rival is in your town! Drive them out.';
  else if (e && e.by === seat && (e.did !== 'go' || e.took || e.holds || e.loot)) {
    hint = told(e, table, true);
    busy = !!e.loot || e.gift === 'statue';
  } else if (e && ((e.by === seat && e.met !== undefined) || e.greet !== undefined)) {
    hint = MET;
    busy = true;
  } else if (!ready.length) hint = 'End your turn when ready.';
  else if (s.round === s.rounds) hint = 'Last round. Make every point count.';
  else hint = `${table.turnOf(seat)} Choose a unit.`;

  const flip = side.home >= 0 && g.row(side.home) < s.size / 2;

  const price = (cost: number) => (
    <span className="sf-price">
      {cost}
      <Coin size={14} />
    </span>
  );
  const tile = (
    o: Offer,
    name: string,
    cost: number | null,
    art: ReactNode,
    { note, about, done }: { note?: string; about?: string; done?: boolean } = {},
  ) => {
    const no = why(o);
    const said = cost === null ? note : countOf(cost, 'coin');
    return (
      <span
        key={o}
        className="sf-offer"
        data-off={(live && no) || undefined}
        data-done={done || undefined}
        onPointerEnter={(ev) => ev.pointerType === 'mouse' && setHover(o)}
        onPointerLeave={() => setHover(null)}
      >
        <Tile
          disabled={!live}
          selected={purchase.held === o || undefined}
          label={`${name}${about ? ` (${about})` : ''}${said ? `, ${said}` : ''}${no && live ? `. ${no}` : ''}`}
          onClick={() => offer(o)}
          caption={cost === null ? note : price(cost)}
        >
          {art}
          <span>{name}</span>
          {about && <em>{about}</em>}
        </Tile>
      </span>
    );
  };

  const craft = (c: Craft) => {
    const known = has(s, seat, c);
    return tile(c, CRAFTS[c].name, known ? null : CRAFTS[c].cost, <CraftArt id={c} />, {
      note: 'Learned',
      about: CRAFTS[c].about,
      done: known,
    });
  };

  const tray = rising ? (
    <Row columns={2} className="sf-tray sf-gifts">
      {giftsFor(rising.level + 1).map((gift) =>
        tile(
          `gift:${gift}`,
          GIFTS[gift].name,
          null,
          gift === 'bruiser' ? <Critter kind="bruiser" seat={seat} /> : <CraftArt id={gift} />,
          { about: GIFTS[gift].about },
        ),
      )}
    </Row>
  ) : shop === 'town' ? (
    <Row columns={4} className="sf-tray">
      {tile(
        'grow',
        grown ? GIFTS.statue.name : 'Grow',
        growAt ? growCost(growAt) : null,
        grown ? <CraftArt id="statue" /> : <Houses level={(growAt?.level ?? 1) + 1} owner={seat} />,
      )}
      {KINDS.map((k) => {
        const needs = UNITS[k].needs;
        const locked = needs && !has(s, seat, needs);
        return tile(
          k,
          UNITS[k].name,
          locked ? null : UNITS[k].cost,
          <Critter kind={k} seat={seat} />,
          {
            note: needs && `Needs ${CRAFTS[needs].name}`,
          },
        );
      })}
    </Row>
  ) : (
    <Row columns={3} className="sf-tray sf-tree">
      {CRAFT_IDS.slice(0, 3).map((c, k) => (
        <div key={c} className="sf-branch" data-open={has(s, seat, c) || undefined}>
          {craft(c)}
          {craft(CRAFT_IDS[k + 3])}
        </div>
      ))}
    </Row>
  );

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
              Units {army(s, seat)}/{Math.max(room(s, seat), army(s, seat))}
            </span>
          </TableBar>
          {tray}
          <Controls className="sf-controls">
            <Button
              onClick={() => {
                purchase.clear();
                setError('');
                setHover(null);
                if (rising) setGrowing(null);
                else setShop(shop === 'town' ? 'crafts' : 'town');
              }}
            >
              {rising ? 'Back' : shop === 'town' ? 'Crafts' : 'Town'}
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
          {[...KINDS, 'bruiser' as Kind].map((k) => (
            <li key={k}>
              <Critter kind={k} seat={seat} size={30} />
              <span>
                <b>{UNITS[k].name}</b> · {stats({ kind: k, padded })}. {EDGE[k]}
              </span>
            </li>
          ))}
          {CRAFT_IDS.map((c) => (
            <li key={c}>
              <CraftArt id={c} size={30} />
              <span>
                <b>{CRAFTS[c].name}</b> · {CRAFTS[c].long}
                {CRAFTS[c].needs && ` Needs ${CRAFTS[CRAFTS[c].needs!].name}.`}
              </span>
            </li>
          ))}
          {(['market', 'lookout', 'walls', 'statue'] as const).map((id) => (
            <li key={id}>
              <CraftArt id={id} size={30} />
              <span>
                <b>{GIFTS[id].name}</b> · {GIFTS[id].long}
              </span>
            </li>
          ))}
          <li>
            <Stash size={30} />
            <span>
              <b>Stash</b> · Coins, a free craft, a rider, or a map.
            </span>
          </li>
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
