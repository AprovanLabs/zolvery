import { voiceTake } from 'kit';

const moves = (list: string) => list.split(' ').map((m, i) => ({ seat: i % 2, move: ['move', m] }));

/** One page size and an unhurried pace for every take of the showcase. */
const showcase = { answers: 'accessibility/voice.json', w: 460, h: 620, rest: 0.7 };

export const takes = {
  ...voiceTake('voice-chess', 'chess', {
    answers: 'accessibility/voice.json',
    open: { settings: { color: 'white' } },
    log: moves('e2e4 e7e5'),
    lines: [
      { mark: 'play', say: 'Knight to f3', then: 'go', shows: 'Knight to f3' },
      { mark: 'ask', say: 'Bring out my bishop', then: 'ask', shows: '2: Bishop to c4' },
      { mark: 'pick', say: 'The second one', then: 'chose' },
      { mark: 'stop', say: 'Take the pawn with my knight', then: 'go', hold: 0.9 },
      { mark: 'cancel', say: 'Cancel', then: 'note', shows: 'Cancelled', hold: 1.5 },
      { say: 'Knight to c3', then: 'go', shows: 'Knight to c3' },
    ],
  }),
  ...voiceTake('showcase-ur', 'royal-game-of-ur', {
    ...showcase, open: { seed: 31 }, ahead: 37,
    lines: [
      { mark: 'roll', say: 'Go for the one that gets me another roll', then: 'go', shows: 'rosette' },
      { mark: 'hit', say: 'Knock their piece off the board', then: 'go', shows: 'capture' },
    ],
  }),
  ...voiceTake('showcase-chess', 'chess', {
    ...showcase, open: { settings: { color: 'white' } }, log: moves('e2e4 e7e5'),
    lines: [
      { mark: 'ask', say: 'Bring a knight out', then: 'ask', shows: '2: Knight to f3', hold: 3.2 },
      { mark: 'pick', say: 'The second one', then: 'chose' },
    ],
  }),
  ...voiceTake('showcase-around', 'color-claim', {
    ...showcase, open: { seed: 4 }, ahead: 13, navigate: true,
    lines: [
      { mark: 'claim', say: "I'll take the one that grabs the most", then: 'go', shows: 'Claim red heart' },
      { mark: 'best', say: 'Make the best move for me', then: 'note', hold: 3 },
      { mark: 'home', say: 'Go home', then: 'go' },
      { mark: 'browse', say: "Let's have a look at games played on a board", then: 'go', shows: 'Board' },
      { mark: 'open', say: 'Open Mancala', then: 'go', shows: 'Mancala' },
      { mark: 'start', say: 'Can we get this game going', then: 'go', shows: 'Start game' },
      { mark: 'sow', say: 'Give me the one with an extra turn', then: 'go', shows: 'pit 3' },
    ],
  }),
};
