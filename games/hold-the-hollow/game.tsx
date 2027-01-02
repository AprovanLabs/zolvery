import type { CSSProperties } from 'react';
import {
  abilityFaces,
  type Beat,
  Beside,
  Board,
  Button,
  type Cell,
  Controls,
  countOf,
  DIFFICULTY,
  defineGame,
  Figure,
  Grid,
  Hand,
  Heading,
  isUnspent,
  Meter,
  Reference,
  roundAt,
  type Seat,
  Seats,
  Stat,
  Stats,
  Status,
  Steady,
  seatColor,
  TableBar,
  Tile,
  type Trail,
  useBeat,
  useCoach,
  useDraft,
  useKeepFocus,
  useKeys,
  useSend,
  useTable,
  useTarget,
  type ViewProps,
} from 'zolvery';
import { Crystal, Ember, Face, Glyph, Guard } from './art';
import { botMove, type Combo, combine } from './bot';
import { type CardId, KEEPER_IDS, KEEPERS, type KeeperId } from './content';
import { LESSONS, type Moment } from './lessons';
import {
  around,
  canPlay,
  cards,
  copy,
  danger,
  endTurn,
  HAND,
  HOURS,
  hourOf,
  learn,
  mapOf,
  type Night,
  outcome,
  pick,
  picking,
  playCard,
  type State,
  seatsOf,
  spell,
  start,
  turnOf,
  type Use,
  walk,
  walks,
  won,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Hold the Hollow',
  description:
    'Keep the cottages warm through one long night. Melt the creeping frost alone or together.',
  seats: [1, 3],
  coop: true,
  settings: {
    level: DIFFICULTY,
    tips: { type: 'toggle', label: 'Tips while you play', default: true },
  },
  setup: ({ seats, settings, random }) => start(seats, String(settings.level ?? 'medium'), random),
  turn: (s) => (s.over ? [] : turnOf(s)),
  moves: {
    pick: (s, id: KeeperId, { seat, random }) => pick(s, seat, id, random),
    learn: (s, id: CardId, { seat }) => learn(s, seat, id),
    walk: (s, to: number, { seat }) => walk(s, seat, to),
    play: (s, p: { card: CardId; at?: number }, { seat }) => playCard(s, seat, p),
    end: (s, _, { seat, random }) => endTurn(s, seat, random),
    combo: (s, c: Combo, { seat, random }) => combine(s, seat, c, random),
  },
  end: outcome,
  bot: (s, { seat, strength, random }) => botMove(s, seat, strength, random),
});

const art = (a: { art: Parameters<typeof Glyph>[0]['art'] }) => <Glyph art={a.art} />;

const who = (s: State, seat: Seat) => KEEPERS[s.claims[seat]!].name;

function nightNews(n: Night) {
  if (n.lost) return `Frost got in. The hollow lost ${n.lost} warmth.`;
  if (n.blocked) return `Shields stopped ${n.blocked} frost.`;
  return 'The frost creeps closer.';
}

function told(s: State) {
  const e = s.news;
  if (!e) return '';
  const name = who(s, e.by);
  if (e.did === 'pick') return `${name} joins the watch.`;
  if (e.did === 'walk') return `${name} walks.`;
  if (e.did === 'learn') return `${name} learns ${spell(e.card).name}.`;
  if (e.did === 'play') return `${name} plays ${spell(e.card).name}.`;
  return `${name} is done.`;
}

/** What playing a card on a cell would do. */
function preview(s: State, seat: Seat, id: CardId, at: number) {
  const c = copy(s);
  cards.apply({ s: c, seat }, id, at);
  const melted = c.melted - s.melted;
  const saved = danger(s) - danger(c);
  const parts: string[] = [];
  if (c.melted >= c.goal) return { c, text: 'This brings the dawn!' };
  if (melted) parts.push(`Melts ${melted} frost`);
  const built = c.shield.reduce((a, b) => a + b, 0) - s.shield.reduce((a, b) => a + b, 0);
  if (built > 0) parts.push(`Adds ${built} shield`);
  if (saved > 0) parts.push(`Saves ${saved} warmth`);
  return { c, text: parts.length ? `${parts.join('. ')}.` : cards.text(id) };
}

export default function View({
  state: s,
  me,
  result,
  move,
  seq,
  seats,
  settings,
}: ViewProps<typeof game>) {
  const table = useTable();
  const n = seatsOf(s);
  const m = mapOf(s);
  const choosing = picking(s) >= 0;
  const turn = turnOf(s);
  const hour = hourOf(s);
  const mine = (seat: Seat) => !!seats[seat]?.local;

  const beat = useBeat<State>(s, (_, now) => {
    const e = now.news;
    if (!e) return null;
    const out: Beat[] = [];
    if (!mine(e.by) && e.did !== 'end' && e.did !== 'pick')
      out.push({ by: e.by, text: told(now), hold: false });
    if (now.night && !now.over)
      out.push({
        text: nightNews(now.night),
        tone: now.night.lost ? 'bad' : now.night.blocked ? 'good' : undefined,
        hold: false,
      });
    return out;
  });

  const over = !!result || s.over;
  const live = table.active && me !== null && !over;
  const [error, setError] = useDraft('');
  const send = useSend((o) => setError(o.ok ? '' : o.reason));
  useKeepFocus(live && seq);

  const seat = choosing ? 0 : (me ?? (table.shared || over ? turn : table.bottom));
  const k = s.keepers[seat];
  const learning = live && s.offer.length > 0;
  const acting = live && !choosing && !learning;
  const use: Use | null = k ? { s, seat } : null;

  const aim = useTarget(cards, use, {
    live: acting,
    usable: (id) => canPlay(s, seat, id),
    keys: k?.cards,
    use: (card, at) => send(() => move('play', at === undefined ? { card } : { card, at })),
  });
  const [offer, setOffer] = useDraft<CardId | null>(null);
  const [sure, setSure] = useDraft(false);

  const steps = acting && !aim.held ? walks(s, seat) : [];
  const anyCard = !!k && acting && k.cards.some((c) => canPlay(s, seat, c));
  const risk = choosing || over ? 0 : danger(s);
  const last = roundAt(s.turns, n).last;
  const seen = aim.held && aim.aimed !== null ? preview(s, seat, aim.held, aim.aimed) : null;

  const tips = settings.tips !== false;
  const moment: Moment = {
    hour,
    live: live && !choosing,
    learning,
    aiming: aim.ready && aim.aims ? cards.text(aim.held!) : '',
    played: k?.played ?? 0,
    walked: !!k?.walked,
    canWalk: steps.length > 0,
    idle: !anyCard,
    danger: risk,
    resting: !!k?.spent.length,
    team: n > 1,
  };
  const coach = useCoach(LESSONS, moment, !tips || over || hour > 3);

  const take = (id: CardId) => send(() => move('learn', id));
  const finish = () => {
    if (!acting) return;
    if (last && risk >= s.warmth && !sure) return setSure(true);
    send(() => move('end'));
  };
  useKeys(
    live
      ? (key, e) => {
          if (e.repeat) return;
          if (learning) {
            const i = Number(key) - 1;
            if (s.offer[i] && key.length === 1) setOffer(s.offer[i]);
            else if (key === 'Enter' && offer) take(offer);
            else return;
            return true;
          }
          if (!acting) return;
          if (key === 'Enter' && aim.ready && !aim.aims) aim.confirm();
          else if (key === 'e' || key === 'E') finish();
          else return;
          return true;
        }
      : undefined,
  );

  if (choosing && !over) {
    return (
      <Board accent="sea" width={640} className="hh">
        {n > 1 && <Seats compact notes={s.claims.map((c) => (c ? KEEPERS[c].name : 'Choosing'))} />}
        <Heading
          kicker={`Melt ${s.goal} frost in ${HOURS} hours`}
          detail="Frost creeps toward the cottages. Keep them warm until dawn."
        >
          {live
            ? table.shared
              ? `${table.turnOf(turn)} Choose a keeper`
              : 'Choose your keeper'
            : 'Choosing keepers'}
        </Heading>
        <div className="hh-keepers">
          {KEEPER_IDS.map((id) => {
            const d = KEEPERS[id];
            const by = s.claims.indexOf(id);
            return (
              <Tile
                key={id}
                className="hh-keeper"
                seat={by >= 0 ? by : undefined}
                disabled={!live || by >= 0}
                label={`${d.name}, ${d.role}. ${d.about}${by >= 0 ? ' Taken.' : ''}`}
                onClick={() => send(() => move('pick', id))}
                caption={
                  <>
                    <span className="hh-about">{by >= 0 ? 'Taken' : d.about}</span>
                    <span className="hh-kit">
                      {d.cards.map((c) => (
                        <span key={c}>
                          <Glyph art={spell(c).art} size={20} />
                          {spell(c).name}
                        </span>
                      ))}
                    </span>
                  </>
                }
              >
                <Face id={id} size={64} seat={by >= 0 ? by : live ? turn : undefined} />
                <span className="hh-name">{d.name}</span>
                <span className="hh-role">
                  {d.role} · walks {d.walk}
                </span>
              </Tile>
            );
          })}
        </div>
        <Status error={!!error}>{error || (live ? '' : 'Another keeper is being chosen…')}</Status>
      </Board>
    );
  }

  const reach = aim.ready && aim.aims ? around(m, k.at, spell(aim.held!).range!) : null;
  const shown = seen?.c ?? s;
  const coming = new Map(over ? [] : s.coming.map((f) => [f.at, f.n]));
  const touched = new Set(s.touched);

  const trail: Trail[] = over
    ? []
    : m.hex.cells
        .filter((i) => shown.frost[i] && !shown.held.includes(i))
        .map((i) => ({
          cells: [i, m.next[i]],
          arrow: true,
          inset: 0.27,
          width: 0.07,
          color: m.home[m.next[i]] ? 'var(--z-bad)' : 'var(--z-deep)',
        }));

  const cell = (i: number): Cell => {
    const f = shown.frost[i];
    const g = shown.shield[i];
    const at = shown.keepers.findIndex((o) => o.at === i);
    const held = shown.held.includes(i);
    const next = coming.get(i) ?? 0;
    const home = m.home[i];
    const threat = !!f && !held && m.home[m.next[i]] && !over;
    const target = aim.isTarget(i);
    const go = steps.includes(i);
    const hit = s.night?.hit.includes(i);

    const said = [home ? 'Cottage' : m.hex.name(i).toUpperCase()];
    if (s.frost[i]) said.push(`${s.frost[i]} frost${s.held.includes(i) ? ', held' : ''}`);
    else if (s.shield[i]) said.push(`shield ${s.shield[i]}`);
    const there = s.keepers.findIndex((o) => o.at === i);
    if (there >= 0) said.push(who(s, there));
    if (s.frost[i] && m.home[m.next[i]]) said.push('about to strike');
    if (next) said.push(`${next} frost coming`);
    if (go) said.push('walk here');
    if (target) said.push(`play ${spell(aim.held!).name} here`);

    const filled = !!(f || g || at >= 0 || home);
    const real = s.keepers.findIndex((o) => o.at === i);
    const crowd = (f || g ? 1 : 0) + (at >= 0 ? 1 : 0) + (home ? 1 : 0) > 1;
    return {
      label: said.join(', '),
      tone:
        aim.aimed === i ? 'hold' : threat || hit ? 'bad' : f ? 'accent' : home ? 'soft' : undefined,
      last: !aim.held && touched.has(i) && !f,
      mark: target ? (filled ? 'ring' : 'dot') : go && !filled && !next ? 'dot' : undefined,
      disabled: !(target || go),
      dim: !!reach && !reach.includes(i),
      className: [go && 'hh-go', target && 'hh-target', crowd && 'hh-crowd']
        .filter(Boolean)
        .join(' '),
      // Motion follows the real board, so a preview stays still.
      piece: s.frost[i] ? 'frost' : real >= 0 ? `k${real}` : false,
      count: s.frost[i] || real >= 0 ? 1 : undefined,
      won: over && won(s) && at >= 0,
      content: (
        <span className="hh-in">
          {home && (
            <Figure
              name="house"
              className="hh-home"
              color={over && !won(s) ? 'var(--z-used)' : 'var(--z-paper)'}
            />
          )}
          {g > 0 && <Guard n={g} />}
          {at >= 0 && (
            <span
              className="hh-pawn"
              data-piece={`k${at}`}
              data-now={(!over && at === turn) || undefined}
              style={{ '--hh-seat': seatColor(at) } as CSSProperties}
            >
              <Face id={shown.keepers[at].id} seat={at} />
            </span>
          )}
          {f > 0 && <Crystal n={f} held={held} />}
          {next > 0 && <b className="hh-next">+{next}</b>}
        </span>
      ),
    };
  };

  const press = (i: number) => {
    if (aim.target(i)) return;
    if (steps.includes(i)) send(() => move('walk', i));
  };

  const restOf = (id: CardId) => {
    const j = k.spent.indexOf(id);
    if (j < 0) return null;
    return j >= k.spent.length - k.played ? 'Resting' : 'Back soon';
  };
  const faces = abilityFaces(cards, {
    art,
    currency: 'ember',
    resting: restOf,
    idle: (id) => acting && !canPlay(s, seat, id),
  });

  let hint = '';
  let tone: 'good' | 'bad' | 'hold' | undefined;
  if (over) {
    if (result?.forfeit !== undefined) hint = 'The watch ended early.';
    else if (won(s)) hint = `Dawn breaks over the hollow with ${s.warmth} warmth left.`;
    else if (s.melted >= s.goal) hint = 'The cottages froze just as dawn came.';
    else hint = `${s.goal - s.melted} more frost would have brought the dawn.`;
  } else if (!live) {
    hint = s.night ? nightNews(s.night) : told(s) || `${who(s, turn)} is thinking…`;
    if (s.news && mine(s.news.by) && !s.night) hint = `${who(s, turn)} is thinking…`;
  } else if (learning) hint = offer ? `Learn ${spell(offer).name}?` : 'Choose a new card to learn.';
  else if (sure) {
    hint = `${risk} frost will get in and freeze the hollow.`;
    tone = 'bad';
  } else if (aim.held) {
    const c = spell(aim.held);
    if (seen) hint = seen.text;
    else if (aim.ready) hint = cards.text(aim.held);
    else if (!isUnspent(k, aim.held))
      hint = `${c.name} is resting. ${restOf(aim.held) === 'Resting' ? 'Back in two hours.' : 'Back next hour.'}`;
    else if (c.cost > k.embers)
      hint = `${c.name} needs ${countOf(c.cost - k.embers, 'more ember')}.`;
    else if (c.range === undefined) hint = `${c.name} has nothing to do now.`;
    else hint = `Nothing in reach for ${c.name}.${k.walked ? '' : ' Try walking first.'}`;
  } else if (!anyCard) hint = steps.length ? 'Walk, or end your turn.' : 'End your turn.';
  else if (hour === HOURS - 1) hint = `Last hour. Melt ${s.goal - s.melted} more frost.`;
  else if (s.night?.lost) hint = nightNews(s.night);
  else hint = n > 1 ? `${table.turnOf(turn)} Play a card.` : 'Play a card or walk.';
  if (acting && !aim.held && anyCard && k.walked && !sure && hour < HOURS - 1)
    hint = 'Play a card, or end your turn.';

  const endLabel = sure
    ? 'End anyway'
    : last
      ? risk
        ? `End hour · lose ${risk}`
        : 'End hour'
      : 'End turn';

  const melted = Math.min(s.goal, shown.melted);

  const side = (
    <>
      {n > 1 && (
        <Seats
          compact
          beat={beat}
          notes={s.keepers.map((o) => (
            <span className="hh-note">
              {KEEPERS[o.id].name} · {o.embers}
              <Ember size={13} />
            </span>
          ))}
        />
      )}
      <Status
        className="hh-hint"
        error={!!error}
        done={over}
        tone={tone}
        turn={live && !tone && !aim.held && n > 1 ? me : null}
        beat={aim.held || offer || sure ? undefined : beat}
        coach={offer || sure || seen || (aim.held && !moment.aiming) ? undefined : coach}
      >
        {error || hint}
      </Status>
      {k && (
        <>
          <Steady className="hh-hand">
            {learning ? (
              <Hand
                cards={s.offer}
                faces={abilityFaces(cards, { art, currency: 'ember', full: true })}
                layout="row"
                label="New cards"
                onPlay={(id) => (offer === id ? take(id) : setOffer(id))}
                selected={(id) => offer === id}
              />
            ) : (
              <>
                <TableBar>
                  <span className="hh-who">
                    <Face id={k.id} seat={seat} size={26} />
                    {KEEPERS[k.id].name}
                  </span>
                  <span className="hh-purse" role="img" aria-label={countOf(k.embers, 'ember')}>
                    <Ember size={20} />
                    <b key={k.embers} className="z-bump">
                      {k.embers}
                    </b>
                    {k.embers === 1 ? 'ember' : 'embers'}
                  </span>
                </TableBar>
                <Hand
                  cards={k.cards}
                  faces={faces}
                  layout="row"
                  slots={HAND - k.cards.length}
                  deal={seat}
                  mark={(id) => s.news?.did === 'learn' && s.news.card === id && 'new'}
                  {...aim.hand}
                />
              </>
            )}
          </Steady>
          {me !== null && !over && (
            <Controls toolbar={false} className="hh-controls">
              {learning ? (
                <Button primary disabled={!offer} onClick={() => offer && take(offer)}>
                  {offer ? `Learn ${spell(offer).name}` : 'Choose a card'}
                </Button>
              ) : aim.held ? (
                <>
                  <Button onClick={aim.clear}>Put back</Button>
                  {aim.ready && !aim.aims && (
                    <Button primary onClick={aim.confirm}>
                      Play {spell(aim.held).name}
                    </Button>
                  )}
                </>
              ) : (
                <Button primary={acting && !anyCard} disabled={!acting} onClick={finish}>
                  {acting ? endLabel : 'Waiting…'}
                </Button>
              )}
            </Controls>
          )}
        </>
      )}
      <Reference title="What things mean">
        <ul className="hh-help">
          <li>
            <Crystal n={3} />
            <span>Frost moves one step along its arrow after every hour.</span>
          </li>
          <li>
            <i className="hh-key-next">+3</i>
            <span>New frost lands here when the hour ends.</span>
          </li>
          <li>
            <Guard n={2} />
            <span>A shield melts frost that enters. It stays until used up.</span>
          </li>
          <li>
            <Glyph art="burst" size={28} />
            <span>Splash melts frost on every neighbor. Ring adds shield to each.</span>
          </li>
          <li>
            <Ember size={26} />
            <span>
              Embers pay for cards. You gain 3 an hour, then 4. The arrow on a card is its reach.
            </span>
          </li>
        </ul>
      </Reference>
    </>
  );

  return (
    <Board accent="sea" width={1080} className="hh">
      <Beside width={480} side={side}>
        <Stats>
          <Stat
            label="Hour"
            value={`${Math.min(HOURS, (s.over && s.night ? Math.floor((s.turns - 1) / n) : hour) + 1)}/${HOURS}`}
          />
          <Stat
            label="Warmth"
            figure="heart"
            value={s.warmth}
            tone={risk >= s.warmth && risk > 0 ? 'bad' : undefined}
          />
          <Meter label="Frost melted" value={melted} max={s.goal} bar />
        </Stats>
        <Grid
          hex={m.hex}
          look="raised"
          maxCell={n === 1 ? 92 : 90}
          label="Hollow"
          className="hh-map"
          cell={cell}
          trail={trail}
          paths={s.path}
          onCell={press}
          onAim={aim.onAim}
        />
      </Beside>
    </Board>
  );
}
