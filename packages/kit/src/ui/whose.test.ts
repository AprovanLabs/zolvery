import { expect, it } from 'vitest';
import { type Standing, turnLine } from './whose';

const mine: Standing = { mine: true, up: [], others: ['Ada'], duel: true };
const theirs: Standing = { ...mine, mine: false, up: ['Ada'] };
const group: Standing = { mine: false, up: ['Ada'], others: ['Ada', 'Bo'], duel: false };
const line = (before: string, lead: string, after = '') => ({ before, lead, after });

it('says once that it is your turn', () => {
  expect(turnLine('Your turn. Drop a token.', mine)).toEqual(
    line('', 'Your turn', 'Drop a token.'),
  );
  expect(turnLine('Ada flipped 3 discs. Your turn.', mine)).toEqual(
    line('Ada flipped 3 discs.', 'Your turn'),
  );
  expect(turnLine('Your shot.', mine)).toEqual(line('', 'Your shot'));
  expect(turnLine('', mine)).toEqual(line('', 'Your turn'));
});

it('adds your turn only where the words leave it out', () => {
  expect(turnLine('Ada scored 9 in Fours.', mine)).toEqual(
    line('Ada scored 9 in Fours.', 'Your turn'),
  );
  expect(turnLine('Choose where to move.', mine)).toEqual(line('', '', 'Choose where to move.'));
  expect(turnLine('Ada leads first next hand.', { ...mine, together: true })).toEqual(
    line('', '', 'Ada leads first next hand.'),
  );
});

it('asks for the first move before an invitation goes out', () => {
  const opening = { ...mine, opening: true, inviting: true };
  expect(turnLine('Your turn. Drop a token.', opening)).toEqual(
    line('', 'Make the first move', 'Drop a token.'),
  );
  expect(turnLine('Drag to aim.', opening)).toEqual(
    line('', 'Make the first move', 'Drag to aim.'),
  );
  expect(turnLine('Take the first weight.', opening)).toEqual(
    line('', '', 'Take the first weight.'),
  );
});

it('says what play waits for without repeating a lone opponent', () => {
  expect(turnLine('Ada is playing…', theirs)).toEqual(line('', 'Waiting for their move'));
  expect(turnLine("Ada's turn.", theirs)).toEqual(line('', 'Waiting for their move'));
  expect(turnLine('Check! Ada is playing…', theirs)).toEqual(
    line('Check!', 'Waiting for their move'),
  );
  expect(turnLine('Ada is aiming…', theirs)).toEqual(line('', 'Waiting for them to aim'));
  expect(turnLine('Ada goes again…', theirs)).toEqual(line('', "They're going again"));
  expect(turnLine('You missed at B4.', theirs)).toEqual(
    line('You missed at B4.', 'Waiting for their move'),
  );
  expect(turnLine('You offer a double to 2…', theirs)).toEqual(line('', 'You offer a double to 2'));
  expect(turnLine('Ada is playing…', { ...theirs, inviting: true })).toEqual(
    line('', 'Waiting for them to join'),
  );
});

it('names who is up among several', () => {
  expect(turnLine('Ada is playing…', group)).toEqual(line('', 'Waiting for Ada'));
  expect(turnLine('Waiting for the others…', { ...group, up: ['Ada', 'Bo'] })).toEqual(
    line('', 'Waiting for the others'),
  );
  expect(turnLine('', { ...group, up: [] })).toEqual(line('', 'One moment'));
});
