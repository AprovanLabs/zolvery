// How computer-run runners play, whether they fill a seat or a place beside one.
import {
  clampTo,
  gapBetween as gap,
  type Point,
  type SportSide,
  type SportSpot,
  type Strength,
  squadLeaders,
} from 'zolvery';
import { CX, DEEP, field, H, home, MID, RING, reading, SCREEN, SIZE, spotOn, W } from './field';
import {
  active,
  atBase,
  burst,
  CARRY,
  CUT,
  flagOf,
  holder,
  LEVELS,
  land,
  lane,
  type Mind,
  prize,
  push,
  RANGE,
  RATE,
  RUN,
  receivers,
  room,
  run,
  SIDES,
  type State,
  sideOf,
  spare,
  sport,
  TEAM,
  TOUCH,
  toss,
  tossWorth,
} from './play';

const { at, depth, way } = field;

export const RAID = 1;
export const CARRYING = 2;
export const GUARD = 3;
export const CHASE = 4;
export const RESCUE = 5;
export const SUPPORT = 6;
export const RETREAT = 7;
export const COVER = 8;
export const WAIT = 9;

export interface Skill {
  /** Share of full speed going forward and chasing. */
  speed: number;
  chase: number;
  /** Steps before reacting to an intruder or a grab. */
  think: number;
  /** How well it dodges, from 0 to 1. */
  dodge: number;
  /** How well it cuts off a runner, from 0 to 1. */
  read: number;
  /** Chance of using a dash well. */
  dash: number;
  /** Chance of taking a good toss. */
  pass: number;
  /** How well the team works together, from 0 to 1. */
  team: number;
  /** How far off its guarding is. */
  loose: number;
}

/** The skill of runners nobody steers. */
export const MATE: Skill = {
  speed: 0.92,
  chase: 0.9,
  think: 12,
  dodge: 0.8,
  read: 0.75,
  dash: 0.4,
  pass: 0.75,
  team: 0.8,
  loose: 18,
};

export const SKILL: Record<Strength, Skill> = {
  easy: {
    speed: 0.88,
    chase: 0.78,
    think: 30,
    dodge: 0.5,
    read: 0.4,
    dash: 0.2,
    pass: 0.45,
    team: 0.3,
    loose: 40,
  },
  medium: {
    speed: 0.91,
    chase: 0.84,
    think: 24,
    dodge: 0.72,
    read: 0.65,
    dash: 0.33,
    pass: 0.72,
    team: 0.68,
    loose: 30,
  },
  hard: {
    speed: 0.95,
    chase: 0.91,
    think: 16,
    dodge: 0.9,
    read: 0.88,
    dash: 0.48,
    pass: 0.95,
    team: 0.88,
    loose: 16,
  },
};

/** How each side's runners play, by `s.level`. */
const BY_LEVEL = [MATE, ...LEVELS.map((l) => SKILL[l])];

/** A steady number from 0 to 1 for this runner and moment. */
export function chance(s: State, i: number, salt = 0, span = 45) {
  let n = Math.imul(Math.floor((s.t + i * 17 + salt * 7) / span) + 1, 0x9e3779b1);
  n ^= Math.imul(i * 31 + salt + 1, 0x85ebca6b);
  n ^= Math.imul(Math.round(s.luck[1] * 100) * 101 + Math.round(s.luck[2] * 100) + 1, 0xc2b2ae35);
  n = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d);
  n ^= n >>> 13;
  return (n >>> 0) / 4294967296;
}

const guards = (m: Mind) => m.j === GUARD || m.j === CHASE || m.j === COVER;
const attacks = (m: Mind) => m.j === RAID || m.j === SUPPORT || m.j === WAIT || m.j === CARRYING;

/** Where a defender may stand near (x, y), outside its own flag's circle. */
function post(s: State, side: SportSide, x: number, y: number): SportSpot {
  const b = field.home(side);
  const spot = { x, y };
  const least = RING + SIZE + 8;
  if (atBase(flagOf(s, side))) {
    let d = gap(spot, b);
    if (d < least) {
      if (d < 1) {
        spot.x = b.x + way(side);
        d = 1;
      }
      spot.x = b.x + ((spot.x - b.x) / d) * least;
      spot.y = b.y + ((spot.y - b.y) / d) * least;
    }
  }
  if (depth(side, spot.x) > CX - 25) spot.x = at(side, CX - 25);
  const to = land(s).stand(clampTo(spot.x, 30, W - 30), clampTo(spot.y, 35, H - 35), SIZE + 6);
  return depth(side, to.x) > CX - 20 ? spotOn(land(s), side, CX - 25, to.y) : to;
}

function set(s: State, i: number, j: number, o: number, to: SportSpot, v = 1) {
  const m = s.mind[i];
  const map = land(s);
  if (
    map.room(to.x, to.y) < SIZE ||
    to.x < SIZE ||
    to.y < SIZE ||
    to.x > W - SIZE ||
    to.y > H - SIZE
  )
    to = map.stand(to.x, to.y, SIZE + 2);
  const r = map.route(s.p[i], to);
  m.j = j;
  m.o = o;
  m.x = Math.round(to.x);
  m.y = Math.round(to.y);
  m.a = Math.round(r.x);
  m.b = Math.round(r.y);
  m.v = Math.round(v * 100);
}

/** How much sooner than runner `i` any defender reaches points along the way to `to`. */
function danger(s: State, i: number, to: SportSpot, r: SportSpot & { far: number }, pace: number) {
  const side = sideOf(i);
  const p = s.p[i];
  const first = gap(p, r);
  let cost = 0;
  for (const j of TEAM[1 - side]) {
    const q = s.p[j];
    if (!active(s, j) || depth(1 - side, q.x) > CX + 40) continue;
    let worst = Infinity;
    for (const u of [0.3, 0.6, 0.9]) {
      const d = r.far * u;
      let c: SportSpot;
      if (d <= first) {
        const k = d / (first || 1);
        c = { x: p.x + (r.x - p.x) * k, y: p.y + (r.y - p.y) * k };
      } else {
        const k = (d - first) / (r.far - first || 1);
        c = { x: r.x + (to.x - r.x) * k, y: r.y + (to.y - r.y) * k };
      }
      const margin = gap(q, c) - (d * RUN) / pace;
      if (margin < worst) worst = margin;
    }
    if (worst < 90) cost += (90 - Math.max(-100, worst)) * 1.6;
  }
  return cost;
}

/** The safest way home for runner `i`. */
export function exitFor(s: State, i: number, k: Skill): SportSpot {
  const side = sideOf(i);
  const p = s.p[i];
  const m = s.mind[i];
  const map = land(s);
  const x = at(side, CX - 30);
  const pace = RUN * (prize(s, side).has === i ? CARRY : 1);
  const ways = reading(map).exits[side].slice();
  const y = clampTo(p.y, 50, H - 50);
  if (map.room(x, y) >= SIZE + 10 && map.clear(x - 20, y, x + 20, y, SIZE + 10))
    ways.push({ x, y });
  let best: SportSpot = ways[0];
  let top = Infinity;
  for (const to of ways) {
    const r = map.route(p, to);
    let cost = r.far + danger(s, i, to, r, pace) * k.dodge;
    if ((m.j === CARRYING || m.j === RETREAT) && Math.abs(m.y - to.y) < 40) cost -= 110;
    if (cost < top) {
      top = cost;
      best = to;
    }
  }
  return best;
}

const gatesOf = (s: State, side: SportSide) => reading(land(s)).gates[1 - side];

/** The index of the place in `list` nearest `y`. */
function nearestIn(list: SportSpot[], y: number) {
  let best = 0;
  for (let n = 1; n < list.length; n++)
    if (Math.abs(list[n].y - y) < Math.abs(list[best].y - y)) best = n;
  return best;
}

/** A point on lane `l` of the half `side` attacks. */
function gate(s: State, side: SportSide, l: number, n: number, p: SportSpot): SportSpot {
  const [outer, inner] = gatesOf(s, side);
  const a = outer.at[l] ?? outer.at[0];
  if (n === 0) return a;
  // From the middle lane, go round on the side the runner is on.
  const y = Math.abs(a.y - MID) < 60 ? MID + (p.y < MID ? -130 : 130) : a.y;
  return inner.at[nearestIn(inner.at, y)];
}

const laneOf = (s: State, side: SportSide, p: SportSpot) => nearestIn(gatesOf(s, side)[0].at, p.y);

function pickLane(s: State, i: number, k: Skill, avoid?: number) {
  const side = sideOf(i);
  const p = s.p[i];
  const ways = gatesOf(s, side)[0].at;
  let best = 0;
  let top = -Infinity;
  for (let l = 0; l < ways.length; l++) {
    const a = gate(s, side, l, 0, p);
    const b = gate(s, side, l, 1, p);
    let v = -gap(p, a) * 0.9 + chance(s, i, l + 4, 600) * 110;
    v += (Math.min(260, room(s, side, a)) + Math.min(260, room(s, side, b))) * k.dodge;
    if (s.mind[i].j === RAID && l === s.mind[i].l) v += 200;
    if (l === avoid) v -= 400;
    if (v > top) {
      top = v;
      best = l;
    }
  }
  return best;
}

function raid(s: State, i: number, k: Skill, avoid?: number) {
  const side = sideOf(i);
  const p = s.p[i];
  const m = s.mind[i];
  const flag = field.goal(side);
  const into = depth(1 - side, p.x);
  const [outer, inner] = gatesOf(s, side);
  if (m.j !== RAID) m.l = pickLane(s, i, k, avoid);
  else if (into > outer.d + 40 && (s.t + i * 5) % 40 < 8) {
    // Change lanes before committing when the chosen one fills up.
    if (room(s, side, gate(s, side, m.l, 0, p)) < 150) m.l = pickLane(s, i, k, avoid);
  }
  let to: SportSpot = flag;
  if (into > outer.d + 20) to = gate(s, side, m.l, 0, p);
  else if (into > inner.d + 20) to = gate(s, side, m.l, 1, p);
  if (into < outer.d + 40 && room(s, side, flag) > 280 && lane(s, side, p, flag) > 140) to = flag;
  set(s, i, RAID, -1, to);
}

/** Where a defender should meet runner `o`. */
export function intercept(s: State, i: number, o: number, k: Skill): SportSpot {
  const side = sideOf(i);
  const p = s.p[i];
  const q = s.p[o];
  const d = gap(p, q);
  const v = RUN * k.chase;
  const carrying = flagOf(s, side).has === o;
  const lead = Math.min(0.6, d / v) * (0.3 + k.read * 0.7);
  const near = { x: q.x + q.vx * lead, y: q.y + q.vy * lead };
  if (carrying && k.read > 0.3 && d > 80) {
    // Meet them on their way to the line.
    const map = land(s);
    const goal = spotOn(map, side, CX, clampTo(q.y + q.vy * 0.25, 60, H - 60));
    const legs = map.path(q, goal);
    let gone = 0;
    for (let n = 0; n + 1 < legs.length; n++) {
      const a = legs[n];
      const b = legs[n + 1];
      const len = gap(a, b);
      for (let u = 30; u <= len + 29; u += 30) {
        const f = Math.min(1, u / (len || 1));
        const c = { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
        const theirs = (gone + len * f) / (RUN * CARRY);
        const mine = Math.max(0, gap(p, c) - TOUCH * 0.6) / v;
        if (mine <= theirs) {
          const to = { x: near.x + (c.x - near.x) * k.read, y: near.y + (c.y - near.y) * k.read };
          return map.clear(p.x, p.y, to.x, to.y) ? to : c;
        }
      }
      gone += len;
    }
  }
  return near;
}

/** Where to wait for a toss from the carrier. */
function outlet(s: State, i: number, c: number, k: Skill): SportSpot {
  const side = sideOf(i);
  const p = s.p[i];
  const q = s.p[c];
  const m = s.mind[i];
  const far = depth(side, q.x) - CX;
  let best: SportSpot = { x: p.x, y: p.y };
  let top = -Infinity;
  const spots: SportSpot[] = [];
  const map = land(s);
  for (const off of [-220, -110, 0, 110, 220]) {
    const y = clampTo(q.y + off, 50, H - 50);
    spots.push(spotOn(map, side, CX - 30, y, SIZE + 10));
    if (far > RANGE - 40) spots.push(map.stand(at(side, CX + far - 200), y, SIZE + 10));
  }
  if (m.j === SUPPORT) spots.push({ x: m.x, y: m.y });
  for (const c2 of spots) {
    const d = gap(q, c2);
    let v = -Math.max(0, d - (RANGE - 60)) * 1.8 - gap(p, c2) * 0.6;
    v += clampTo(spare(s, side, q, c2), -80, 80) * 1.6 * (0.4 + k.dodge);
    v += home(side, c2) ? 140 : Math.min(220, room(s, side, c2)) * 0.7;
    if (d < 110) v -= 150;
    if (m.j === SUPPORT && gap(m, c2) < 20) v += 60;
    if (v > top) {
      top = v;
      best = c2;
    }
  }
  return best;
}

/** Hands out a job to every runner of `side`. */
export function plan(s: State, side: SportSide, k: Skill) {
  const foe = 1 - side;
  const mine = flagOf(s, side);
  const theirs = prize(s, side);
  const base = field.home(side);
  const carrier = holder(theirs);
  const thief = holder(mine);
  const team = TEAM[side].filter((i) => active(s, i));
  const frozen = TEAM[side].filter((i) => (s.p[i].stun ?? 0) > 50);
  const intruders = TEAM[foe].filter(
    (j) => active(s, j) && home(side, s.p[j]) && j !== thief && s.deep[j] >= k.think,
  );
  const foesUp = TEAM[foe].filter((j) => active(s, j)).length;
  const left = team.filter((i) => i !== carrier);
  const take = (i: number) => left.splice(left.indexOf(i), 1);
  const best = (cost: (i: number) => number) => {
    let b = -1;
    let top = Infinity;
    for (const i of left) {
      const c = cost(i);
      if (c < top) {
        top = c;
        b = i;
      }
    }
    if (b >= 0) take(b);
    return b;
  };
  // Runners steered by someone the team should play around.
  const leaders = squadLeaders(s, side);
  const led = (i: number) => leaders.includes(sport.seatOf(s, i));
  const asking = (i: number) => !!s.seats[sport.seatOf(s, i)]?.ask;

  if (carrier >= 0) {
    if (theirs.has === carrier) set(s, carrier, CARRYING, -1, exitFor(s, carrier, k));
    else set(s, carrier, CARRYING, -1, s.p[carrier], 0.3);
  }

  // Defense.
  const diff = s.scores[side] - s.scores[foe];
  const late = s.clock < 30 * RATE && !s.extra;
  let want = 1;
  if (thief >= 0) {
    want = carrier >= 0 ? (asking(carrier) && left.length < 2 ? 0 : 1) : 2;
    // Someone stranded on the other half leaves the chase to those at home.
    const back = left.filter((i) => depth(side, s.p[i].x) < CX + 60).length;
    const most = k.team < 0.4 ? 1 : 2;
    if (want === 2) want = Math.min(left.length, Math.min(1, left.length - back) + most);
    // A raider close to the other flag races for it.
    const racing = left.filter((i) => depth(foe, s.p[i].x) < DEEP).length;
    if (want > 1 && racing) want = Math.max(1, Math.min(want, left.length - racing));
  } else if (carrier < 0) {
    const deepest = Math.min(CX, ...intruders.map((j) => depth(side, s.p[j].x)));
    if (intruders.length >= 2 || (intruders.length === 1 && deepest < SCREEN + 40 && k.team > 0.5))
      want = 2;
    if (intruders.length === 0 && (foesUp === 0 || (late && diff < 0))) want = 0;
    if (late && diff > 0) want = 2;
    // Keep one runner going forward, unless the last one standing has to hold the fort.
    const alone = left.length === 1 && intruders.length > 0 && home(side, s.p[left[0]]);
    if (!alone) want = Math.min(want, Math.max(0, left.length - 1));
  }

  const guardCost = (i: number, to: SportSpot) => {
    const p = s.p[i];
    const m = s.mind[i];
    let c = gap(p, to);
    if (!home(side, p)) c += 150 + (depth(side, p.x) - CX);
    if (guards(m)) c -= 220;
    if (attacks(m)) c += home(side, p) ? 60 : 160;
    if (thief >= 0 && depth(foe, p.x) < DEEP) c += 600;
    if (asking(i)) c += 300;
    return c;
  };

  const defenders: number[] = [];
  for (let n = 0; n < want && left.length; n++) {
    const to = thief >= 0 ? s.p[thief] : intruders.length ? s.p[intruders[0]] : base;
    defenders.push(best((j) => guardCost(j, to)));
  }
  if (thief >= 0 && defenders.length > 1) {
    // Whoever stands between the thief and the line goes for them.
    const c = s.p[thief];
    const ahead = { x: at(side, Math.min(CX, depth(side, c.x) + 140)), y: c.y };
    const cost = (i: number) =>
      gap(s.p[i], ahead) + gap(s.p[i], c) * 0.5 - (s.mind[i].j === CHASE ? 60 : 0);
    defenders.sort((a, b) => cost(a) - cost(b) || a - b);
  }

  const threats = intruders.slice().sort((a, b) => gap(s.p[a], base) - gap(s.p[b], base) || a - b);
  const defend = (i: number, n: number) => {
    const p = s.p[i];
    const off = (chance(s, i, 3, 120) * 2 - 1) * k.loose;
    if (thief >= 0) {
      const c = s.p[thief];
      if (mine.has >= 0 && !mine.fed && mine.age < k.think) return set(s, i, GUARD, -1, p, 0.3);
      if (mine.flight && n === 0) {
        // Run into the path of the toss.
        const u = clampTo(gap(p, mine) / 400, 0.2, 0.8);
        return set(s, i, CHASE, thief, {
          x: mine.x + (c.x - mine.x) * u,
          y: mine.y + (c.y - mine.y) * u,
        });
      }
      if (n === 0 || gap(p, c) < 160) return set(s, i, CHASE, thief, intercept(s, i, thief, k));
      // The others cover the likeliest receiver, or double up.
      let r = -1;
      let top = 0;
      for (const j of receivers(s, thief)) {
        const v = tossWorth(s, thief, j);
        if (v > top) {
          top = v;
          r = j;
        }
      }
      if (r >= 0 && n === 1) {
        const q = s.p[r];
        const u = home(foe, q) ? 0.55 : 0.7;
        return set(s, i, COVER, r, post(s, side, c.x + (q.x - c.x) * u, c.y + (q.y - c.y) * u));
      }
      return set(s, i, CHASE, thief, intercept(s, i, thief, k));
    }
    const o = threats[n] ?? (n > 0 && threats.length ? threats[0] : -1);
    if (o >= 0 && n >= threats.length) {
      // Double up from the other side.
      const q = s.p[o];
      if (gap(p, q) < 220) return set(s, i, CHASE, o, intercept(s, i, o, k));
      return set(
        s,
        i,
        GUARD,
        o,
        post(
          s,
          side,
          base.x + (q.x - base.x) * 0.5,
          base.y + (q.y - base.y) * 0.5 + (q.y < MID ? 70 : -70),
        ),
      );
    }
    if (o >= 0) {
      const q = s.p[o];
      const d = gap(p, q);
      const e = gap(q, base) || 1;
      const between = gap(p, base) < e + 20;
      const was = s.mind[i].j === CHASE && s.mind[i].o === o;
      const keen = 0.6 + k.read * 0.5;
      const reach = (defenders.length > 1 ? 230 : 160) * keen + (was ? 60 : 0);
      if (
        d < reach ||
        e < 240 * keen ||
        (!between && e < 400 * keen) ||
        (s.deep[o] > 240 && d < reach * 1.5)
      )
        return set(s, i, CHASE, o, intercept(s, i, o, k));
      const out = Math.max(RING + SIZE + 10, Math.min(e - 90, e * 0.6));
      return set(
        s,
        i,
        GUARD,
        o,
        post(
          s,
          side,
          base.x + ((q.x - base.x) / e) * out,
          base.y +
            ((q.y - base.y) / e) * out +
            off +
            (q.y < MID ? 1 : -1) * clampTo((0.8 - k.team) * 160, 0, 80),
        ),
        0.9,
      );
    }
    // Watch whoever is likeliest to come in.
    const watch = TEAM[foe]
      .filter((j) => active(s, j) && !threats.includes(j))
      .sort((a, b) => depth(side, s.p[a].x) - depth(side, s.p[b].x) || a - b);
    const w = watch[Math.max(0, n - threats.length)];
    const y = w === undefined ? MID : MID + (s.p[w].y - MID) * 0.6;
    const out = n === 0 ? SCREEN - 65 : SCREEN + 70;
    set(
      s,
      i,
      GUARD,
      -1,
      post(s, side, at(side, out), y + off + (n ? (y < MID ? 120 : -120) : 0)),
      0.7,
    );
  };
  for (let n = 0; n < defenders.length; n++) defend(defenders[n], n);

  // Rescue a frozen teammate when someone is close enough.
  for (const f of frozen) {
    if (!left.length) break;
    const q = s.p[f];
    const i = sport.nearest(s, side, q, (j) => left.includes(j));
    if (i < 0) continue;
    const d = gap(s.p[i], q);
    const was = s.mind[i].j === RESCUE && s.mind[i].o === f;
    const open = room(s, side, q);
    const worth = 480 + (was ? 120 : 0) + (left.length > 1 ? 80 : -80);
    const safe = open > Math.max(130, d * 0.6) - (was ? 60 : 0);
    if (safe && d < worth && (d / RUN) * RATE < (s.p[f].stun ?? 0)) {
      take(i);
      set(s, i, RESCUE, f, q);
    }
  }

  if (carrier >= 0) {
    const called = asking(carrier);
    const i = best(
      (j) =>
        gap(s.p[j], s.p[carrier]) -
        (s.mind[j].j === SUPPORT ? 100 : 0) +
        (called && led(j) ? 400 : 0),
    );
    if (i >= 0) set(s, i, SUPPORT, carrier, outlet(s, i, carrier, k));
    for (const j of left) {
      const p = s.p[j];
      if (called || (!home(side, p) && i >= 0 && gap(p, s.p[carrier]) < RANGE + 100)) {
        const o = outlet(s, j, carrier, k);
        set(s, j, SUPPORT, carrier, o);
      } else if (!home(side, p)) set(s, j, RETREAT, -1, exitFor(s, j, k));
      else set(s, j, GUARD, -1, post(s, side, at(side, SCREEN + 60), MID), 0.7);
    }
    return;
  }

  // Attack. Whoever is already furthest in leads.
  const rally = left.some(asking);
  const lead = best((i) => {
    const m = s.mind[i];
    const p = s.p[i];
    let c = gap(p, field.goal(side));
    if (m.j === RAID) c -= 200;
    if (asking(i)) c += 600;
    if (led(i) && s.deep[i] < -150) c += 250;
    if (led(i) && !home(side, p)) c -= 100;
    return c;
  });
  if (lead < 0) return;
  const lp = s.p[lead];
  const guardsUp = TEAM[foe].filter((j) => active(s, j) && home(foe, s.p[j])).length;
  const ours = team.filter((j) => !home(side, s.p[j])).length;
  const shaken = (i: number) => {
    const p = s.p[i];
    if (home(side, p)) return false;
    const m = s.mind[i];
    const risk = room(s, side, p);
    const into = depth(foe, p.x);
    if (m.j === RETREAT) return risk < 280 || into > CX - 120;
    if (into < SCREEN - 40) return false;
    if (p.cool > 0 && risk < 220) return true;
    // Outnumbered with a defender closing in: pull back and try again.
    return guardsUp > ours && risk < 150 && p.rest > 30 && into > SCREEN + 40;
  };
  if (shaken(lead)) set(s, lead, RETREAT, -1, exitFor(s, lead, k));
  else if (home(side, lp) && s.mind[lead].j === RETREAT && s.deep[lead] > -50)
    set(s, lead, RETREAT, -1, spotOn(land(s), side, CX - 60, lp.y), 0.6);
  else raid(s, lead, k);
  const used = led(lead) && !home(side, lp) ? laneOf(s, side, lp) : s.mind[lead].l;
  for (const i of left) {
    const p = s.p[i];
    const m = s.mind[i];
    const into = depth(foe, lp.x);
    if (!rally && shaken(i)) {
      set(s, i, RETREAT, -1, exitFor(s, i, k));
      continue;
    }
    // A second raider goes in down another lane once the first has drawn the defense.
    const go =
      (m.j === RAID && !home(side, p)) ||
      rally ||
      (into < CX - 20 &&
        (foesUp < 2 ||
          (k.team > 0.4 && (guardsUp <= 1 || foesUp < 3 || chance(s, i, 9, 300) < k.team)))) ||
      (home(side, lp) && s.deep[i] < -240 && led(lead));
    if (go) {
      raid(s, i, k, used);
      continue;
    }
    // Wait by the lane farthest from the one in use.
    const ways = gatesOf(s, side)[0].at;
    const last = ways.length - 1;
    const l = used * 2 === last ? (p.y < MID ? 0 : last) : used * 2 < last ? last : 0;
    const g = gate(s, side, l, 0, p);
    set(s, i, WAIT, lead, spotOn(land(s), side, CX - 40, g.y), 0.8);
  }
}

const TURNS: Point[] = [0, 0.4, -0.4, 0.8, -0.8, 1.25, -1.25, 1.8, -1.8, 2.5, -2.5].map((a) => [
  Math.cos(a),
  Math.sin(a),
]);

/** Bends a push away from defenders. */
function dodge(s: State, i: number, dir: Point, k: Skill, bold: number, through: boolean): Point {
  const side = sideOf(i);
  const p = s.p[i];
  const m = Math.sqrt(dir[0] * dir[0] + dir[1] * dir[1]);
  if (m < 0.1 || k.dodge <= 0) return dir;
  const near = TEAM[1 - side].filter(
    (j) => active(s, j) && gap(p, s.p[j]) < 230 && depth(1 - side, s.p[j].x) < CX + 60,
  );
  if (!near.length) return dir;
  const ux = dir[0] / m;
  const uy = dir[1] / m;
  const v = RUN * k.speed * (prize(s, side).has === i ? CARRY : 1);
  const sp = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
  // In a narrow way there is little room to weave, so press on.
  const tight = land(s).room(p.x + ux * 50, p.y + uy * 50) < 55;
  if (tight && through) bold = Math.max(bold, 1.8);
  let best: Point = dir;
  let top = -Infinity;
  const map = land(s);
  for (const [c, sn] of TURNS) {
    const dx = ux * c - uy * sn;
    const dy = ux * sn + uy * c;
    let score = c * 100 * bold;
    if (sp > 60) score += ((p.vx * dx + p.vy * dy) / sp) * 25;
    const end = { x: p.x + dx * v * 0.4, y: p.y + dy * v * 0.4 };
    if (end.x < SIZE || end.x > W - SIZE || end.y < SIZE || end.y > H - SIZE) score -= 120;
    else if (!map.clear(p.x, p.y, end.x, end.y, SIZE - 8)) score -= 90;
    else if (map.grounds.length) score += (map.pace(end.x, end.y) - 1) * 80;
    let worst = 0;
    for (const j of near) {
      const q = s.p[j];
      let fx = q.x + q.vx * 0.08;
      let fy = q.y + q.vy * 0.08;
      const chase = s.slip[j] > 0 ? 0 : (RUN * 0.85) / 10;
      for (let n = 1; n <= 5; n++) {
        const ex = p.x + dx * v * n * 0.1;
        const ey = p.y + dy * v * n * 0.1;
        if (depth(side, ex) < CX) break;
        const gx = ex - fx;
        const gy = ey - fy;
        const d = Math.sqrt(gx * gx + gy * gy) || 1;
        const hurt = Math.max(0, TOUCH + 60 - d) * (1.3 - n * 0.12);
        if (hurt > worst) worst = hurt;
        fx += (gx / d) * chase;
        fy += (gy / d) * chase;
      }
    }
    // Keep off the edges, where there is nowhere left to go.
    const edge = Math.min(end.y, H - end.y);
    if (edge < 90 && !tight) score -= (90 - edge) * 0.8;
    score -= worst * 3.2 * k.dodge;
    if (score > top) {
      top = score;
      best = [dx * m, dy * m];
    }
  }
  return best;
}

export interface Move {
  dx: number;
  dy: number;
  v: number;
  dash: boolean;
  toss: number;
}

/** The push along the planned way. */
function follow(s: State, i: number, ease: number): Point {
  const p = s.p[i];
  const m = s.mind[i];
  if (m.a === m.x && m.b === m.y) return push(p, m.x, m.y, ease);
  const via = { x: m.a, y: m.b };
  if (gap(p, via) < 14) {
    const r = land(s).route(p, m);
    return push(p, r.x, r.y, 0);
  }
  return push(p, m.a, m.b, 0);
}

/** What runner `i` does this step to carry out its job. */
export function think(s: State, i: number, k: Skill): Move {
  const side = sideOf(i);
  const p = s.p[i];
  const m = s.mind[i];
  const out: Move = { dx: 0, dy: 0, v: (m.v / 100) * k.speed, dash: false, toss: -1 };
  const ready = p.rest === 0 && s.slip[i] === 0;
  const beat = (s.t + i * 3) % 6 === 0;
  // Runners at a chosen difficulty show its habits.
  const own = k !== MATE;
  let dir: Point;
  const map = land(s);

  if (m.j === CHASE && m.o >= 0 && active(s, m.o)) {
    const q = s.p[m.o];
    const d = gap(p, q);
    const mine = flagOf(s, side);
    out.v = k.chase;
    // Slower hands take longer to react.
    const fresh = mine.has === m.o ? !mine.fed && mine.age < k.think : s.deep[m.o] < k.think;
    if (own && fresh && !mine.flight) return out;
    if (mine.flight && mine.recv === m.o) dir = follow(s, i, 0);
    else if (d < 100 && map.clear(p.x, p.y, q.x, q.y))
      dir = push(p, q.x + q.vx * 0.12, q.y + q.vy * 0.12, 0);
    else if (own && map.clear(p.x, p.y, q.x, q.y)) {
      const to = intercept(s, i, m.o, k);
      const off = (chance(s, i, 3, 90) * 2 - 1) * k.loose;
      if (depth(side, to.x) > CX - 10) to.x = at(side, CX - 10);
      const y = to.y + off;
      dir = map.clear(p.x, p.y, to.x, y) ? push(p, to.x, y, 0) : push(p, q.x, q.y, 0);
    } else dir = follow(s, i, 0);
    if (
      ready &&
      beat &&
      d < 120 &&
      d > 60 &&
      home(side, p) &&
      q.cool === 0 &&
      map.clear(p.x, p.y, q.x, q.y)
    )
      out.dash = chance(s, i, 1, 30) < k.dash;
    else if (ready && beat && k.team < 0.4 && d < 175 && d > 150 && home(side, p))
      // Careless defenders dive in too early.
      out.dash = chance(s, i, 1, 30) < 0.5;
    [out.dx, out.dy] = dir;
    return out;
  }

  const through = m.j === RAID || m.j === CARRYING || m.j === RESCUE || m.j === RETREAT;
  dir = follow(s, i, through ? 0 : 50);
  if (m.j === GUARD && own) {
    const off = (chance(s, i, 3, 120) * 2 - 1) * k.loose;
    const y = clampTo(m.y + off, 40, H - 40);
    if (m.a === m.x && m.b === m.y && map.room(m.x, y) >= SIZE) dir = push(p, m.x, y, 50);
  }

  if (through || m.j === SUPPORT) {
    const f = prize(s, side);
    const toFlag = gap(p, field.goal(side));
    const toLine = depth(side, p.x) - CX;
    // Careless runners take the straight way home.
    if (own && m.j === CARRYING && k.dodge < 0.65 && chance(s, i, 6, 240) < 0.65 - k.dodge) {
      const x = at(side, CX - 30);
      if (map.clear(p.x, p.y, x, p.y)) dir = push(p, x, p.y, 0);
    }
    if (p.cool < 10 && toLine > (m.j === RAID ? 10 : -20)) {
      const bold =
        m.j === CARRYING
          ? toLine < 90
            ? 2.5
            : 1.5
          : m.j === RAID && toFlag < 130
            ? 2.2
            : m.j === RESCUE
              ? 1.4
              : 0.9;
      dir = dodge(s, i, dir, k, bold, through);
    }
    const j = sport.nearest(s, 1 - side, p, (n) => active(s, n) && home(1 - side, s.p[n]));
    const risk = j < 0 ? 999 : gap(p, s.p[j]);

    if (m.j === CARRYING && f.has === i) {
      if (f.age > k.think && beat) {
        for (const t of s.seats)
          if (
            t.ask &&
            t.side === side &&
            receivers(s, i).includes(t.on) &&
            lane(s, side, p, s.p[t.on]) > CUT
          )
            out.toss = t.on;
        if (out.toss < 0 && f.age > k.think + 12 && chance(s, i, 2, 40) < k.pass) {
          let top = risk < 150 ? 150 : 330;
          for (const r of receivers(s, i)) {
            if (spare(s, side, p, s.p[r]) < (risk < 110 ? -5 : 25 * k.dodge)) continue;
            const v = tossWorth(s, i, r) - Math.min(200, risk) * 0.8;
            if (v > top) {
              top = v;
              out.toss = r;
            }
          }
        }
      }
      if (ready && beat && chance(s, i, 4, 20) < k.dash + 0.3 * k.team) {
        if (toLine < 130 && toLine > 40 && risk < 200) out.dash = true;
        else if (risk < 115 && j >= 0) {
          // Cut across the defender's path to wrong-foot them.
          const q = s.p[j];
          const gx = (q.x - p.x) / (risk || 1);
          const gy = (q.y - p.y) / (risk || 1);
          const m2 = Math.sqrt(dir[0] * dir[0] + dir[1] * dir[1]) || 1;
          if (chance(s, i, 8, 60) < k.dodge && (gx * dir[0] + gy * dir[1]) / m2 > 0.5) {
            let turn = gx * dir[1] - gy * dir[0] > 0 ? 1 : -1;
            const probe = { x: p.x - gy * turn * 110, y: p.y + gx * turn * 110 };
            if (probe.y < 50 || probe.y > H - 50 || !map.clear(p.x, p.y, probe.x, probe.y))
              turn = -turn;
            dir = [-gy * turn + dir[0] * 0.5, gx * turn + dir[1] * 0.5];
          }
          out.dash = true;
        }
      }
    } else if (ready && beat && !home(side, p) && chance(s, i, 4, 30) < k.dash) {
      if (risk < 105 || (m.j === RAID && toFlag < 150 && toFlag > 70)) out.dash = true;
    }
  }
  [out.dx, out.dy] = dir;
  return out;
}

/** Plans for both sides and moves every runner nobody steers. */
export function help(s: State) {
  for (const side of SIDES) {
    const k = BY_LEVEL[s.level[side]] ?? MATE;
    const c = holder(prize(s, side));
    const thief = holder(flagOf(s, side));
    const stale = TEAM[side].some((i) => {
      const m = s.mind[i];
      return (
        (m.j === 0 && active(s, i)) ||
        (active(s, i) && (c === i) !== (m.j === CARRYING)) ||
        ((m.j === CHASE || m.j === COVER) && !active(s, m.o)) ||
        (m.j === COVER && thief < 0) ||
        (m.j === RESCUE && active(s, m.o)) ||
        (thief >= 0 && flagOf(s, side).has >= 0 && flagOf(s, side).age === k.think)
      );
    });
    if (stale || (s.t + side * 4) % 8 === 0) plan(s, side, k);
  }
  for (let i = 0; i < s.p.length; i++) {
    if (!active(s, i) || sport.seatOf(s, i) >= 0) continue;
    const mv = think(s, i, BY_LEVEL[s.level[sideOf(i)]] ?? MATE);
    if (mv.toss >= 0 && toss(s, i, mv.toss)) continue;
    if (mv.dash) burst(s, i, mv.dx, mv.dy);
    run(s, i, mv.dx, mv.dy, mv.v);
  }
}
