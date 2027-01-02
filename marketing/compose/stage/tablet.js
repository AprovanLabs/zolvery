// The tablet that marketing videos and stills show iPad screens in. It is a generic tablet: a metal
// body with some depth, a black bezel, and a front camera on the long edge, without any maker's marks.
// The stage loads this file as a script and compose/stills.mjs imports it, so it only sets TABLET.
(() => {
  // Shares of the screen's short side: the bezel and rim together, the metal rim, the screen's
  // corners, and how deep the body is.
  const RIM = 0.052, EDGE = 0.011, ROUND = 0.03, DEEP = 0.026, SLABS = 16;

  const px = (v) => `${+v.toFixed(2)}px`;
  const css = (o) => Object.entries(o).map(([k, v]) => `${k}:${typeof v === 'number' ? px(v) : v}`).join(';');
  const at = (x, y, w, h, r, more = {}) => css({ left: x, top: y, width: w, height: h, 'border-radius': r, ...more });

  /** Outer size and measures of a tablet whose screen is w×h. */
  function size(w, h) {
    const k = Math.min(w, h), e = k * RIM, r = k * ROUND;
    return { k, e, r, W: w + 2 * e, H: h + 2 * e, R: r + e, deep: k * DEEP };
  }

  /**
   * The transform that holds a tablet. x, y shift it in pixels, `turn` leans it left or right,
   * `tilt` leans its top away, and `roll` turns it flat, all in degrees. `scale` resizes it.
   */
  const pose = (far, { x = 0, y = 0, turn = 0, tilt = 0, roll = 0, scale = 1 } = {}) =>
    `translate(${px(x)},${px(y)}) perspective(${px(far)}) scale(${scale.toFixed(4)}) rotateX(${tilt.toFixed(2)}deg) rotateY(${turn.toFixed(2)}deg) rotateZ(${roll.toFixed(2)}deg)`;
  const reach = (W, H) => Math.max(W, H) * 2.4;

  /**
   * HTML for a tablet around a w×h screen holding `inner`. `held` poses it. `upright` turns the
   * body a quarter turn so the camera sits on the right, as it does by default for a tall screen.
   * Footage goes in `.tab-screen`, and `.tab-body` takes the transform from pose().
   */
  function html(w, h, inner = '', { held, upright = h > w } = {}) {
    const { k, e, r, W, H, R, deep } = size(w, h), edge = k * EDGE;
    const slab = (i) => {
      const u = i / SLABS, v = Math.round(150 - 70 * u + (i === 1 ? 40 : 0));
      return `<i class="tab-slab" style="${at(0, 0, W, H, R, { background: `rgb(${v},${v + 2},${v + 10})`, transform: `translateZ(${px(-deep * u)})` })}"></i>`;
    };
    const lens = k * 0.017, mid = (e + edge) / 2;
    const eye = upright ? at(W - mid - lens / 2, H / 2 - lens / 2, lens, lens, lens) : at(W / 2 - lens / 2, mid - lens / 2, lens, lens, lens);
    return `<div class="tab" style="${css({ width: W, height: H })}"><div class="tab-body" style="transform:${pose(reach(W, H), held)}">` +
      `<i class="tab-shadow" style="${at(k * 0.03, k * 0.03, W - k * 0.06, H - k * 0.04, R, { 'box-shadow': `0 ${px(k * 0.06)} ${px(k * 0.12)} rgba(24,24,32,.34),0 ${px(k * 0.015)} ${px(k * 0.03)} rgba(24,24,32,.22)`, transform: `translateZ(${px(-deep - 1)})` })}"></i>` +
      Array.from({ length: SLABS }, (_, i) => slab(SLABS - i)).join('') +
      `<div class="tab-face" style="${at(0, 0, W, H, R)}">` +
      `<i class="tab-bezel" style="${at(edge, edge, W - 2 * edge, H - 2 * edge, R - edge)}"></i><i class="tab-lens" style="${eye}"></i>` +
      `<div class="tab-screen" style="${at(e, e, w, h, r)}">${inner}<i class="tab-glare"></i></div></div></div></div>`;
  }

  globalThis.TABLET = { RIM, size, pose, reach, html };
})();
