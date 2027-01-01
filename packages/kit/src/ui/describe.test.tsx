import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import type { Observation } from '../api';
import { describeCell } from './describe';
import { Figure } from './figure';
import { Grid, Token } from './grid';

const match = { seats: [{ name: 'Ada' }, { name: 'Bo' }] } as unknown as Observation;

it('says what an unlabeled cell holds', () => {
  expect(describeCell({}, match)).toBeUndefined();
  expect(describeCell({ content: 7, note: 'x' }, match)).toBe('7, x');
  expect(describeCell({ content: <Figure name="boat" seat={1} />, last: true }, match)).toBe(
    'boat, Bo, last move',
  );
  expect(describeCell({ content: <Token seat={0} count={3} /> }, match)).toBe('piece, Ada, 3');
  expect(describeCell({ content: <Token color="dark" crowned /> }, null)).toBe(
    'dark crowned piece',
  );
  expect(describeCell({ content: <Figure name="cat" label="Tom" /> }, null)).toBe('Tom');
  expect(
    describeCell(
      {
        content: (
          <span>
            <Figure art="sea-lion" />
          </span>
        ),
        mark: 'dot',
      },
      null,
    ),
  ).toBe('sea lion, can move here');
  expect(describeCell({ seat: 2 }, null)).toBe('player 3');
});

it('keeps the name of a cell and leaves labeled cells alone', () => {
  const html = renderToStaticMarkup(
    <Grid columns={2} rows={1} cell={(i) => (i ? { content: 5, label: 'Five' } : 4)} />,
  );
  expect(html).toMatch(/aria-label="a1" aria-description="4"/);
  expect(html.match(/aria-description/g)).toHaveLength(1);
});
