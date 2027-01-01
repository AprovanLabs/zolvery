// The status bars of a 402-point iPhone and of an iPad, shared by capture/phone.ts and capture/home.html.
(() => {
  const mid = 32.5;
  const signal = [4, 6.5, 9, 12].map((t, i) => `<rect x="${i * 5}" y="${12 - t}" width="3.2" height="${t}" rx="1"/>`).join('');
  const wifi = (ink) => `<svg style="display:block" width="17" height="12.5" viewBox="0 0 17 12.5"><g fill="none" stroke="${ink}" stroke-width="2.1" stroke-linecap="round"><path d="M1.3 4.3a10.4 10.4 0 0 1 14.4 0"/><path d="M4.1 7.2a6.4 6.4 0 0 1 8.8 0"/></g><path d="M8.5 12.2 6.3 9.9a3.1 3.1 0 0 1 4.4 0z"/></svg>`;
  const battery = (ink) => `<svg style="display:block" width="27.5" height="13" viewBox="0 0 27.5 13"><rect x=".5" y=".5" width="24" height="12" rx="3.8" fill="none" stroke="${ink}" stroke-opacity=".35"/><rect x="2" y="2" width="21" height="9" rx="2.5"/><path d="M26 4.5v4c.8-.3 1.4-1.1 1.4-2s-.6-1.7-1.4-2z" fill-opacity=".4"/></svg>`;
  globalThis.statusBar = (w, time = '9:41', ink = '#000') => `<div style="position:absolute;left:0;top:0;width:${w}px;height:62px;color:${ink};fill:${ink}">
  <div class="status-time" style="position:absolute;left:40px;width:66px;top:${mid - 11}px;text-align:center;font:600 17px/22px Inter;letter-spacing:-.3px;font-variant-numeric:tabular-nums">${time}</div>
  <div style="position:absolute;left:${(w - 125) / 2}px;top:14px;width:125px;height:37px;border-radius:19px;background:#000"></div>
  <div style="position:absolute;right:34px;top:${mid - 6.5}px;display:flex;gap:7px;align-items:center">
    <svg style="display:block" width="18.2" height="12">${signal}</svg>
    ${wifi(ink)}
    ${battery(ink)}
  </div></div>`;
  // An iPad's: the time and date at the left, the charge at the right.
  globalThis.tabletBar = (w, h, time = '9:41', ink = '#000') => `<div style="position:absolute;left:0;top:0;width:${w}px;height:${h}px;padding:0 24px;box-sizing:border-box;display:flex;justify-content:space-between;align-items:center;color:${ink};fill:${ink};font:600 14px/22px Inter;letter-spacing:-.3px;white-space:nowrap">
  <div>${time} AM&ensp;Wed Apr 1</div>
  <div style="display:flex;gap:6px;align-items:center">${wifi(ink)}<span>100%</span>${battery(ink)}</div></div>`;
})();
