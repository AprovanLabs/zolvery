// Google Play screenshots, preview video, walkthrough demo, feature graphic, and icon. `pnpm marketing render
// play-store` records the screens in the .ts files here and renders them all.
import { COUNT, storefront, card, pic, brandColor } from '../../compose/index.mjs';

const screen = (name, slug, take) => [name, { still: `play-${name}`, slug, ...(take ? { take: `play-film-${take}` } : {}) }];
const moving = (name, slug, take) => [name, { take: `play-film-${take}`, slug }];
// The walkthrough, part by part.
const visit = {
  open: { head: 'Open Zolvery' },
  browse: { head: 'Browse or search for a game' },
  play: { head: 'Play against the computer', slug: 'royal-game-of-ur' },
  online: { head: 'Invite a friend and take turns', slug: 'four-in-a-row' },
  report: { head: 'Report a player' },
  block: { head: 'Block a player' },
  delete: { head: 'Delete your account' },
};

const captures = Object.fromEntries([
  screen('catalog', undefined, 'catalog'),
  screen('ur', 'royal-game-of-ur', 'ur'),
  screen('afterletter', 'afterletter', 'after'),
  screen('hockey', 'hockey', 'hockey'),
  screen('cabbage', 'cabbage-watch', 'cabbage'),
  screen('party', 'above-your-eyes', 'party'),
  screen('shared', 'bagh-chal'),
  screen('turns'),
  moving('solitaire', 'klondike-solitaire', 'sollong'),
  moving('online', 'four-in-a-row', 'online'),
  ...Object.entries(visit).map(([name, { slug }]) => [`visit-${name}`, { take: `play-demo-${name}`, slug }]),
]);

const screenshots = [
  { name: 'catalog', head: `${COUNT} games, from solitaire to hockey`, alt: `Zolvery's list of ${COUNT} games, with search and categories such as Board, Logic, Cards, and Word` },
  { name: 'ur', head: 'This board is 4,500 years old', alt: 'A game of Royal Game of Ur between two players, with pieces on the board and four dice below' },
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

// 120 bpm, so two beats make a second. 54 beats and the end card come to 29.6 seconds.
const previews = {
  overview: { music: 'kitchen-table', scenes: [
    { shot: 'catalog', beats: 5, from: 0.3, speed: 1.2, head: `${COUNT} games in one app` },
    { shot: 'ur', beats: 8, from: 0.3, to: 'end-0.3', head: 'This board is 4,500 years old' },
    { shot: 'afterletter', beats: 8, from: 0.2, to: 'w2', head: 'Every letter you use changes' },
    { shot: 'hockey', beats: 8, from: 'end-4', head: 'Pass across and score' },
    { shot: 'cabbage', beats: 8, from: 0.3, to: 'end-0.4', head: 'Keep the goats off the cabbages' },
    { shot: 'party', beats: 5, from: 0.3, head: 'Guess the word on your forehead' },
    { shot: 'solitaire', beats: 5, from: 0.3, head: 'And yes, solitaire' },
    { shot: 'online', beats: 7, from: 0.2, to: 'end-0.5', head: 'Take turns with a friend' },
  ] },
};

const demos = {
  walkthrough: { music: 'sunday-porch', scenes: Object.entries(visit).map(([name, { head }]) => ({ shot: `visit-${name}`, head })) },
};

export const { stills, videos, device } = storefront({ store: 'google', captures, screenshots, previews, demos, graphics });
