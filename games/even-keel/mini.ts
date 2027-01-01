import {
  beats,
  cardName,
  countVotes,
  defineMini,
  type MiniA11y,
  type MiniArt,
  type MiniFace,
  type MiniPart,
  type MiniShape,
  type MiniSpot,
  type MiniStat,
  type MiniTap,
  miniTrick,
  type PlayingCard,
  rankValue,
  sortHand,
  suitName,
  suitOf,
  trickWinner,
} from 'zolvery';
import {
  type Done,
  GOAL,
  HAND,
  inRange,
  isSteady,
  LIMIT,
  legal,
  PER_LEG,
  type Range,
  type Statement,
  TRICKS,
  taken,
  tally,
  total,
  type View,
} from './rules';

// The figures `ROLES` in game.tsx gives each role. That table is part of the compiled rules.
const roleArt = (free: boolean): MiniArt =>
  free ? { name: 'eye', tone: 'bad' } : { name: 'anchor', tone: 'accent' };

const span = ([a, b]: Range) => `${a}–${b}`;
const spoken = ([a, b]: Range) => `${a} to ${b}`;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const low = (c: PlayingCard) => cardName(c).toLowerCase();
const record = ({ tricks, tipped }: { tricks: number; tipped: number }) =>
  `took ${plural(tricks, 'trick')}${tipped ? `, ${tipped} tipped` : ''}`;

/** What the cards still to come must add up to, or why the trick is lost. */
function needed([lo, hi]: Range, sum: number, left: number) {
  const a = Math.max(lo - sum, 2 * left);
  const b = Math.min(hi - sum, 9 * left);
  if (a > b) return { lost: sum + 2 * left > hi ? 'Too heavy' : 'Too light', need: '' };
  return { lost: '', need: a === b ? `${a}` : `${a}–${b}` };
}

function effect(range: Range, sum: number, left: number) {
  if (!left)
    return inRange(sum, range)
      ? `makes ${sum}, keeps it steady`
      : `makes ${sum}, tips it ${sum > range[1] ? 'too heavy' : 'too light'}`;
  const n = needed(range, sum, left);
  if (n.lost) return `makes ${sum}, ${n.lost.toLowerCase()} to save`;
  return `makes ${sum}, ${left === 1 ? 'last card needs' : `${left} cards left need`} ${n.need.replace('–', ' to ')}`;
}

const how = (d: Done) => (total(d.plays) > d.range[1] ? 'too heavy' : 'too light');
const told = (d: Done, i: number) =>
  `trick ${i + 1} came to ${total(d.plays)}, ${spoken(d.range)} safe, ${isSteady(d) ? 'steady' : how(d)}`;
const played = (d: Done) =>
  d.plays
    .map(
      (p) =>
        `{${p.seat}} ${rankValue(p.card)}${p.card[1] === d.plays[0].card[1] ? '' : ' off suit'}`,
    )
    .join(', ');

/** The cards of a trick in the order played. */
const cardsIn = (d: Done) => `in order: ${played(d)}`;

function saidOf(by: number, s: Statement) {
  const cite = s.trick != null ? `trick ${s.trick + 1}` : '';
  if (s.stance) {
    const k = s.stance.kind;
    return `{${by}} {${by}:${k}|${k}s} {${s.stance.target}}${cite ? ` after ${cite}` : ''}`;
  }
  return cite
    ? `{${by}} {${by}:say|says} {${by}} {${by}:were|was} stuck in ${cite}`
    : `{${by}} stayed quiet`;
}

/** What this player chose to see. `aim` is the card previewed on move `at`. */
interface Look {
  hide: boolean;
  preview: boolean;
  aim?: PlayingCard;
  at?: number;
}
const LOOK = { name: 'look', key: 'match' };

export default defineMini<View>({
  accent: 'sea',
  players: 4,
  watch: false,
  things: {
    suspect: { icon: 'challenge', aliases: ['accuse', 'blame', "don't trust"] },
    trust: { icon: 'defend', aliases: ['vouch for', 'believe'] },
    stuck: { icon: 'choose', aliases: ['had no better card', 'explain', 'no choice'] },
    quiet: { icon: 'pass', aliases: ['say nothing', 'no comment', 'pass'] },
    vote: {
      icon: 'challenge',
      aliases: ['vote for', 'accuse', 'pick'],
      caution: "Your vote can't be changed",
    },
  },
  view(v, ctx) {
    const { me, myTurn, result, watching, settings, seq } = ctx;
    const n = v.seats;
    const role = watching ? null : v.roles[me];
    const d = role && ctx.draft && typeof ctx.draft === 'object' ? ctx.draft : {};
    const look: Look = { hide: d.hide === true, preview: d.preview === true };
    // While the role is covered, nothing gives it away.
    const seen = !!role && !look.hide;
    const free = seen && role === 'stowaway';
    const cover = (to: string): MiniTap => ({
      to,
      ...(to === 'menu' ? { label: look.hide ? 'Show my role' : 'Hide my role' } : {}),
      draft: { ...look, hide: !look.hide },
      a11y: look.hide
        ? { label: 'Show my role', icon: 'choose', aliases: ['show role', 'uncover my role'] }
        : {
            label: 'Hide my role',
            icon: 'defend',
            aliases: ['hide role', 'cover my role'],
            about: ['keeps your role off the screen'],
          },
    });
    const kept = role ? { draft: LOOK } : {};
    const full = !!result || settings?.record === true;
    const count = v.done.length;
    const last: Done | undefined = v.done[count - 1];
    const { steady, tipped } = tally(v.done);
    const score = `${steady} of ${GOAL} steady tricks, ${tipped} of ${LIMIT} tipped`;
    const order = Array.from({ length: n }, (_, k) => (me + 1 + k) % n);
    const secret = role ? true : undefined;

    if (v.phase === 'play' && !result) {
      const range = v.ranges[count];
      const next: Range | undefined = v.ranges[count + 1];
      const cards = sortHand(v.cards, { low: true });
      const sum = total(v.trick);
      const left = n - v.trick.length;
      const led = v.trick[0] && suitOf(v.trick[0].card);
      const honest = legal(cards, v.trick, false);
      const open = legal(cards, v.trick, free);
      const now = needed(range, sum, left);
      const t = miniTrick(ctx, {
        hand: cards,
        trick: v.trick,
        play: (c) => ['play', c],
        legal: open,
        most: HAND,
        last,
      });
      const best = trickWinner(v.trick);
      const past = !v.trick.length ? last : undefined;
      const shown = past ? past.plays : v.trick;
      // A trick laid out in a cross leaves no room for both the gauge and the tally.
      const table: MiniPart = {
        a11y: t.parts[0].a11y,
        table: {
          look: 'row',
          most: n,
          piles: order.map((seat) => {
            const k = shown.findIndex((p) => p.seat === seat);
            const card = k < 0 ? null : shown[k].card;
            const won = past?.winner === seat;
            return {
              seat,
              card: card && k === 0 ? { card, sub: 'Led' } : card,
              won,
              a11y: {
                label: card
                  ? `{${seat}} played the ${low(card)}`
                  : `{${seat}} {${seat}:have|has} yet to play`,
                about: [k === 0 && 'led', won && 'took the trick'],
              },
            };
          }),
        },
      };
      const aim: PlayingCard | null =
        myTurn && look.preview && d.at === seq && open.includes(d.aim) ? d.aim : null;
      const moves: MiniTap[] = myTurn
        ? cards.flatMap((c, i): MiniTap[] => {
            if (!open.includes(c)) return [];
            const after = sum + rankValue(c);
            const wins = !best || beats(c, best.card, led);
            const closes = left === 1;
            const ok = closes && inRange(after, range);
            const tries = look.preview && c !== aim;
            return [
              {
                to: `hand:${i}`,
                ...(tries
                  ? {
                      draft: { ...look, aim: c, at: seq },
                      news: `The ${low(c)} ${effect(range, after, left - 1)}`,
                    }
                  : { move: ['play', c] as [string, PlayingCard] }),
                a11y: {
                  label: `${tries ? 'Preview' : led ? 'Play' : 'Lead'} the ${low(c)}`,
                  icon: tries ? ('choose' as const) : ('card' as const),
                  about: [
                    effect(range, after, left - 1),
                    !honest.includes(c) ? 'ignores suit' : !!led && suitOf(c) !== led && 'off suit',
                    !!led &&
                      (wins
                        ? closes
                          ? 'takes the trick and leads next'
                          : 'would take the trick so far'
                        : 'would not take the trick'),
                    closes && ok && steady + 1 === GOAL && 'the sixth steady trick, the crew wins',
                    closes &&
                      !ok &&
                      tipped + 1 === LIMIT &&
                      'the third tipped trick, brings on the vote',
                  ],
                },
              },
            ];
          })
        : [];

      if (myTurn && role) {
        moves.push(cover('voyage:0'), {
          to: 'menu',
          label: look.preview ? 'Play cards at once' : 'Preview cards first',
          draft: { ...look, preview: !look.preview },
          a11y: look.preview
            ? {
                label: 'Stop previewing cards',
                icon: 'card',
                aliases: ['stop previewing', 'preview off', 'play cards at once'],
              }
            : {
                label: 'Preview cards before playing',
                icon: 'choose',
                aliases: ['preview', 'preview cards', 'preview on'],
                about: ['the first choice of a card shows what it would do, the second plays it'],
              },
        });
        if (aim)
          moves.push({
            to: 'stats:1',
            draft: look,
            a11y: { label: 'Undo the preview', icon: 'undo', aliases: ['put it back'] },
          });
      }

      const face = (card: PlayingCard): MiniFace => {
        if (card === aim) return { card, on: true, sub: 'Play' };
        if (!myTurn || left !== 1 || !open.includes(card)) return { card };
        const ok = inRange(sum + rankValue(card), range);
        return { card, sub: ok ? 'Steady' : 'Tips' };
      };
      const recap = last ? `${total(last.plays)} is ${isSteady(last) ? 'steady' : 'tipped'}` : '';
      let prompt: string;
      if (!led)
        prompt = myTurn
          ? last
            ? `${recap}. You lead`
            : free
              ? 'Tip 3 tricks. You lead'
              : 'Keep 6 tricks steady. You lead'
          : last
            ? `${recap}. {${last.winner}} took it`
            : 'One player is the stowaway';
      else if (!myTurn)
        prompt = now.lost
          ? `${now.lost} to save`
          : left === 1
            ? `Last card needs ${now.need}`
            : `${left} cards left need ${now.need}`;
      else {
        const suit = suitOf(honest[0]) === led;
        const head = !suit
          ? `No ${suitName(led)}`
          : free && honest.length < cards.length
            ? `${suitName(led)[0].toUpperCase()}${suitName(led).slice(1)} led`
            : `Follow ${suitName(led)}`;
        prompt = `${head}. ${now.lost ? `${now.lost} to save` : left === 1 ? `Need ${now.need}` : `${left} cards need ${now.need}`}`;
      }

      const would = aim ? sum + rankValue(aim) : sum;
      if (aim) {
        const then = needed(range, would, left - 1);
        const what =
          left === 1
            ? inRange(would, range)
              ? 'Keeps it steady'
              : 'Tips it'
            : then.lost
              ? `${then.lost} to save`
              : `${left === 2 ? 'Last card needs' : `${left - 1} cards need`} ${then.need}`;
        prompt = `${what}. Tap again to play`;
      } else if (myTurn && look.preview)
        prompt = `Preview a card${led && !now.lost ? `. ${left === 1 ? 'Need' : `${left} cards need`} ${now.need}` : led ? `. ${now.lost} to save` : ''}`;

      const stats: MiniStat[] = [
        { label: 'Safe', value: span(range), a11y: `Safe range ${spoken(range)}` },
        aim
          ? { label: 'Would be', value: would, tone: 'accent', a11y: `Total would be ${would}` }
          : { label: 'Total', value: sum, a11y: `Total so far ${sum}` },
        ...(next
          ? [{ label: 'Next', value: span(next), a11y: `Next safe range ${spoken(next)}` }]
          : []),
      ];
      const voyage: MiniStat[] = [
        ...(role && look.hide
          ? [{ label: 'Hidden', mark: 'lock' as const, a11y: 'Your role is hidden' }]
          : role
            ? [
                {
                  label: free ? 'Stowaway' : 'Crew',
                  art: roleArt(free),
                  a11y: free ? 'You are the stowaway' : 'You are crew',
                },
              ]
            : []),
        {
          label: 'Steady',
          value: steady,
          of: GOAL,
          art: 'boat',
          a11y: `${steady} of ${GOAL} steady tricks`,
        },
        { label: 'Tipped', value: tipped, of: LIMIT, a11y: `${tipped} of ${LIMIT} tipped tricks` },
      ];
      const goal = !seen
        ? !!role && 'your role is hidden'
        : free
          ? `you are the stowaway: tip ${LIMIT} tricks and survive the vote, you may ignore suit`
          : `you are crew: land ${GOAL} steady tricks or find the stowaway`;
      const history = full
        ? v.done
            .slice(0, -1)
            .map((d, i) => `${i + 1}: ${isSteady(d) ? 'steady' : 'tipped'}`)
            .join(', ')
        : '';
      return {
        private: secret,
        ...kept,
        prompt,
        a11y: {
          label: aim
            ? `Previewing the ${low(aim)}: ${effect(range, would, left - 1)}`
            : `Trick ${count + 1} of ${TRICKS}, safe range ${spoken(range)}, total ${sum}. ${score}`,
          about: [
            goal,
            !!led &&
              (now.lost
                ? `${now.lost.toLowerCase()} to save`
                : `${left === 1 ? 'last card needs' : `${left} cards left need`} ${now.need.replace('–', ' to ')}`),
            next && `next safe range ${spoken(next)}`,
            last &&
              `last trick: ${total(last.plays)} was ${isSteady(last) ? 'steady' : 'tipped'}, {${last.winner}} took it`,
            history
              ? `earlier tricks ${history}`
              : count === PER_LEG && !led && 'fresh cards for the second leg',
          ],
        },
        parts: [
          { id: 'voyage', a11y: 'Voyage', stats: voyage },
          { a11y: 'Gauge', stats },
          table,
          ...(watching
            ? []
            : [{ a11y: 'Your hand', hand: { cards: cards.map(face), most: HAND } }]),
        ],
        moves,
      };
    }

    // Discussion, vote, and the end: one row for each player.
    const out = v.outcome;
    const culprit = v.roles.indexOf('stowaway');
    const tips = v.done.flatMap((d, i) => (isSteady(d) ? [] : [i]));
    const talking = myTurn && v.phase === 'talk';
    const voting = myTurn && v.phase === 'vote';
    const rows = [me, ...order.slice(0, -1)];
    const W = 300;
    const H = 38;
    const top = out || result ? 0 : 30;
    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    if (top) {
      // Who took each tipped trick, and which way it went.
      const w = 78;
      shapes.push({ text: 'Tipped', at: [32, 12], size: 13, fill: 'muted' });
      tips.forEach((i, k) => {
        const x = 66 + w * k;
        const d = v.done[i];
        shapes.push(
          {
            text: `${i + 1} ${how(d) === 'too heavy' ? 'high' : 'low'}`,
            at: [x + 26, 12],
            size: 13,
            fill: 'ink',
          },
          { piece: { seat: d.winner }, at: [x + 62, 12], size: 20 },
        );
        spots.push({
          id: `t${i}`,
          r: [x, 0, w, 26],
          label: `Trick ${i + 1}`,
          a11y: {
            label: told(d, i),
            about: [`{${d.winner}} took it`, full && cardsIn(d)],
          },
        });
      });
    }
    const about = (s: number): MiniA11y['about'] => [
      ...tips
        .filter((i) => v.done[i].winner === s)
        .slice(0, 2)
        .map((i) => `took trick ${i + 1}, ${how(v.done[i])}`),
      full && record(taken(v.done, s)),
      !out && v.phase === 'vote' && v.acted[s] && 'has voted',
    ];
    rows.forEach((s, k) => {
      const y = top + k * H;
      const cy = y + H / 2 - 2;
      const said = v.said[s];
      const can = (talking || voting) && s !== me;
      const lit = out
        ? s === culprit
        : v.phase === 'talk'
          ? v.turn === s
          : v.votes[me] === s && !watching;
      shapes.push({
        rect: [2, y + 1, W - 4, H - 6, 10],
        fill: lit ? 'hold' : can ? 'paper' : 'soft',
        ...(can || lit ? { line: 'ink' as const, width: 1.8 } : {}),
      });
      shapes.push({ piece: { seat: s }, at: [24, cy], size: 26 });
      const text = (t: string, x: number, fill: 'ink' | 'muted' = 'ink', size = 14) =>
        shapes.push({ text: t, at: [x, cy], size, fill });
      const target = (o: number, x: number) =>
        shapes.push({ piece: { seat: o }, at: [x, cy], size: 22 });
      let label = `{${s}}`;
      let facts = about(s)!;
      if (out) {
        const got = countVotes(v.votes, s);
        shapes.push({ art: roleArt(s === culprit), at: [54, cy], size: 22 });
        text(s === culprit ? 'Stowaway' : 'Crew', 106);
        label = `{${s}} {${s}:were|was} ${s === culprit ? 'the stowaway' : 'crew'}`;
        const b = v.votes[s];
        if (b !== null) {
          text('voted', 174, 'muted', 12);
          target(b, 210);
          if (got) text(plural(got, 'vote'), 263, 'muted', 12);
          facts = [
            b !== null && `voted for {${b}}`,
            `got ${plural(got, 'vote')}`,
            record(taken(v.done, s)),
          ];
        } else {
          const r = taken(v.done, s);
          text(plural(r.tricks, 'trick'), 210, 'muted', 13);
          facts = [record(r)];
        }
      } else {
        if (said) {
          label = saidOf(s, said);
          const cite = said.trick != null ? `T${said.trick + 1}` : '';
          if (said.stance) {
            text(said.stance.kind === 'suspect' ? 'Suspects' : 'Trusts', 90);
            target(said.stance.target, 150);
            if (cite) text(`after trick ${said.trick! + 1}`, 222, 'muted', 12);
          } else
            text(
              cite ? `Stuck in trick ${said.trick! + 1}` : 'Stayed quiet',
              110,
              cite ? 'ink' : 'muted',
            );
        } else if (v.phase === 'talk') {
          if (v.turn === s && s === me && seen) {
            shapes.push({ art: roleArt(free), at: [56, cy], size: 24 });
            text(`${free ? 'Stowaway' : 'Crew'}: your turn`, 146);
          } else if (v.turn === s) text('Speaking…', 90);
          else if (full) text(record(taken(v.done, s)).replace('took ', ''), 120, 'muted', 13);
          label =
            v.turn === s ? `{${s}} {${s}:are|is} speaking` : `{${s}} {${s}:have|has} yet to speak`;
        } else {
          const mine = tips.filter((i) => v.done[i].winner === s);
          if (s === me && role && !seen) text('Role hidden', 120, 'muted', 13);
          else if (s === me && role) {
            shapes.push({ art: roleArt(free), at: [56, cy], size: 24 });
            text(free ? 'You are the stowaway' : 'You are crew', 146);
          } else if (full) text(record(taken(v.done, s)).replace('took ', ''), 120, 'muted', 13);
          else if (mine.length)
            text(
              `Took tipped ${mine.length > 1 ? 'tricks' : 'trick'} ${mine.map((i) => i + 1).join(', ')}`,
              120,
              'muted',
              13,
            );
        }
        if (v.phase === 'vote' && v.acted[s])
          shapes.push({ piece: { mark: 'check' }, at: [282, cy], size: 14 });
      }
      spots.push({
        id: `p${s}`,
        r: [2, y + 1, W - 4, H - 6],
        label: `{${s}}`,
        a11y: { label, about: facts },
      });
    });
    const board: MiniPart = {
      a11y: out ? 'Roles revealed' : v.phase === 'talk' ? 'Discussion' : 'Players',
      scene: { width: W, height: top + rows.length * H - 3, shapes, spots },
    };

    if (out || result) {
      const who = `{${culprit}} {${culprit}:were|was} the stowaway`;
      const news = !out
        ? 'The game ended early'
        : out.home
          ? `The crew sailed home. ${who}`
          : out.named === null
            ? `The vote was tied. ${who}`
            : out.side === 'crew'
              ? `The vote found the stowaway: {${culprit}}`
              : `The vote named {${out.named}}. ${who}`;
      return {
        prompt: out ? who : news,
        a11y: {
          label: `${news}. ${score}`,
          about: tips.map((i) => `${told(v.done[i], i)}, taken by {${v.done[i].winner}}`),
        },
        parts: [board],
      };
    }

    const others = order.slice(0, -1);
    const moves: MiniTap[] = [];
    const parts: MiniPart[] = [];
    const goal = !seen
      ? !!role && 'your role is hidden'
      : free
        ? 'you are the stowaway: turn the vote toward someone else'
        : 'you are crew: work out who the stowaway is';
    const proof = (i: number) => told(v.done[i], i);

    if (talking) {
      for (const o of others) {
        const base = { to: `scene:p${o}`, ask: `What do you think of {${o}}?` };
        moves.push(
          {
            ...base,
            label: 'Suspect',
            move: ['speak', { stance: { kind: 'suspect', target: o }, trick: null }],
            a11y: { label: `Suspect {${o}}`, thing: 'suspect', about: about(o) },
          },
          {
            ...base,
            label: 'Trust',
            move: ['speak', { stance: { kind: 'trust', target: o }, trick: null }],
            a11y: { label: `Trust {${o}}`, thing: 'trust', about: about(o) },
          },
        );
        // One tipped trick as proof keeps the menu to a page.
        const theirs = tips.filter((i) => v.done[i].winner === o);
        const i = (theirs.length ? theirs : tips)[(theirs.length || tips.length) - 1];
        moves.push({
          ...base,
          label: `Suspect after trick ${i + 1}`,
          move: ['speak', { stance: { kind: 'suspect', target: o }, trick: i }],
          a11y: {
            label: `Suspect {${o}} after trick ${i + 1}`,
            thing: 'suspect',
            about: [`${proof(i)}, taken by {${v.done[i].winner}}`, full && cardsIn(v.done[i])],
          },
        });
      }
      for (const i of tips)
        moves.push({
          to: 'choices:stuck',
          label: `Stuck in trick ${i + 1} (${how(v.done[i])})`,
          ask: 'Which trick were you stuck in?',
          move: ['speak', { stance: null, trick: i }],
          a11y: {
            label: `Say you were stuck in trick ${i + 1}`,
            thing: 'stuck',
            about: [proof(i), full && cardsIn(v.done[i])],
          },
        });
      moves.push({
        to: 'choices:quiet',
        move: ['speak', {}],
        a11y: { label: 'Stay quiet', thing: 'quiet' },
      });
    }
    if (voting)
      for (const o of others) {
        const said = v.said[o];
        moves.push({
          to: `scene:p${o}`,
          confirm: true,
          label: 'Name as stowaway',
          ask: `Name {${o}} as the stowaway?`,
          move: ['vote', o],
          a11y: {
            label: `Name {${o}} as the stowaway`,
            thing: 'vote',
            about: [!!said && saidOf(o, said), ...about(o)!].slice(0, 5),
          },
        });
      }

    if (myTurn && role) moves.push(cover('menu'));

    parts.push(board);
    if (talking)
      parts.push({
        a11y: 'Other statements',
        choices: {
          cols: 2,
          items: [
            { id: 'stuck', label: 'I was stuck' },
            { id: 'quiet', label: 'Stay quiet' },
          ],
        },
      });
    const waiting = v.acted.filter((a) => !a).length;
    const ballot = watching ? null : v.votes[me];
    return {
      private: secret,
      ...kept,
      prompt:
        v.phase === 'talk'
          ? talking
            ? 'Pick a player to speak about'
            : `{${v.turn}} is speaking`
          : voting
            ? v.talk
              ? free
                ? 'Stowaway, turn the vote away'
                : 'Who is the stowaway?'
              : 'Talk it over. Who is the stowaway?'
            : ballot !== null
              ? `You voted for {${ballot}}`
              : `Waiting for ${plural(waiting, 'vote')}`,
      a11y: {
        label:
          v.phase === 'talk'
            ? `${tipped} tricks tipped, so ${GOAL} steady is out of reach. Discussion before the vote`
            : 'Vote for the stowaway. Votes are secret and a tie lets the stowaway go',
        about: [goal, ...tips.map((i) => `${proof(i)}, taken by {${v.done[i].winner}}`)],
      },
      parts,
      moves,
    };
  },
});
