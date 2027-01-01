import { expect, it } from 'vitest';
import { offensive, unfit } from './screen';

it('reads prose word by word', () => {
  for (const t of [
    "my mother's finest",
    'my mother finds',
    'the man who reads',
    'a bit chilly',
    'the rap is tight',
    'a hit, Leroy',
    'my therapist',
    'a class hole punch',
  ])
    expect(unfit(t), t).toBe(false);
  for (const t of [
    'what the fuck',
    'f u c k this',
    'fu ck',
    'mother fucker',
    'motherfucker',
    'kill yourself',
    'sieg heil',
    'sh1t',
    'fuuuuck',
    'you bastard',
  ])
    expect(unfit(t), t).toBe(true);
  // Names keep the stricter reading.
  expect(offensive('bigfu_ck')).toBe(true);
  expect(offensive('motherf')).toBe(true);
});
