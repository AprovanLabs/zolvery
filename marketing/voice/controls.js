// Runs inside a game frame. Lists every control a player could tap, with its
// accessible name and place on screen. Works for any game, with no per-game code.
(() => {
  const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
  const props = (e) => { for (const k in e) if (k.startsWith('__reactProps')) return e[k]; return null; };
  const HANDLERS = ['onClick', 'onPointerDown', 'onPointerUp', 'onMouseDown', 'onMouseUp', 'onTouchStart', 'onTouchEnd'];
  const ROLES = /^(button|link|checkbox|radio|switch|tab|menuitem|option|gridcell)$/;
  const nameOf = (e) => {
    const by = e.getAttribute('aria-labelledby');
    if (by) return clean(by.split(/\s+/).map((id) => document.getElementById(id)?.textContent).join(' '));
    const a = clean(e.getAttribute('aria-label'));
    if (a) return a;
    const t = e.querySelector?.(':scope > title');
    if (t) return clean(t.textContent);
    // Text plus the names of pictures inside.
    const walk = (n) => {
      if (n.nodeType === 3) return n.textContent;
      if (n.nodeType !== 1) return '';
      if (n.getAttribute('aria-hidden') === 'true' && !n.textContent.trim()) return '';
      const l = n.getAttribute('aria-label') || (n.tagName === 'IMG' && n.getAttribute('alt'));
      if (l) return ` ${l} `;
      if (n.tagName === 'STYLE' || n.tagName === 'SCRIPT') return '';
      return [...n.childNodes].map(walk).join(n.children.length ? ' ' : '');
    };
    return clean(walk(e)) || clean(e.getAttribute('title')) || clean(e.getAttribute('placeholder')) || '';
  };
  const groupOf = (e) => {
    for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) {
      const l = p.getAttribute('aria-label');
      if (l) return clean(l);
    }
    return '';
  };
  const off = (e) => e.disabled || e.getAttribute('aria-disabled') === 'true' || !!e.closest('[inert],fieldset[disabled]');
  const seen = (e) => {
    const b = e.getBoundingClientRect();
    if (b.width < 6 || b.height < 6) return null;
    const s = getComputedStyle(e);
    if (s.visibility === 'hidden' || s.display === 'none' || s.pointerEvents === 'none') return null;
    return b;
  };
  window.__voice = {
    els: [],
    read() {
      const found = [];
      let fields = 0, canvas = 0, disabled = 0, drags = 0;
      for (const e of document.querySelectorAll('body *')) {
        const tag = e.tagName.toLowerCase();
        if (tag === 'canvas' && seen(e)) canvas++;
        if ((tag === 'input' && !/button|checkbox|radio|range|submit/.test(e.type)) || tag === 'textarea') { if (seen(e) && !off(e)) fields++; continue; }
        if (tag === 'input' && e.type === 'range') { drags++; continue; }
        const p = props(e);
        const native = tag === 'button' || tag === 'a' || tag === 'input' || tag === 'summary';
        const handled = p && HANDLERS.some((h) => typeof p[h] === 'function');
        const role = e.getAttribute('role') ?? '';
        if (!native && !handled && !(ROLES.test(role) && role !== 'gridcell')) continue;
        if (!native && /^(group|region|list|grid|radiogroup|toolbar|presentation|none)$/.test(role)) continue;
        if (off(e)) { if (native || ROLES.test(role)) disabled++; continue; }
        const b = seen(e);
        if (!b) continue;
        if (found.some((f) => f.e.contains(e))) {
          // Keep the inner control when the outer one is a container.
          const outer = found.findIndex((f) => f.e.contains(e));
          if (found[outer].native) continue;
          found.splice(outer, 1);
        }
        if (!native && b.width * b.height > innerWidth * 300) { drags++; continue; }
        if (!native && p && !p.onClick && !ROLES.test(role) && b.width > 200 && b.height > 150) { drags++; continue; }
        found.push({ e, b, native });
      }
      this.els = found.map((f) => f.e);
      const W = innerWidth, H = Math.max(document.body.scrollHeight, 1);
      const controls = found.map(({ e, b }, i) => {
        const flags = [];
        for (const k of ['aria-pressed', 'aria-selected', 'aria-checked', 'aria-current']) if (e.getAttribute(k) === 'true' || (k === 'aria-current' && e.getAttribute(k) && e.getAttribute(k) !== 'false')) flags.push(k.slice(5));
        if (e.checked) flags.push('checked');
        const mark = e.getAttribute('data-mark'); if (mark) flags.push(mark);
        return { i, label: nameOf(e).slice(0, 140), group: groupOf(e).slice(0, 60), flags, x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2), w: Math.round(b.width), h: Math.round(b.height) };
      });
      const board = [...document.querySelectorAll('[role=img][aria-label]')].filter((e) => !found.some((f) => f.e.contains(e))).map((e) => clean(e.getAttribute('aria-label'))).filter((l) => l && !/empty/i.test(l)).slice(0, 60);
      return { controls, board, fields, canvas, disabled, drags, W, H, text: clean(document.body.innerText).slice(0, 1200) };
    },
    at(i) {
      const e = this.els[i];
      if (!e?.isConnected) return null;
      const b = e.getBoundingClientRect();
      // A point of the control that nothing covers, such as the edge of an overlapped card.
      for (const [fx, fy] of [[0.5, 0.5], [0.2, 0.3], [0.15, 0.5], [0.5, 0.15], [0.8, 0.5], [0.1, 0.2]]) {
        const x = b.x + b.width * fx, y = b.y + b.height * fy;
        const hit = document.elementFromPoint(x, y);
        if (hit && (e.contains(hit) || hit.contains(e))) return { x, y };
      }
      return { x: b.x + b.width / 2, y: b.y + b.height / 2, covered: true };
    },
    native(i) { return this.els[i]?.tagName === 'BUTTON'; },
    click(i) { const e = this.els[i]; if (!e) return; if (e.click) e.click(); else e.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window })); },
  };
})();
