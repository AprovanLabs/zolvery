// Pressing and holding the pill, or asking for its menu, opens the way to turn voice off.
import { type HTMLAttributes, type RefObject, useEffect, useRef, useState } from 'react';
import type { Control } from './control';

/** Milliseconds a press is held before the menu opens. */
const HOLD = 500;
/** Pixels a press may drift. */
const DRIFT = 10;

/** One thing the pill's menu turns off. */
export interface Off {
  /** Such as "voice control". */
  name: string;
  /** A word for it beside others. */
  short: string;
  /** `resume` says whether the pill was listening before its menu opened. */
  run(resume: boolean): void;
}

/** The pill's menu. The control rests while it is open and drops whatever was waiting. */
export function usePress(box: RefObject<HTMLElement | null>, control: Control, typed: boolean) {
  const [menu, set] = useState<{ resume: boolean; keys: boolean } | null>(null);
  const press = useRef<{ x: number; y: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  /** Whether a finger or the mouse is down on the pill. */
  const down = useRef(false);
  /** Set once a hold opens the menu, so letting go presses nothing in it. */
  const spent = useRef(false);
  const back = useRef(false);

  const drop = () => {
    if (press.current) clearTimeout(press.current.timer);
    press.current = null;
  };
  useEffect(() => drop, []);

  const open = (keys: boolean) => {
    drop();
    if (menu) return;
    const resume = typed || control.listening();
    control.pause();
    set({ resume, keys });
  };
  const close = (keys = false) => {
    if (!menu) return;
    back.current = keys;
    set(null);
    if (menu.resume && (typed || !document.hidden)) control.start();
  };
  const latest = useRef({ menu, close });
  latest.current = { menu, close };

  useEffect(() => {
    if (!menu) {
      if (back.current) box.current?.querySelector('button')?.focus();
      back.current = false;
      return;
    }
    if (menu.keys) box.current?.querySelector('button')?.focus();
    const shut = () => latest.current.close();
    const away = (e: Event) => {
      if (!box.current?.contains(e.target as Node)) shut();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // A dialog around the pill stays open.
      e.preventDefault();
      e.stopPropagation();
      latest.current.close(true);
    };
    // A tap inside a game's frame only takes focus from the page.
    const blur = () => setTimeout(() => document.activeElement?.matches('iframe') && shut());
    // A typed command, or listening begun elsewhere, takes the pill back.
    const off = control.subscribe(() => {
      if (control.get().kind !== 'paused') set(null);
    });
    document.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', key, true);
    window.addEventListener('blur', blur);
    return () => {
      off();
      document.removeEventListener('pointerdown', away, true);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('blur', blur);
    };
  }, [menu, control, box]);

  const on: HTMLAttributes<HTMLElement> = {
    onPointerDown(e) {
      spent.current = false;
      drop();
      if (menu || e.button !== 0 || !e.isPrimary) return;
      const el = e.currentTarget;
      const id = e.pointerId;
      down.current = true;
      // The content under the finger may change, and then its release never arrives here.
      const up = (u: PointerEvent) => {
        if (u.pointerId !== id) return;
        down.current = false;
        removeEventListener('pointerup', up, true);
        removeEventListener('pointercancel', up, true);
        drop();
      };
      addEventListener('pointerup', up, true);
      addEventListener('pointercancel', up, true);
      press.current = {
        x: e.clientX,
        y: e.clientY,
        timer: setTimeout(() => {
          if (!el.isConnected) return;
          spent.current = true;
          open(false);
        }, HOLD),
      };
    },
    onPointerMove(e) {
      const p = press.current;
      if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > DRIFT) drop();
    },
    onClickCapture(e) {
      if (!spent.current || e.detail === 0) return;
      spent.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
    onContextMenu(e) {
      e.preventDefault();
      // Phones ask for a menu partway through a hold.
      if (down.current) spent.current = true;
      open(!down.current && e.button !== 2);
    },
    onKeyDown(e) {
      if (e.key !== 'ContextMenu' && !(e.key === 'F10' && e.shiftKey)) return;
      e.preventDefault();
      open(true);
    },
  };

  return {
    menu,
    close,
    on,
    leave(run: Off['run']) {
      if (!menu) return;
      set(null);
      run(menu.resume);
    },
  };
}
