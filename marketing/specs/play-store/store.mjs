// Google Play screenshots, feature graphic, and icon. `pnpm marketing render play-store` records
// the screens in takes.ts and renders them all.
import { COUNT, storefront, card, pic, brandColor } from '../../compose/index.mjs';

const screen = (name, slug) => [name, { still: `play-${name}`, slug }];
const captures = Object.fromEntries([
  screen('catalog'),
  screen('ur', 'royal-game-of-ur'),
  screen('afterletter', 'afterletter'),
  screen('hockey', 'hockey'),
  screen('cabbage', 'cabbage-watch'),
  screen('party', 'above-your-eyes'),
  screen('shared', 'bagh-chal'),
  screen('turns'),
]);

const screenshots = [
  { name: 'catalog', head: `${COUNT} games, from solitaire to hockey`, alt: `Zolvery's list of ${COUNT} games, with search and categories such as Board, Logic, Cards, and Word` },
  { name: 'ur', head: 'This board is about 4,500 years old', alt: 'A game of Royal Game of Ur between two players, with pieces on the board and four dice below' },
  { name: 'afterletter', head: 'Every letter you use changes', alt: 'Afterletter, spelling PLANET from letter tiles that each show the letter coming next' },
  { name: 'hockey', head: 'Pass across and score', alt: 'Three-on-three Hockey seen from above, with the puck near the goal' },
  { name: 'cabbage', head: 'Keep the goats off the cabbages', alt: 'A Cabbage Watch puzzle where gardeners block the paths goats take to the cabbages' },
  { name: 'party', head: 'Guess the word on your forehead', alt: 'Above Your Eyes showing the word Volcano, a timer, and Pass and Correct buttons' },
  { name: 'shared', head: 'Take turns on one phone', alt: 'Two players sharing one phone in Bagh-Chal, with tigers and goats on the board' },
  { name: 'turns', head: 'See every game waiting on you', alt: 'A list of games with friends, showing which ones are waiting for your turn' },
].map((s) => ({ ...s, shot: s.name }));

const css = `
.fg{width:100%;height:100%;background:${brandColor()};position:relative;overflow:hidden}
.fg .cardx{position:absolute;border-radius:20px;box-shadow:0 14px 36px rgba(10,20,70,.38)}
.fg h1{position:absolute;left:0;right:0;top:58px;text-align:center;color:#fff;font-size:66px}
`;
// A board centered on x, with its top at y.
const at = (name, w, x, y, turn = 0, crop) => card(pic(`play-board-${name}`, crop), `width:${w}px;left:${x - w / 2}px;top:${y}px;transform:rotate(${turn}deg)`);

const graphics = {
  icon: true,
  // Google Play may crop the edges, so the headline and the main board stay in the middle.
  feature: () => {
    const head = `${COUNT} games in one app`;
    return {
      head, css,
      alt: `${head}, above boards from Hockey, Royal Game of Ur, and Afterletter`,
      games: ['royal-game-of-ur', 'hockey', 'afterletter'],
      html: `<div class="fg"><h1>${head}</h1>
        ${at('hockey', 240, 190, 178, -7)}
        ${at('afterletter', 270, 822, 200, 7)}
        ${at('ur', 410, 512, 170)}
      </div>`,
    };
  },
};

export const { stills, videos, device } = storefront({ store: 'google', captures, screenshots, graphics });
