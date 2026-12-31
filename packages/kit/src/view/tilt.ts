// Tilt gestures inside a frame, passed on by the host.
import { useEffect, useRef, useState } from 'react';
import { BRIDGE_NAMESPACE } from '../runtime/bridge';
import {
  BRIDGE_TILT,
  isTiltHold,
  isTiltStatus,
  readTilt,
  type TiltHold,
  type TiltNews,
  type TiltStatus,
  type TiltWant,
} from '../runtime/tilt';
import { attended } from './prefer';

const listeners = new Set<(what: TiltNews) => void>();

export function hearTilt(id: unknown): boolean {
  const what = readTilt(id);
  if (!what) return false;
  for (const l of listeners) l(what);
  return true;
}

function call(want: TiltWant): Promise<TiltStatus> {
  if (!attended()) return Promise.resolve('none');
  const tools = (globalThis as { tools?: any }).tools;
  return Promise.resolve()
    .then(() => tools?.[BRIDGE_NAMESPACE]?.[BRIDGE_TILT]({ want }))
    .then(
      (a) => (isTiltStatus(a?.tilt) ? a.tilt : 'none'),
      () => 'none',
    );
}

/**
 * Hears a phone or tablet tipped from upright: `down` turns the screen toward
 * the floor and `up` toward the ceiling. It must come back upright between
 * gestures. Pass `undefined` to stop listening. Computers have no tilt and
 * some phones ask first, so always offer buttons that do the same.
 *
 * `status` is `none`, `ask`, `ready`, or `denied`. While it is `ask`, show a
 * button that calls `ask`, and the page will ask the player for permission.
 *
 * `hold` says which way the device's top points while listening. On a screen
 * locked upright, `left` or `right` means the player holds it sideways.
 */
export function useTilt(onTilt: ((tilt: 'down' | 'up') => void) | undefined): {
  status: 'none' | 'ask' | 'ready' | 'denied';
  ask: () => void;
  hold: 'straight' | 'left' | 'right';
} {
  const [status, setStatus] = useState<TiltStatus>('none');
  const [hold, setHold] = useState<TiltHold>('straight');
  const latest = useRef(onTilt);
  latest.current = onTilt;
  const on = !!onTilt;
  useEffect(() => {
    let live = true;
    const hear = (what: TiltNews) => {
      if (what === 'up' || what === 'down') latest.current?.(what);
      else if (isTiltHold(what)) setHold(what);
      else setStatus(what);
    };
    listeners.add(hear);
    void call('check').then((s) => live && setStatus(s));
    return () => {
      live = false;
      listeners.delete(hear);
    };
  }, []);
  useEffect(() => {
    if (!on) return;
    void call('on').then(setStatus);
    return () => void call('off');
  }, [on]);
  return { status, ask: () => void call('ask').then(setStatus), hold };
}

/** Keeps the screen from dimming while `on`, as during a timed turn. */
export function useAwake(on: boolean): void {
  useEffect(() => {
    if (!on) return;
    void call('awake');
    return () => void call('rest');
  }, [on]);
}
