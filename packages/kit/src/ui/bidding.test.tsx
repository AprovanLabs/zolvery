import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { bidRange } from '../play/bidding';
import { BidPicker } from './bidding';
import { HandRecap } from './recap';

const none = () => {};

it('shows bids and waits for a choice', () => {
  const html = renderToStaticMarkup(<BidPicker bids={bidRange(0, 13)} onBid={none} />);
  expect(html.match(/<button/g)).toHaveLength(15);
  expect(html).toContain('--z-bid-cols:7');
  expect(html).toContain('Choose a bid');
});

it('greys out bids that are closed and every bid while idle', () => {
  const some = renderToStaticMarkup(
    <BidPicker bids={[1, 2, 3]} open={(n) => n > 1} start={2} onBid={none} onPass={none} />,
  );
  expect(some.match(/disabled/g)).toHaveLength(1);
  expect(some).toContain('Confirm 2');
  expect(some).toContain('Pass');
  const idle = renderToStaticMarkup(<BidPicker bids={[1, 2, 3]} start={2} onPass={none} />);
  expect(idle.match(/disabled/g)).toHaveLength(5);
});

it('asks for a suit and takes the only one that fits', () => {
  const ask = renderToStaticMarkup(
    <BidPicker bids={[1, 2]} suits={['S', 'H']} value={{ bid: 1 }} onBid={none} />,
  );
  expect(ask).toContain('Choose a suit');
  const only = renderToStaticMarkup(
    <BidPicker
      bids={[1, 2]}
      suits={(n) => (n === 1 ? ['H'] : ['S', 'H'])}
      value={{ bid: 1, suit: 'S' }}
      onBid={none}
    />,
  );
  expect(only).toContain('Confirm 1 in hearts');
});

it('bids at once when instant and steps through long ranges', () => {
  const quick = renderToStaticMarkup(<BidPicker bids={[1, 2]} instant onBid={none} />);
  expect(quick.match(/<button/g)).toHaveLength(2);
  const long = renderToStaticMarkup(<BidPicker bids={bidRange(60, 120)} onBid={none} />);
  expect(long).toContain('z-bid-steps');
  expect(long).toContain('Confirm 60');
});

it('sums up a hand', () => {
  const html = renderToStaticMarkup(
    <HandRecap
      title="You made it"
      columns={['Bid']}
      rows={[
        { seat: 0, values: [3], change: 30, total: 50 },
        { seats: [1, 2], name: 'Them', note: 'Short', values: [4], change: -40, total: -10 },
      ]}
      onNext={none}
    />,
  );
  expect(html).toContain('data-tone="good">+30');
  expect(html).toContain('data-tone="bad">−40');
  expect(html).toContain('Next hand');
  const low = renderToStaticMarkup(
    <HandRecap low rows={[{ seat: 0, change: 5 }]} waiting="Waiting" />,
  );
  expect(low).toContain('data-tone="bad"');
  expect(low).toContain('Waiting');
  expect(low).not.toContain('Total');
});
