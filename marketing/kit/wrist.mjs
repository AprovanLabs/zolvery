// What every Apple Watch video shares, whether its footage comes from a simulator or from the server.

/** Sounds for what happened on the watch, as [at, sound, force]. A move sounds like `sound`, a name or a function of the event. */
export function wristSounds(events, sound) {
  const out = [];
  const of = (e) => (typeof sound === 'function' ? sound(e) : sound);
  events.forEach((e, i) => {
    const rest = events.slice(i + 1), stop = rest.findIndex((x) => x.what === 'settled');
    const within = stop < 0 ? [] : rest.slice(0, stop);
    if (e.what === 'crown') out.push([e.at, 'tick', 0.45]);
    else if (e.what === 'tap') { if (!within.some((x) => x.what === 'move')) out.push([e.at + 0.2, of(e), 0.85]); }
    else if (e.what === 'move') {
      out.push([e.at, of(e), 0.85]);
      if (stop >= 0 && !within.some((x) => ['won', 'lost', 'drawn'].includes(x.what))) out.push([rest[stop].at, of(rest[stop]), 0.6]);
    } else if (e.what === 'won') out.push([e.at + 0.15, 'win', 0.8]);
    else if (e.what === 'lost' || e.what === 'drawn') out.push([e.at + 0.15, 'end', 0.7]);
    else if (e.what === 'turn') out.push([e.at, of(e), 0.7]);
    else if (e.what === 'open' || e.what === 'back') out.push([e.at, 'brush', 0.4]);
  });
  return out;
}
