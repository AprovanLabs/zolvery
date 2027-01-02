import { voiceTake } from 'kit';

const moves = (list: string) => list.split(' ').map((m, i) => ({ seat: i % 2, move: ['move', m] }));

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
};
