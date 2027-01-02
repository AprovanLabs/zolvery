// Pieces for card battles: a card with a cost and a strength, lanes where
// cards face each other, and a deck builder.
import {
  type KeyboardEvent,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { Seat } from '../api';
import type { DeckRules, ReadyDeck } from '../play/decklist';
import { MatchContext } from '../view/context';
import { useRoom } from '../view/room';
import { Button, cx, Piece, seatColor, vars } from './base';
import { SeatTag } from './cards';
import { type CardFaces, Face } from './face';
import { Figure, type FigureName } from './figure';
import { Choice } from './frame';
import { animate, bump, GLIDE, land, occupy, shake, still, travel, useChange } from './motion';
import { Heading, type Tone } from './pieces';
import { Status } from './puzzle';
import { Steady } from './steady';
import { useDraft } from './table';

/** What one battle card shows. */
export interface BattleFace {
  name: string;
  /** Shown as pips along the top. Leave out for cards already in play. */
  cost?: number;
  /** The number at the foot. Cards without one, such as one-off actions, show `tag` there. */
  power?: number;
  /** Colors `power` when it has risen or fallen. */
  change?: 'up' | 'down';
  /** A word or two about what it does. */
  tag?: string;
  /** The whole of what it does, for screen readers and the deck builder. */
  text?: string;
  /** A `Figure`, or any drawing. */
  art?: FigureName | ReactNode;
  /** A few letters over the art for its state now, such as "Resting". */
  state?: string;
  /** Fades a card that can't be afforded or isn't acting. */
  dim?: boolean;
}

/** The words a game uses for a card's numbers, such as `{ cost: 'coins', one: 'coin', power: 'might' }`. */
export interface BattleWords {
  cost?: string;
  /** `cost` for exactly one. */
  one?: string;
  power?: string;
}

const costWord = (n: number, w?: BattleWords) => (n === 1 && w?.one) || w?.cost || 'cost';

const RATIO = 1.42;
const MOST_PIPS = 6;

const artOf = (art: BattleFace['art']) =>
  typeof art === 'string' ? <Figure name={art as FigureName} /> : art;

function sayFace(f: BattleFace, w: BattleWords = {}) {
  const parts = [f.name];
  if (f.cost !== undefined) parts.push(`${costWord(f.cost, w)} ${f.cost}`);
  if (f.power !== undefined) parts.push(`${w.power ?? 'strength'} ${f.power}`);
  if (f.state) parts.push(f.state);
  const text = f.text ?? f.tag;
  return text ? `${parts.join(', ')}. ${text}` : parts.join(', ');
}

function Pips({ n }: { n: number }) {
  if (n > MOST_PIPS)
    return (
      <span className="z-battle-cost" data-many>
        <i />
        <b>{n}</b>
      </span>
    );
  return (
    <span className="z-battle-cost">
      {Array.from({ length: Math.max(0, n) }, (_, i) => (
        <i key={i} />
      ))}
    </span>
  );
}

function Inside({ f }: { f: BattleFace }) {
  const once = f.power === undefined;
  return (
    <span
      className="z-battle"
      data-once={once || undefined}
      data-dim={f.dim || undefined}
      data-played={f.cost === undefined || undefined}
      aria-hidden="true"
    >
      {f.cost !== undefined && <Pips n={f.cost} />}
      <span className="z-battle-art">
        {artOf(f.art)}
        {f.state && <em>{f.state}</em>}
      </span>
      <span className="z-battle-name">{f.name}</span>
      <span className="z-battle-foot">
        {!once && (
          <b key={f.power} className="z-battle-power" data-change={f.change}>
            {f.power}
          </b>
        )}
        {f.tag && <small>{f.tag}</small>}
      </span>
    </span>
  );
}

/**
 * Faces for a `<Hand>` of battle cards: cost pips on top, art, name, and one
 * strength at the foot. `face` describes each card.
 */
export function battleFaces<T extends string = string>(
  face: (card: T) => BattleFace,
  words?: BattleWords,
): CardFaces<T> {
  return {
    draw: (c) => <Inside f={face(c)} />,
    name: (c) => sayFace(face(c), words),
    back: 'Hidden card',
    className: 'z-battle-card',
    ratio: RATIO,
  };
}

/** One battle card on its own. `seat` colors its art. */
export function BattleCard({
  face,
  words,
  seat,
  size,
  label,
  onClick,
  selected,
  disabled,
  className,
}: {
  face: BattleFace;
  words?: BattleWords;
  seat?: Seat;
  /** Width in pixels. */
  size?: number;
  label?: string;
  onClick?: () => void;
  selected?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <Face
      className={cx('z-battle-card', className)}
      label={label ?? sayFace(face, words)}
      {...{ onClick, selected, disabled }}
      more={{ 'data-face': true }}
      style={vars({
        '--z-w': size ? `${size}px` : undefined,
        '--z-paint': seat === undefined ? undefined : seatColor(seat),
      })}
    >
      <Inside f={face} />
    </Face>
  );
}

/** One place in a lane. */
export interface LanePlace {
  /** The card there, as it is named in the hand, so it travels from there. Null is empty. */
  card: string | null;
  face?: BattleFace;
  /** Your own drawing in place of a battle card. */
  content?: ReactNode;
  /** What a screen reader says. */
  label?: string;
  /** Lights the place up as somewhere the chosen card can go. */
  target?: boolean;
  selected?: boolean;
  onClick?: () => void;
  /** Hears the pointer or focus arriving and leaving, for previews. */
  onAim?: (on: boolean) => void;
}

/** A short note between the two places of a lane, such as what happens next. */
export interface LaneNote {
  text: ReactNode;
  /** Points the note toward the top or the bottom. */
  way?: 'up' | 'down';
  tone?: Tone;
  label?: string;
}

/** Pieces of one side moving forward. */
export interface LanePush {
  /** A new value plays the push. */
  id: string | number;
  seat: Seat;
  /** For each lane: `hit` goes through, `clash` meets the piece across, null stays. */
  lanes: readonly ('hit' | 'clash' | null)[];
}

/** The name a `<Hand>`'s `drop` hears for a place in `<Lanes>`. */
export const laneDrop = (seat: Seat, lane: number) => `lane:${seat}:${lane}`;

/** Reads a place back from what `drop` hears. */
export function readLaneDrop(target: string): { seat: Seat; lane: number } | null {
  const m = /^lane:(\d+):(\d+)$/.exec(target);
  return m ? { seat: Number(m[1]), lane: Number(m[2]) } : null;
}

const PUSH = 420;

function lunge(el: Element | null | undefined, way: number, far: number, delay: number) {
  animate(
    el,
    [
      { translate: '0 0' },
      { translate: `0 ${-way * 5}px`, offset: 0.25 },
      { translate: `0 ${way * far}px`, offset: 0.6 },
      { translate: '0 0' },
    ],
    PUSH,
    delay,
    'none',
    GLIDE,
  );
}

/**
 * A board of lanes where two sides face each other, the viewer at the bottom.
 * `place(seat, lane)` fills each place and `note(lane)` says what is between
 * them. New cards travel in from the hand, and `push` moves a side forward.
 * Places take cards dragged from a `<Hand drop>`; see `readLaneDrop`.
 */
export function Lanes({
  count,
  place,
  note,
  push,
  bottom,
  top,
  foot,
  words,
  drop,
  label = 'Lanes',
  className,
}: {
  count: number;
  place: (seat: Seat, lane: number) => LanePlace;
  note?: (lane: number) => LaneNote | null | undefined;
  push?: LanePush | null;
  /** The seat drawn at the bottom. Defaults to the viewer. */
  bottom?: Seat;
  /** Shown above the far side, such as a `<LaneSide>`. */
  top?: ReactNode;
  /** Shown below the near side. */
  foot?: ReactNode;
  words?: BattleWords;
  /** Makes the whole board one target for cards that need no lane. */
  drop?: string;
  label?: string;
  className?: string;
}) {
  const match = useContext(MatchContext);
  const near = bottom ?? match?.me ?? 0;
  const far = 1 - near;
  const ref = useRef<HTMLDivElement>(null);
  const lanes = Array.from({ length: count }, (_, i) => i);
  const key = (s: Seat, l: number) => `${s}:${l}`;
  const now: Record<string, LanePlace> = {};
  for (const s of [far, near]) for (const l of lanes) now[key(s, l)] = place(s, l);
  const sign = Object.keys(now)
    .map((k) => `${k}=${now[k].card ?? ''}/${now[k].face?.power ?? ''}`)
    .join();

  // Pieces that leave stay a moment, so the blow that took them shows.
  const [kept, setKept] = useState({ sign, was: now, push: push?.id, gone: {} as typeof now });
  let gone = kept.gone;
  if (kept.sign !== sign) {
    gone = {};
    if (!still())
      for (const k of Object.keys(kept.was))
        if (kept.was[k].card && now[k] && !now[k].card) gone[k] = kept.was[k];
    setKept({ sign, was: now, push: push?.id, gone });
  }
  const leaving = Object.keys(gone).length > 0;
  useEffect(() => {
    if (!leaving) return;
    const t = setTimeout(() => setKept((k) => ({ ...k, gone: {} })), PUSH + 260);
    return () => clearTimeout(t);
  }, [leaving, sign]);

  const before = useRef<Record<string, { card: string | null; power?: number }> | null>(null);
  const pushed = useRef(push?.id);
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const at = (k: string) => box.querySelector<HTMLElement>(`[data-at="${k}"] > .z-lane-piece`);
    const was = before.current;
    before.current = Object.fromEntries(
      Object.keys(now).map((k) => [k, { card: now[k].card, power: now[k].face?.power }]),
    );
    const fresh = push && push.id !== pushed.current;
    pushed.current = push?.id;
    if (!was || still()) return;
    const wait = fresh ? PUSH * 0.6 : 0;
    if (fresh) {
      const way = push.seat === near ? -1 : 1;
      push.lanes.forEach((p, l) => {
        if (!p) return;
        const el = at(key(push.seat, l));
        const h = (el as HTMLElement | null)?.offsetHeight ?? 80;
        lunge(el, way, p === 'hit' ? h * 0.55 : h * 0.3, l * 50);
        const other = at(key(1 - push.seat, l));
        if (p === 'clash' && other) setTimeout(() => shake(other), PUSH * 0.55 + l * 50);
      });
      occupy(PUSH * 0.6);
    }
    // The hand below notes where its cards were in this same commit.
    queueMicrotask(() => {
      for (const k of Object.keys(now)) {
        const p = now[k];
        const old = was[k];
        const el = at(k);
        if (!el || !old) continue;
        if (p.card && p.card !== old.card) {
          const mine = k.startsWith(`${near}:`);
          if (!(mine && travel(p.card, el, 260))) land(el, wait);
        } else if (p.card && p.face?.power !== old.power) bump(el, wait, 1.06);
      }
    });
  }, [sign, push?.id]);

  const arrows = (e: KeyboardEvent<HTMLDivElement>) => {
    const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[
      e.key
    ];
    const here = (e.target as HTMLElement).closest<HTMLElement>('[data-at]');
    if (!way || !here) return;
    const [s, l] = here.dataset.at!.split(':').map(Number);
    const row = s === far ? 0 : 1;
    let best: HTMLElement | null = null;
    let score = Infinity;
    for (const b of e.currentTarget.querySelectorAll<HTMLElement>('button[data-at]')) {
      const [bs, bl] = b.dataset.at!.split(':').map(Number);
      const dx = bl - l;
      const dy = (bs === far ? 0 : 1) - row;
      const along = dx * way[0] + dy * way[1];
      if (along <= 0) continue;
      const d = along + (Math.abs(dx * way[1]) + Math.abs(dy * way[0])) * 4;
      if (d < score) [best, score] = [b, d];
    }
    e.preventDefault();
    best?.focus();
  };

  const draw = (s: Seat, l: number) => {
    const k = key(s, l);
    const p = now[k];
    const shown = p.card ? p : (gone[k] ?? p);
    const said =
      p.label ?? (p.face ? sayFace(p.face, words) : `Lane ${l + 1}${p.card ? '' : ', empty'}`);
    return (
      <Piece
        key={k}
        base="z-lane-place"
        label={said}
        onClick={p.onClick}
        selected={p.selected}
        more={{
          'data-at': k,
          'data-drop': laneDrop(s, l),
          'data-empty': p.card ? undefined : true,
          'data-target': p.target || undefined,
          'data-side': s === near ? 'near' : 'far',
          style: vars({ '--z-paint': seatColor(s), gridColumn: l + 1, gridRow: s === far ? 1 : 3 }),
          onPointerEnter: p.onAim && (() => p.onAim!(true)),
          onPointerLeave: p.onAim && (() => p.onAim!(false)),
          onFocus: p.onAim && (() => p.onAim!(true)),
          onBlur: p.onAim && (() => p.onAim!(false)),
        }}
      >
        {shown.card && (
          <span className="z-lane-piece" data-gone={p.card ? undefined : true}>
            {shown.content ?? (shown.face && <Inside f={shown.face} />)}
          </span>
        )}
      </Piece>
    );
  };

  return (
    <section className={cx('z-lanes z-grow', className)} aria-label={label} data-drop={drop}>
      {top}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: arrow keys move between the buttons inside */}
      <div ref={ref} className="z-lane-grid" style={vars({ '--z-cols': count })} onKeyDown={arrows}>
        {lanes.map((l) => (
          <span key={`b${l}`} className="z-lane" style={{ gridColumn: l + 1 }} aria-hidden="true" />
        ))}
        {lanes.map((l) => draw(far, l))}
        {lanes.map((l) => {
          const n = note?.(l);
          return (
            <span key={`n${l}`} className="z-lane-note" style={{ gridColumn: l + 1, gridRow: 2 }}>
              {n && (
                <span data-way={n.way} data-tone={n.tone}>
                  {n.label ? (
                    <>
                      <span aria-hidden="true">{n.text}</span>
                      <span className="z-hidden">{n.label}</span>
                    </>
                  ) : (
                    n.text
                  )}
                </span>
              )}
            </span>
          );
        })}
        {lanes.map((l) => draw(near, l))}
      </div>
      {foot}
    </section>
  );
}

/**
 * One side's standing above or below `<Lanes>`: its name, how much it has
 * left, and whatever else it holds.
 */
export function LaneSide({
  seat,
  name,
  value,
  max,
  label,
  art,
  active,
  children,
}: {
  seat: Seat;
  /** Defaults to the seat's name. */
  name?: ReactNode;
  /** What the side defends, such as its health. */
  value: number;
  max?: number;
  /** What `value` counts, such as "Health". */
  label: string;
  art?: FigureName | ReactNode;
  /** Marks the side whose turn it is. */
  active?: boolean;
  /** Other counts, at the right. */
  children?: ReactNode;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  useChange(value, (was, wait) => {
    const el = ref.current;
    if (!el) return;
    if (value < was) setTimeout(() => shake(el), wait);
    else bump(el, wait);
  });
  return (
    <div
      className="z-lane-side"
      aria-current={active || undefined}
      style={vars({ '--z-paint': seatColor(seat) })}
    >
      <SeatTag seat={seat}>{name}</SeatTag>
      <span
        ref={ref}
        className="z-lane-value"
        role="img"
        aria-label={`${label} ${value}${max === undefined ? '' : ` of ${max}`}`}
        data-low={(max !== undefined && value <= max / 3) || undefined}
      >
        {artOf(art)}
        <b>{value}</b>
      </span>
      {children != null && <span className="z-lane-more">{children}</span>}
    </div>
  );
}

/** A count of something a side spends, drawn as the same pips that price battle cards. */
export function Purse({
  value,
  label,
  one,
  spend = 0,
}: {
  value: number;
  /** What it counts, in the plural, such as "coins". */
  label: string;
  /** `label` for exactly one. */
  one?: string;
  /** How many the chosen card would spend. */
  spend?: number;
}) {
  const word = (value === 1 && one) || label;
  return (
    <span className="z-purse" role="img" aria-label={`${value} ${word}`}>
      <b key={value}>{value}</b>
      {value > 0 && value <= 8 ? (
        <span className="z-battle-cost">
          {Array.from({ length: value }, (_, i) => (
            <i key={i} data-spend={i >= value - spend || undefined} />
          ))}
        </span>
      ) : (
        <small>{word}</small>
      )}
    </span>
  );
}

/** What a player reads about the card they are looking at. It keeps its height. */
export function CardNote({
  face,
  words,
  aside,
  children,
}: {
  face?: BattleFace | null;
  words?: BattleWords;
  /** A short remark after the name, such as why it can't be played. */
  aside?: ReactNode;
  /** Shown while no card is looked at. */
  children?: ReactNode;
}) {
  return (
    <Steady className="z-card-note" height="var(--z-note-h)">
      <div aria-live="polite">
        {face ? (
          <p>
            <b>{face.name}</b>
            {face.cost !== undefined && (
              <span className="z-card-note-n">
                {face.cost} {costWord(face.cost, words)}
              </span>
            )}
            {face.power !== undefined && (
              <span className="z-card-note-n">
                {face.power} {words?.power ?? 'strength'}
              </span>
            )}
            {aside && <em>{aside}</em>}
            <br />
            {face.text ?? face.tag}
          </p>
        ) : (
          children
        )}
      </div>
    </Steady>
  );
}

/**
 * What sits under `<Lanes>`: a `<CardNote>`, the `<Hand>`, and the button
 * that ends the turn. Wide screens set the button beside the hand to save height.
 */
export function BattleControls({
  note,
  action,
  children,
}: {
  note: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="z-battle-controls" data-action={action ? true : undefined}>
      {note}
      {children}
      {action && <div className="z-battle-action">{action}</div>}
    </div>
  );
}

/** A deck being chosen or built, as `<DeckBuilder keep>` holds it in a draft. */
export interface DeckDraft {
  deck: string[];
  /** The id of the ready-made deck it began from. */
  from: string | null;
  editing: boolean;
}

/**
 * Offers ready-made decks and lets players change one or build their own.
 * `onPlay` gets a finished deck; check it again in the move with `rules.read`.
 */
export function DeckBuilder({
  rules,
  decks,
  face,
  art,
  groups,
  words,
  title = 'Choose a deck',
  detail,
  error,
  waiting,
  keep,
  onPlay,
}: {
  rules: DeckRules;
  decks: readonly ReadyDeck[];
  face: (card: string) => BattleFace;
  /** A picture for each ready-made deck. */
  art?: (deck: ReadyDeck) => FigureName | ReactNode;
  /** Names of the groups, such as `{ fire: 'Fire' }`. Needed when a deck may mix several. */
  groups?: Record<string, string>;
  words?: BattleWords;
  title?: ReactNode;
  detail?: ReactNode;
  error?: string;
  /** Shown in place of the choices once this player has chosen. */
  waiting?: ReactNode;
  /** Keeps the work in a `DeckDraft` of this name, under the key `keep`, so voice control shares it. */
  keep?: string;
  onPlay: (cards: string[]) => void;
}) {
  const [work, setWork] = useDraft<DeckDraft>(
    { deck: [...(decks[0]?.cards ?? [])], from: decks[0]?.id ?? null, editing: !decks.length },
    keep,
    keep,
  );
  const { deck, from, editing } = work;
  const setDeck = (d: string[]) => setWork({ ...work, deck: d });
  const setEditing = (e: boolean) => setWork({ ...work, editing: e });
  const room = useRoom();
  const [tab, setTab] = useState<string | null>(null);
  const base = decks.find((d) => d.id === from) ?? null;
  const exact = decks.find((d) => rules.same(d.cards, deck)) ?? null;
  const short = rules.size - deck.length;

  const play = () => {
    if (rules.problem(deck)) return;
    onPlay(deck);
  };

  if (waiting)
    return (
      <div className="z-battle-decks">
        <Heading kicker={exact?.name ?? 'Your own deck'}>{waiting}</Heading>
      </div>
    );

  const kinds = deck.filter((c, i) => deck.indexOf(c) === i);
  const curve = rules.curve(deck);
  const tallest = Math.max(1, ...curve.map((c) => c.count));
  const chart = (
    <span
      className="z-curve"
      role="img"
      aria-label={`Cards by ${words?.cost ?? 'cost'}: ${curve.map((c) => `${c.count} at ${c.cost}`).join(', ')}`}
    >
      {curve.map((c) => (
        <span key={c.cost}>
          <span>
            <i style={{ height: `${(c.count / tallest) * 100}%` }} />
          </span>
          <small>{c.cost}</small>
        </span>
      ))}
    </span>
  );

  const row = (id: string, edit: boolean) => {
    const f = face(id);
    const n = rules.count(deck, id);
    const cost = f.cost ?? 0;
    return (
      <li key={id} data-none={n === 0 || undefined}>
        <span className="z-deck-art" aria-hidden="true">
          {artOf(f.art)}
        </span>
        <span className="z-deck-text">
          <span>
            <b>{f.name}</b>
            <span
              className="z-deck-cost"
              role="img"
              aria-label={`${costWord(cost, words)} ${cost}`}
            >
              <Pips n={cost} />
            </span>
            {f.power !== undefined && (
              <span
                className="z-battle-power"
                role="img"
                aria-label={`${words?.power ?? 'strength'} ${f.power}`}
              >
                {f.power}
              </span>
            )}
          </span>
          <small>{f.text ?? f.tag}</small>
        </span>
        {edit ? (
          <span className="z-deck-step">
            <button
              type="button"
              aria-label={`Remove ${f.name}`}
              aria-disabled={n === 0 || undefined}
              onClick={() => n > 0 && setDeck(rules.remove(deck, id))}
            >
              −
            </button>
            <output aria-label={`${n} in deck`}>{n}</output>
            <button
              type="button"
              aria-label={`Add ${f.name}`}
              aria-disabled={!rules.canAdd(deck, id) || undefined}
              onClick={() => rules.canAdd(deck, id) && setDeck(rules.add(deck, id))}
            >
              +
            </button>
          </span>
        ) : (
          <span className="z-deck-count" aria-label={`${n} in deck`} role="img">
            ×{n}
          </span>
        )}
      </li>
    );
  };

  const list = (cards: readonly string[], edit: boolean) => (
    <ul className="z-deck-list" aria-label={edit ? 'Cards to choose from' : 'Cards in this deck'}>
      {cards.map((c) => row(c, edit))}
    </ul>
  );

  if (!editing)
    return (
      <div className="z-battle-decks">
        <Heading detail={detail}>{title}</Heading>
        {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout */}
        <div className="z-deck-picks" role="group" aria-label="Decks">
          {decks.map((d) => (
            <button
              key={d.id}
              type="button"
              aria-pressed={d.id === from}
              onClick={() => {
                if (d.id === from) return;
                setWork({ ...work, from: d.id, deck: [...d.cards] });
              }}
            >
              {art && artOf(art(d))}
              <b>{d.name}</b>
              {d.about && <small>{d.about}</small>}
            </button>
          ))}
        </div>
        <div className="z-deck-actions">
          <Button onClick={() => setEditing(true)}>Edit deck</Button>
          <Button primary onClick={play} disabled={short !== 0}>
            {exact ? `Play ${exact.name}` : 'Play your deck'}
          </Button>
        </div>
        {error && <Status error>{error}</Status>}
        <div className="z-deck-head">
          <h3>{exact ? `${deck.length} cards` : `Your own deck, ${deck.length} cards`}</h3>
          {chart}
        </div>
        {list(kinds, false)}
      </div>
    );

  const own = base && rules.mixes === 1 ? rules.groups(base.cards)[0] : undefined;
  const tabs = groups && !own ? Object.keys(groups) : [];
  const group = own ?? tab ?? (base && rules.groups(base.cards)[0]) ?? tabs[0];
  const groupOf = (c: string) => rules.groups([c])[0];
  // The group's own cards lead.
  const listed = [
    ...rules.pool.filter((c) => groupOf(c) !== undefined && (group ?? groupOf(c)) === groupOf(c)),
    ...rules.pool.filter((c) => groupOf(c) === undefined),
  ];
  const most = Math.max(0, ...rules.pool.map((c) => rules.limit(c)));
  return (
    <div className="z-battle-decks" data-editing>
      <Heading kicker={base?.name} detail={`Pick ${rules.size} cards, up to ${most} of each.`}>
        Build your deck
      </Heading>
      {tabs.length > 1 && (
        <Choice
          label="Group"
          options={tabs.map((g) => ({ value: g, label: groups![g] }))}
          value={group ?? null}
          onChange={setTab}
        />
      )}
      <div className="z-deck-head">
        <button type="button" className="z-deck-link" onClick={() => setDeck([])}>
          Clear all
        </button>
        {base && (
          <button type="button" className="z-deck-link" onClick={() => setDeck([...base.cards])}>
            Reset
          </button>
        )}
        {chart}
      </div>
      <Scroller room={room.height}>{list(listed, true)}</Scroller>
      <div className="z-deck-dock">
        <b aria-live="polite">
          {deck.length}/{rules.size}
        </b>
        {short > 0 ? (
          <Button
            onClick={() =>
              setDeck(
                rules.fill(deck, {
                  prefer: base?.cards,
                  group: rules.mixes === 1 ? group : undefined,
                }),
              )
            }
          >
            Fill {short} more
          </Button>
        ) : (
          base && <Button onClick={() => setEditing(false)}>Done</Button>
        )}
        <Button primary disabled={short !== 0} onClick={play}>
          Play
        </Button>
      </div>
      {error && <Status error>{error}</Status>}
    </div>
  );
}

/** Keeps a long list and the controls under it on one screen. */
function Scroller({ room, children }: { room: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      const rest = document.body.getBoundingClientRect().height - el.offsetHeight;
      const most = `${Math.max(220, Math.floor(room - rest - 8))}px`;
      if (el.style.maxHeight !== most) el.style.maxHeight = most;
    };
    fit();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(fit);
    watch.observe(document.body);
    return () => watch.disconnect();
  }, [room]);
  return (
    <div ref={ref} className="z-deck-scroll" style={{ maxHeight: 320 }}>
      {children}
    </div>
  );
}
