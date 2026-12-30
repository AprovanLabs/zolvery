# Buck Euchre

Four seats, each playing for themselves. Every score starts at 10, and **lower is better**.

The pack has 28 cards: 8, 9, 10, jack, queen, king, and ace in each suit. It's shuffled before every hand. Each seat gets five cards, dealt one at a time. The next five cards are the widow, dealt face down. The last three cards are out of play.

## The bid

Each seat bids once, in turn. A bid is a number of tricks from 1 to 5 and must be higher than any bid before it. A seat may pass instead. A bid of 5 ends the bidding. If every seat passes, the seat that bid first must take a bid of 1.

The high bidder may swap their whole hand for the widow once, without seeing it first. The cards given up are out of play. Then the high bidder names a trump suit and leads the first trick.

## Rank

Outside trump, cards rank 8, 9, 10, jack, queen, king, ace from low to high.

In trump, the jack of trump is highest. It's the right bower. Next is the left bower, the jack of the other suit of the same color: hearts with diamonds, spades with clubs. Then come the ace, king, queen, 10, 9, and 8 of trump. The left bower counts as trump in every way and no longer belongs to its printed suit.

## Tricks

You must follow the suit that was led if you can. Otherwise you may play any card. The highest trump wins the trick. If no trump was played, the highest card of the suit led wins. The winner leads the next trick.

## Scoring

- The high bidder who takes at least as many tricks as they bid subtracts the bid from their score. One who falls short adds the bid.
- Every other seat subtracts one for each trick taken. A seat that took none adds 1.

The first bid moves one seat along for the next hand.

The match ends when any score is 0 or below after a hand, or after 15 hands. The lowest score wins. If seats tie, the one that took more tricks in the last hand wins. Seats still tied share the win.

## Opponents

Bots see only their own cards and what has been played.

- **Easy** bids only with three or more trump and an ace or king, keeps its hand, and often plays loosely.
- **Medium** bids with two or more trump and an ace or king, swaps a very weak hand for the widow, and remembers which cards have been played.
- **Hard** imagines how the unseen cards might be dealt and plays those guesses out to choose its bid, trump, and cards. It swaps a weak hand for the widow.

The Most wins board counts each week's wins at online tables with at least two people.

On a keyboard, 1 to 5 bid or play a card and P passes. S, H, C, and D name trump, and W swaps for the widow.
