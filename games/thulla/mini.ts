import {
  cardName,
  countOf,
  defineMini,
  type MiniPart,
  miniBouts,
  miniShed,
  miniShedRecap,
  type PlayingCard,
  shedPlace,
  sortByTrump,
  suitName,
  suitOf,
  trickWinner,
} from 'zolvery';
import * as r from './rules';

const low = (c: PlayingCard) => cardName(c).toLowerCase();

export default defineMini<r.View>({
  accent: 'clay',
  watch: false,
  players: 3,
  view(v, ctx) {
    const { me, myTurn, result, watching } = ctx;
    if (v.over)
      return miniShedRecap(
        ctx,
        v.over.map((h) => sortByTrump(h, null)),
        v.out,
      );
    const cards = sortByTrump(v.cards, null);
    const options = r.options(v, cards);
    const past = !v.trick.length ? v.last : null;
    const plays = past ? past.plays : v.trick;
    const high = trickWinner(v.trick);
    const led = v.trick.length ? suitOf(v.trick[0].card) : null;
    const off = !!led && options.length > 0 && options[0][1] !== led;
    const best = past ? past.high : plays.length > 1 ? high!.seat : null;
    const t = miniBouts(ctx, {
      hand: cards,
      bouts: r.boutsOf(plays),
      single: true,
      tags: true,
      past: !!past,
      mark: (i) => plays[i].seat === best,
      attack: (c) => (options.includes(c) ? ['play', c] : null),
      verb: off && v.tricks ? 'Throw' : led ? 'Play' : 'Lead',
      about: (c) => [
        off && v.tricks > 0 && `{${high!.seat}} {${high!.seat}:take|takes} the trick`,
        !!led &&
          !off &&
          (trickWinner([...v.trick, { seat: me, card: c }])!.seat === me
            ? 'would be the highest card'
            : 'stays under the highest card'),
      ],
      most: Math.min(6, v.left.length - v.out.length),
      holds: Math.ceil(52 / v.left.length),
      label: past ? 'Last trick' : 'Trick',
    });
    const news = !past
      ? ''
      : past.taken !== null
        ? `{${past.taken}} took ${countOf(past.plays.length, 'card')}`
        : past.drew
          ? `{${past.high}} drew a card`
          : 'Trick cleared';
    let prompt = news;
    let brief = past ? (past.taken !== null ? 'Cards taken' : 'Trick cleared') : '';
    if (myTurn && !result) {
      if (v.moves === 0) {
        prompt = 'Lead the ace of spades';
        brief = 'Lead the ace';
      } else if (!led) {
        prompt = news ? `${news}. Lead any card` : 'Lead any card';
        brief = 'Lead any card';
      } else if (off && v.tricks) {
        prompt = `No ${suitName(led)}. Give {${high!.seat}} the trick`;
        brief = 'Throw any card';
      } else if (off) {
        prompt = 'No spades. Throw any card';
        brief = 'Throw any card';
      } else {
        prompt = `Follow suit with ${suitName(led)}`;
        brief = `Play ${suitName(led)}`;
      }
    } else if (!watching && shedPlace(v.out, me)) {
      prompt = 'You got away';
      brief = prompt;
    }
    const parts: MiniPart[] = [miniShed(ctx, v.left, v.out, { turn: v.turn }), ...t.parts];
    return {
      scores: v.left,
      unit: 'cards',
      prompt,
      brief: brief || undefined,
      a11y: {
        label: high
          ? `${countOf(v.trick.length, 'card')} in the trick. {${high.seat}'s} ${low(high.card)} is highest`
          : news || 'The table is empty',
        about: [v.tricks === 0 && 'the first trick is always thrown away'],
      },
      parts,
      moves: t.moves,
    };
  },
});
