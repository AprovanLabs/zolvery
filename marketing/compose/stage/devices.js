// Devices arranged on one stage, seen through a moving camera. capture/widget.ts records each
// device's screen on its own track and writes the scene: where devices stand, where the camera
// looks, and when a move arrives. Times in a scene are frames of the take.

/** A plain phone case around one clip. (x, y) and (w, h) are the screen's. */
function handset(parent, c, { x, y, w, h }) {
  const k = w / 402, e = 11 * k, r = 52 * k;
  const card = parent.appendChild(el('div', 'abs handset', '', { left: x - e, top: y - e, width: w + 2 * e, height: h + 2 * e, borderRadius: r + e }));
  const b = board(card, c, { x: e, y: e, w, h, radius: r, shadow: 'none' });
  return { card, e, draw: b.draw };
}

/** Where a list of keyed moves has brought `at` by frame f. */
function follow(keys, at, f, mix) {
  for (const k of keys) {
    if (f < k.f) break;
    at = mix(at, k, k.over > 0 ? io((f - k.f) / k.over) : 1);
  }
  return at;
}

/** Fills a W×H panel with the scene of one take. */
function devices(parent, scene, W, H) {
  const K = 2; // drawn at twice the scene's points, so text stays sharp when the camera is close
  const stage = parent.appendChild(el('div', 'cam', '', { width: 0, height: 0 }));
  const list = scene.devices.map((d) => {
    const w = d.w * d.s * K, h = d.h * d.s * K;
    const clip = { take: d.take, w: d.w, h: d.h, seg: [[0, scene.frames, 1]], taps: d.taps.map((p) => ({ x: p.x, y: p.y, t: p.f / 30 })), turns: d.turns.map(([f, dir]) => ({ t: f / 30, d: dir })) };
    const holder = stage.appendChild(el('div', 'abs', '', { left: 0, top: 0 }));
    let dev, sw, sh, ox = 0, oy = 0;
    if (d.kind === 'watch') {
      ox = oy = w * CASES.watch.rim; sw = w + 2 * ox; sh = h + 2 * oy;
      dev = cased('watch', holder, [clip], { x: 0, y: 0, w: sw, h: sh, ar: w / h });
    } else {
      dev = handset(holder, clip, { x: 0, y: 0, w, h }); sw = w; sh = h;
    }
    holder.style.width = sw + 'px'; holder.style.height = sh + 'px';
    const [px, py, pw, ph, pr] = d.kind === 'watch' ? [0, 0, sw, sh, w * 0.31] : [28 * K * d.s, 92 * K * d.s, 346 * K * d.s, 362 * K * d.s, 26 * K * d.s];
    const pulse = holder.appendChild(el('div', 'abs pulse', '', { left: px, top: py, width: pw, height: ph, borderRadius: pr, borderWidth: 4 * K }));
    if (d.name) {
      const tag = holder.appendChild(el('div', 'abs who', '', { left: -200, width: w + 400, top: -dev.e - 62 * K }));
      tag.append(txt('span', '', d.name, { fontSize: 22 * K, padding: `${7 * K}px ${16 * K}px`, borderRadius: 14 * K }));
    }
    const mine = scene.moves.filter((m) => m.take === d.take);
    return { d, dev, clip, holder, sw, sh, pulse, path: mine.filter((m) => !m.pulse), pulses: mine.filter((m) => m.pulse) };
  });

  // Notes sit over the clock of the device they belong to.
  const notes = scene.notes.map((n, i) => {
    const e = el('div', 'abs note', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/></svg><span></span>', { top: 10 / 0.62, zoom: String(K * 0.62) });
    e.lastChild.textContent = n.text;
    (list.find((it) => it.d.take === n.take) ?? list[0]).holder.append(e);
    return { e, f: n.f, end: Math.min(n.f + 40, scene.notes[i + 1]?.f ?? Infinity) };
  });

  const view = (k) => ({ x: k.x, y: k.y, z: Math.log(Math.min(W / k.w, H / k.h)) });
  const cams = scene.cam.map((k) => ({ f: k.f, over: k.over, ...view(k) }));

  return (f) => {
    const c = follow(cams, cams[0], f, (a, b, u) => ({ x: lerp(a.x, b.x, u), y: lerp(a.y, b.y, u), z: lerp(a.z, b.z, u) }));
    // A slow push-in keeps resting moments alive.
    const z = Math.exp(c.z) * (1 + 0.02 * Math.sin((f / 30) * 0.8));
    stage.style.transform = `translate(${W / 2 - c.x * z}px,${H / 2 - c.y * z}px) scale(${z / K})`;
    for (const it of list) {
      const p = follow(it.path, it.d, f, (a, b, u) => ({ x: lerp(a.x, b.x, u), y: lerp(a.y, b.y, u) }));
      let bump = 0, glow = -1;
      for (const m of it.pulses) { const a = (f - m.f) / 18; if (a >= 0 && a < 1) { glow = a; bump = Math.sin(Math.PI * clamp(a * 1.6)) * 0.012; } }
      it.holder.style.transform = `translate(${p.x * K}px,${p.y * K}px) scale(${1 + bump})`;
      it.pulse.style.display = glow < 0 ? 'none' : 'block';
      if (glow >= 0) { it.pulse.style.transform = `scale(${1 + 0.07 * out(glow)})`; it.pulse.style.opacity = 0.9 * (1 - glow); }
      const left = W / 2 + (p.x - c.x) * z, right = left + (it.sw / K) * z;
      const seen = right > -80 && left < W + 80;
      it.holder.style.visibility = seen ? 'visible' : 'hidden';
      if (!seen) continue;
      it.dev.draw(f / 30);
      it.dev.turn?.(it.clip, f / 30);
    }
    for (const n of notes) {
      const a = back((f - n.f) / 9, 1.2), q = io((f - n.end) / 7);
      const on = f >= n.f && q < 1;
      n.e.style.display = on ? 'flex' : 'none';
      if (on) n.e.style.transform = `translateX(-50%) scale(${Math.max(0, a * (1 - q))})`;
    }
  };
}
