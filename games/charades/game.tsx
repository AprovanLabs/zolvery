import {
  defineGame,
  type PartyChoices,
  PartyView,
  partyGame,
  promptBank,
  type ViewProps,
} from 'zolvery';
import text from './prompts.txt';

export const bank = promptBank(text, { mix: { hint: 'A little from every deck' } });

const one = (c: PartyChoices) => c.mode === 'one';

export const party = partyGame({
  name: 'Charades',
  description: 'Act out a secret prompt without a word while your team guesses.',
  bank,
  seconds: [60, 90, 120],
  startSeconds: 90,
  group: { players: [2, 12], scoring: ['teams', 'players', 'together'], open: true },
  rounds: [3, 5, 8],
  startRounds: 5,
  options: {
    mode: {
      label: 'Each turn',
      description: 'Act out one prompt you pick, or as many as you can before time runs out.',
      options: [
        { value: 'one', label: 'One prompt' },
        { value: 'many', label: 'Many prompts' },
      ],
    },
  },
  plan: (c) => (one(c) ? { choose: 3 } : { late: true }),
});

export const game = defineGame(party.rules);

export default function View({ move }: ViewProps<typeof game>) {
  return (
    <PartyView
      party={party}
      move={move}
      accent="rose"
      intro="No talking. Act it out while the others guess."
      how={(c) =>
        one(c)
          ? 'Privately pick one of three prompts, then act it out in silence.'
          : 'Act out as many prompts as you can in silence. Pass when you are stuck.'
      }
      getReady="Everyone watch the actor"
    />
  );
}
