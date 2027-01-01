// Google Play screenshots, preview video, walkthrough demo, feature graphic, and icon. `pnpm marketing render
// play-store` records the screens and renders them all. The lineup is shared with the App Store.
import { COUNT, storefront, card, pic, brandColor } from '../../compose/index.mjs';
import { storeLineup } from '../store-lineup/lineup.mjs';

const { captures, screenshots, previews } = storeLineup('google');

// The walkthrough, part by part. Report and Block go on at the same table.
const visit = {
  play: { head: 'Play against the computer', slug: 'royal-game-of-ur' },
  online: { head: 'Invite a friend and take turns', slug: 'four-in-a-row' },
  report: { head: 'Report a player', enter: 'stay' },
  block: { head: 'Block a player', enter: 'stay' },
  delete: { head: 'Delete your account' },
};
for (const [name, { slug }] of Object.entries(visit)) captures[`visit-${name}`] = { take: `play-demo-${name}`, slug };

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
      alt: `${head}, above boards from Hockey, Royal Game of Ur, and Slybrook`,
      games: ['royal-game-of-ur', 'hockey', 'slybrook'],
      html: `<div class="fg"><h1>${head}</h1>
        ${at('hockey', 240, 190, 178, -7)}
        ${at('slybrook', 260, 868, 172, 6)}
        ${at('ur', 410, 512, 170)}
      </div>`,
    };
  },
};

const demos = {
  walkthrough: { music: 'sunday-porch', transition: 'push', scenes: Object.entries(visit).map(([name, { head, enter }]) => ({ shot: `visit-${name}`, head, enter })) },
};

export const { stills, videos, device } = storefront({ store: 'google', captures, screenshots, previews, demos, graphics });
