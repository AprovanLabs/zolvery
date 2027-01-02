// Tablet trailer: one tablet stays on stage while scenes change on its screen. It turns upright
// for tall footage and back for wide footage, and leans a little differently in each scene.
// A scene's `pose` names how it is held, and `beside` brings in a second tablet in front of it.
LAYOUTS.tablet = () => {
const V = S.h > S.w, scenes = S.scenes.filter((s) => s.type !== 'end');
const tall = (c) => shape(c) < 1;
const ar = Math.max(...scenes.map((s) => Math.max(shape(s), 1 / shape(s))));

// Where the tablet stands, and how large it is held each way.
const A = V ? { x: 540, y: 1010, w: 1000, h: 960 } : { x: 1262, y: 530, w: 1180, h: 930 };
const Z = caseSize('ipad', ar, A.w, A.h);
const upright = Math.min(A.h / Z.w, A.w / Z.h);

// Each way of holding it runs from one pose to another over a scene. x and y are shares of A.
const POSES = {
  left: [{ turn: -13, tilt: 5, roll: 0 }, { turn: -7, tilt: 3, roll: 0, scale: 1.03 }],
  right: [{ turn: 11, tilt: 4, roll: 0 }, { turn: 6, tilt: 2, roll: 0, scale: 1.03 }],
  arrive: [{ turn: -24, tilt: 11, roll: -4, scale: 0.92 }, { turn: -9, tilt: 4, roll: 0, scale: 1 }],
  pair: [{ turn: 12, tilt: 5, roll: 0, scale: 0.8, x: -0.13, y: -0.08 }, { turn: 9, tilt: 4, roll: 0, scale: 0.82, x: -0.13, y: -0.08 }],
};
const KEYS = { x: 0, y: 0, turn: 0, tilt: 0, roll: 0, scale: 1, spin: 0 };
const mix = (a, b, u) => Object.fromEntries(Object.keys(KEYS).map((k) => [k, lerp(a[k], b[k], u)]));
const full = (p, c) => {
  const q = { ...KEYS, ...p };
  return { ...q, x: q.x * A.w, y: q.y * A.h, scale: q.scale * (tall(c) ? upright : 1), spin: tall(c) ? 90 : 0 };
};
const way = (s, k) => {
  const name = s.pose ?? (s.beside ? 'pair' : k === 0 ? 'arrive' : k % 2 ? 'right' : 'left');
  if (!POSES[name]) throw new Error(`No pose named "${name}"`);
  return POSES[name].map((p) => full(p, s));
};
const ways = scenes.map(way);
const rest = (k, t) => mix(ways[k][0], ways[k][1], scenes[k].pose === 'arrive' || (k === 0 && !scenes[k].pose) ? out(t / 1.6) : io(t / scenes[k].dur) * 0.6 + 0.4 * clamp(t / scenes[k].dur));

const world = root.appendChild(el('div', 'scene world'));
const floor = world.appendChild(el('div', 'abs floor', '', { left: A.x - 450, top: A.y, width: 900, height: 120 }));

/** A tablet built lying sideways. Tall footage sits turned inside it. */
function device(clips) {
  const d = cased('ipad', world, [], { x: A.x - Z.w / 2, y: A.y - Z.h / 2, ...Z });
  d.items = clips.map((c) => {
    const g = d.screen.appendChild(el('div', 'scene'));
    const w = tall(c) ? d.sh : d.sw, h = tall(c) ? d.sw : d.sh;
    const inner = g.appendChild(el('div', 'abs', '', { left: (d.sw - w) / 2, top: (d.sh - h) / 2, width: w, height: h, transform: tall(c) ? 'rotate(-90deg)' : '' }));
    return { g, ...board(inner, c, { w, h, radius: 0, shadow: 'none' }) };
  });
  d.set = ({ spin, ...p }) => d.hold({ ...p, roll: p.roll + spin });
  return d;
}
const main = device(scenes);
const others = scenes.map((s) => (s.beside ? device([s.beside]) : null));

const bug = V ? el('div') : root.appendChild(el('div', 'abs', logo(42), { left: 100, bottom: 80 }));

function text(s, node) {
  const box = node.appendChild(el('div', 'text', '', V ? { left: 70, right: 70, top: 170, height: 330, justifyContent: 'flex-end', alignItems: 'center', textAlign: 'center', gap: 20 } : { left: 100, top: 0, width: 520, height: 1040, justifyContent: 'center', gap: 28 }));
  const tag = hasLabel(s) ? box.appendChild(label(s, V ? 42 : 38)) : null;
  let size = s.size || (V ? 76 : 74);
  const h1 = box.appendChild(txt('h1', '', s.head, { fontSize: size }));
  const lines = V ? 2 : 3;
  while (h1.offsetHeight > size * 1.04 * (lines + 0.4) && size > 52) h1.style.fontSize = (size -= 2) + 'px';
  if (h1.offsetHeight > size * 1.04 * (lines + 0.4)) issues.push(`"${s.head}" runs past ${lines} lines`);
  const sub = s.sub && !V ? box.appendChild(txt('div', 'sub muted', s.sub, { fontSize: 36 })) : null;
  const roll = rolling(s, box, h1, 16);
  return (t, first, before, after) => {
    roll(t, before, after);
    const fin = after?.type === 'end', q = fin ? clamp((t - s.dur + 0.2) / 0.2) : clamp((t - s.dur) / 0.2);
    if (fin) h1.style.opacity = 1 - q;
    [tag, sub].forEach((e, i) => { if (!e) return; const a = first ? 1 : out5((t - 0.06 - i * 0.1) / 0.5); put(e, a * (1 - q), 0, (1 - a) * 30 - q * 20); });
  };
}
const run = sequence(text, () => 0.5);

return (t) => {
  run(t);
  let k = 0;
  scenes.forEach((s, i) => { if (t >= s.t0 - 1e-6) k = i; });
  const s = scenes[k], lt = Math.max(0, t - s.t0), prev = scenes[k - 1];
  const gone = io((t - S.body + 0.1) / 0.4);
  world.style.display = gone >= 1 ? 'none' : 'block';
  bug.style.opacity = 1 - clamp((t - S.body + 0.2) / 0.2);
  if (gone >= 1) return;

  const over = s.enter?.over || 0.4, spins = prev && tall(prev) !== tall(s);
  const u = prev ? io(lt / (spins ? over : 0.8)) : 1;
  let p = prev ? mix(rest(k - 1, prev.dur), rest(k, lt), u) : rest(k, lt);
  // A small swing into each change of screen, and a step back while turning.
  const swing = prev ? Math.sin(Math.PI * clamp(lt / (spins ? over : 0.6))) : 0;
  p = { ...p, scale: p.scale * (1 - (spins ? 0.2 : 0.025) * swing) * (1 - 0.12 * gone), turn: p.turn + (spins ? 0 : (k % 2 ? -5 : 5) * swing), y: p.y + gone * 120 };
  world.style.opacity = 1 - gone;
  main.set(p);
  const low = lerp(Z.h, Z.w, p.spin / 90) * p.scale * 0.5 * Math.cos((p.tilt * Math.PI) / 180);
  floor.style.transform = `translate(${p.x}px,${p.y + low - 20}px) scaleX(${(lerp(Z.w, Z.h, p.spin / 90) * p.scale) / 1000})`;

  const g = prev ? glide(lt / over) : 1;
  main.items.forEach((it, i) => {
    const on = i === k || (i === k - 1 && lt < over);
    it.g.style.display = on ? 'block' : 'none';
    if (!on) return;
    // In the body's own frame, "left" on screen is "up" once the tablet stands upright.
    const push = (d) => (tall(scenes[i]) ? `translateY(${-d * main.sh}px)` : `translateX(${d * main.sw}px)`);
    if (spins) { it.g.style.transform = ''; it.g.style.opacity = i === k ? clamp((lt / over - 0.4) / 0.2) : 1; }
    else { it.g.style.opacity = 1; it.g.style.transform = push(i === k ? 1 - g : -g); }
    it.draw(t - scenes[i].t0);
  });

  others.forEach((d, i) => {
    if (!d) return;
    const o = scenes[i], ot = t - o.t0, on = ot >= 0 && ot < o.dur + (i === scenes.length - 1 ? 1 : 0.4);
    d.card.style.display = on ? 'block' : 'none';
    if (!on) return;
    const a = out5((ot - 0.15) / 0.7), q = i === scenes.length - 1 ? 0 : io((ot - o.dur) / 0.4);
    const q2 = full({ turn: -14 + 5 * clamp(ot / o.dur), tilt: 4, roll: 3, scale: tall(o.beside) ? 0.74 : 0.6, x: 0.27, y: 0.12 }, o.beside);
    d.set({ ...q2, x: q2.x + (1 - a + q) * 900, y: q2.y + (1 - a) * 80 + gone * 120, turn: q2.turn - (1 - a) * 20 });
    d.items[0].draw(ot);
  });
};
};
