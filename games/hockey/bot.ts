import { depth, LINE, MID, sport, target, W } from './rink';

export const choose = sport.bot({
  canShoot(_, { side, me }, quick) {
    const out = W - LINE - depth(side, me.x);
    const angle = Math.abs(me.y - MID) / Math.max(60, out);
    return quick ? angle < 1.6 : angle < 1.5 && out > 90;
  },
  // Weaker players sometimes shoot at the goalie's side.
  shoot: (s, h) =>
    h.smart
      ? h.go(h.me.x, h.me.y, 0, 'main')
      : h.aim(target(h.side), MID + (s.k[1 - h.side].y < MID ? -50 : 50), 'main'),
  // A pass across the ice opens the net.
  worth: (s, h, i, far) => (Math.abs(s.p[i].y - h.me.y) > 150 && far < 450 ? 90 : 0),
});
