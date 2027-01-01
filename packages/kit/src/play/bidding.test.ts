import { describe, expect, it } from 'vitest';
import {
  bidRange,
  openAuction,
  openBids,
  passBid,
  plainScore,
  raiseBid,
  readBid,
  signedScore,
} from './bidding';

describe('bids', () => {
  it('lists and reads bids', () => {
    expect(bidRange(60, 80, 10)).toEqual([60, 70, 80]);
    expect(bidRange(3, 2)).toEqual([]);
    expect(readBid(2, [1, 2])).toBe(2);
    expect(() => readBid('2', [1, 2])).toThrow();
    expect(() => readBid(3, [1, 2], 'Too high')).toThrow('Too high');
  });

  it('writes scores with signs', () => {
    expect([plainScore(-3), plainScore(4)]).toEqual(['−3', '4']);
    expect([signedScore(2), signedScore(0), signedScore(-1)]).toEqual(['+2', '0', '−1']);
  });
});

describe('auctions', () => {
  it('goes round until one bidder is left', () => {
    const a = openAuction(3, [1, 2, 3, 4], { first: 1 });
    expect(() => raiseBid(a, 0, 1)).toThrow();
    raiseBid(a, 1, 1);
    expect(openBids(a)).toEqual([2, 3, 4]);
    expect(() => raiseBid(a, 2, 1)).toThrow('Bid more than 1');
    raiseBid(a, 2, 2);
    passBid(a, 0);
    expect(a.turn).toBe(1);
    raiseBid(a, 1, 3);
    passBid(a, 2);
    expect(a).toMatchObject({ turn: null, high: 3, leader: 1, made: [null, 3, 2] });
    expect(openBids(a)).toEqual([]);
  });

  it('ends on the top bid or when everyone passes', () => {
    const a = openAuction(4, [1, 2]);
    raiseBid(a, 0, 2);
    expect(a).toMatchObject({ turn: null, leader: 0 });
    const b = openAuction(2, [1, 2]);
    passBid(b, 0);
    passBid(b, 1);
    expect(b).toMatchObject({ turn: null, leader: null, high: null });
  });

  it('can give each seat one turn', () => {
    const a = openAuction(3, [1, 2, 3], { once: true });
    raiseBid(a, 0, 1);
    passBid(a, 1);
    raiseBid(a, 2, 2);
    expect(a).toMatchObject({ turn: null, leader: 2 });
    const b = openAuction(3, [1, 2, 3], { once: true });
    raiseBid(b, 0, 1);
    raiseBid(b, 1, 2);
    passBid(b, 2);
    expect(b).toMatchObject({ turn: null, leader: 1 });
  });

  it('can force the last seat to bid', () => {
    const a = openAuction(3, [5, 6], { forced: true });
    passBid(a, 0);
    passBid(a, 1);
    expect(a).toMatchObject({ turn: null, leader: 2, high: 5 });
  });
});
