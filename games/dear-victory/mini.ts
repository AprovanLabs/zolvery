import { defineMini, type MiniFace, type MiniMove, type MiniPart, miniGrid } from 'zolvery';
import { over, points, type State, type Taken, TRICKS, totals, winning } from './rules';

const face = (c: number, more: Partial<MiniFace> = {}): MiniFace => ({
  label: `${c}`,
  a11y: { label: `${c}`, value: c },
  ...more,
});

const told = (t: Taken, at: number) =>
  `{${t.winner}} took ${points(t.prize)}${
    at < TRICKS - 1 ? `, {${1 - t.winner}} got the ${winning(t)}` : ''
  }`;

export default defineMini<State>({
  scored: true,
  accent: 'stone',
  watch: false,
  things: {
    win: { icon: 'score', aliases: ['take it', 'win the trick'] },
    duck: { icon: 'discard', aliases: ['duck', 'let it go', 'give it up'] },
    lead: { icon: 'card' },
  },
  view(s, { me, myTurn, result, watching }) {
    const them = 1 - me;
    const at = s.done.length;
    const last: Taken | undefined = s.done[at - 1];
    const ended = !!result || over(s);
    const round = s.length > 1 ? `Round ${s.round + 1} of ${s.length}. ` : '';

    const track: MiniPart = {
      id: 'prizes',
      directions: false,
      a11y: 'Prizes in order',
      ...miniGrid(
        1,
        TRICKS,
        (i) => {
          const t = s.done[i];
          const p = s.prizes[i];
          return {
            text: `${p}`,
            tint: t ? t.winner : i === at && !ended ? 'hold' : undefined,
            a11y: t
              ? `Trick ${i + 1}: {${t.winner}} took ${points(p)}`
              : `Trick ${i + 1}: ${points(p)}`,
          };
        },
        { look: 'tiles' },
      ),
    };
    const row = (seat: number): MiniPart => ({
      id: `cards${seat}`,
      directions: false,
      a11y: `{${seat}'s} cards: ${s.hands[seat].join(', ')}`,
      ...miniGrid(
        1,
        TRICKS,
        (i) => {
          const c = s.hands[seat][i];
          return c ? { text: `${c}`, tint: seat, a11y: `${c}` } : null;
        },
        { look: 'tiles' },
      ),
    });

    const past = !s.led && last ? last : null;
    const prize = past && ended ? past.prize : (s.prizes[at] ?? 0);
    const trick: MiniPart = {
      a11y: past ? 'Last trick' : 'Trick',
      table: {
        trick: past
          ? [
              { seat: past.leader, card: face(past.cards[0]) },
              { seat: 1 - past.leader, card: face(past.cards[1]) },
            ]
          : s.led
            ? [{ seat: s.leader, card: face(s.led) }]
            : [],
        winner: past ? past.winner : undefined,
        center: {
          label: past && !ended ? 'Next' : 'Prize',
          value: prize,
          look: 'prize',
          a11y: `${past && !ended ? 'The next' : 'This'} trick is worth ${points(prize)}`,
        },
      },
    };

    if (ended) {
      const [a, b] = totals(s);
      return {
        a11y: {
          label: `Final score: {0} ${a}, {1} ${b}`,
          about: [last && told(last, at - 1)],
        },
        parts: last ? [track, trick] : [track],
      };
    }

    const mine = s.hands[me];
    const theirs = s.hands[them];
    const later = s.prizes.slice(at + 1);
    const final = at === TRICKS - 1;
    const fresh = last && last.winner !== me ? winning(last) : 0;
    const parts: MiniPart[] = [track, row(them), trick];
    if (watching) parts.push(row(me));
    else
      parts.push({
        a11y: 'Your hand',
        hand: {
          cards: mine.map((c) =>
            c === fresh
              ? face(c, {
                  tone: 'accent',
                  a11y: { label: `${c}`, value: c, about: ['just received'] },
                })
              : face(c),
          ),
          most: TRICKS,
          look: 'tiles',
        },
      });

    const moves: MiniMove[] = myTurn
      ? mine.map((c, i) => {
          const to = `hand:${i}`;
          const move: [string, number] = ['play', c];
          if (!s.led) {
            const beat = theirs.filter((x) => x > c).length;
            return {
              to,
              move,
              a11y: {
                label: `Lead the ${c}`,
                thing: 'lead',
                value: c,
                about: [
                  beat
                    ? `{${them}} {${them}:have|has} ${beat} higher card${beat === 1 ? '' : 's'}`
                    : `nothing beats it, wins ${points(prize)}`,
                  !final && `if it wins, {${them}} {${them}:get|gets} the ${c}`,
                ],
              },
            };
          }
          const wins = c > s.led;
          return {
            to,
            move,
            a11y: {
              label: `Play the ${c}`,
              thing: wins ? 'win' : 'duck',
              value: c,
              about: wins
                ? [`wins ${points(prize)}`, !final && `gives {${them}} the ${c}`]
                : [`gives up ${points(prize)}`, !final && `you get the ${s.led}`],
            },
          };
        })
      : [];

    const opened = !last && s.before ? s.history[s.round - 1] : null;
    const news = last
      ? told(last, at - 1)
      : opened
        ? `Round ${s.round}: {${me}} ${opened[me]}, {${them}} ${opened[them]}`
        : '';
    let prompt = news;
    if (myTurn)
      prompt = s.led
        ? mine[mine.length - 1] < s.led
          ? `Nothing beats the ${s.led}`
          : mine[0] > s.led
            ? `Any card beats the ${s.led} for ${prize}`
            : `Beat the ${s.led} for ${prize}, or let it go`
        : last
          ? `${news}. Lead`
          : opened
            ? `Round ${s.round + 1}. Lead a card`
            : `Lead a card for ${points(prize)}`;

    return {
      private: false,
      prompt,
      a11y: {
        label: `${round}Trick ${at + 1} of ${TRICKS}, worth ${points(prize)}.${
          s.led ? ` {${s.leader}} led the ${s.led}.` : ''
        }`,
        about: [
          news,
          later.length > 0 && `prizes after this: ${later.join(', ')}`,
          `{${them}} {${them}:have|has} ${theirs.join(', ')}`,
          watching && `{${me}} {${me}:have|has} ${mine.join(', ')}`,
        ],
      },
      parts,
      moves,
    };
  },
});
