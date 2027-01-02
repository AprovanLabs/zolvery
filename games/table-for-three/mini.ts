import { defineMini, MINI_INPUT, type MiniGroupItem, type Strength } from 'zolvery';

interface Seen {
  hosts: string[];
  size: number;
  guests: string[];
  seats: string[][];
  sure: string[];
  tries: number;
  off: number;
  level: Strength | null;
  phrases: string[][] | null;
}

const TRIES = 4;
const up = (w: string) => w.toUpperCase();
const tries = (n: number) => `${n} ${n === 1 ? 'try' : 'tries'}`;
const short = (w: string) => (w.length <= 24 ? w : `${w.slice(0, 21)}...`);

export default defineMini<Seen>({
  accent: 'sky',
  watch: false,
  things: {
    seat: {
      icon: 'word',
      aliases: ['seat guests', 'check seats', 'seat'],
      about: ['each guest makes a compound word or phrase with its host'],
    },
  },
  view(s, { myTurn, result, watching }) {
    const live = myTurn && !result && !watching;
    const left = TRIES - s.tries;
    const table = (h: string) => ({ label: `the ${h} table` });

    if (s.phrases) {
      const won = !!result?.winners.length;
      const phrases = s.phrases;
      return {
        prompt: won ? `Everyone seated in ${tries(s.tries)}` : 'Here is where everyone belonged',
        a11y: {
          label: won ? `Everyone seated in ${tries(s.tries)}` : 'Out of tries',
          about: s.hosts.map((h, t) => `${h}: ${phrases[t].join(', ')}`),
        },
        parts: [
          {
            a11y: 'Where everyone belongs',
            groups: {
              groups: s.hosts.map((h, t) => ({
                label: up(h),
                a11y: table(h),
                items: phrases[t].map((p) => ({ label: short(up(p)), a11y: p })),
              })),
            },
          },
        ],
      };
    }

    // Guests start out seated in the order they were dealt.
    const seats = s.tries
      ? s.seats
      : s.hosts.map((_, t) => s.guests.slice(t * s.size, (t + 1) * s.size));
    const item = (g: string): MiniGroupItem => ({
      label: up(g),
      value: g,
      fixed: s.sure.includes(g),
      a11y: { label: g, about: [s.sure.includes(g) && 'confirmed at this table'] },
    });
    const missed = `${s.off} guests at the wrong table`;
    return {
      score: `${left}/${TRIES}`,
      prompt: s.tries
        ? `${missed}. ${left === 1 ? 'One try' : tries(left)} left`
        : 'Swap guests so each pairs with its host',
      a11y: {
        label: `Seat ${s.size} guests with each of ${s.hosts.join(', ')}. ${tries(left)} left`,
        about: [
          s.tries > 0 && missed,
          s.sure.length > 0 && `confirmed: ${s.sure.join(', ')}`,
          'either word can come first, like sunflower or hot dog',
        ],
      },
      parts: [
        {
          a11y: 'Tables',
          groups: {
            groups: s.hosts.map((h, t) => ({
              label: up(h),
              a11y: table(h),
              items: seats[t].map(item),
            })),
            ...(live && {
              move: ['seat', MINI_INPUT] as [string, string],
              label: 'Check seats',
              change: s.tries > 0,
              does: { label: 'Seat the guests', thing: 'seat' },
            }),
          },
        },
      ],
    };
  },
});
