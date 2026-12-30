import { type Frame, type FrameCache, manifestFor, mountFrame } from '@aprovan/patchwork/host';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  BRIDGE_NAMESPACE,
  bridgeFor,
  DEBUG_NAMESPACE,
  debugBridge,
  type LogLine,
  type MatchHost,
} from 'zolvery/runtime';
import { useSession } from './api';
import { cacheFailure, FRAME_LOST, frameCache } from './frames';

export const useObservation = (host: MatchHost) => useSyncExternalStore(host.subscribe, host.get);

/** Shows a game's view for one match. The only place the app mounts frames. */
export function GameFrame({
  src,
  title,
  host,
  onFail,
  onLog,
  offline,
}: {
  src: string;
  title: string;
  host: MatchHost;
  onFail: (reason: string) => void;
  /** Receives console output from an editor preview frame. */
  onLog?: (lines: LogLine[]) => void;
  /** Shows the copy saved on this device. Defaults to whether the server is out of reach. */
  offline?: boolean;
}) {
  const session = useSession();
  const { frameOrigin } = session;
  // Decided when a frame mounts, so a change in the connection leaves it alone.
  const away = useRef(false);
  away.current = offline ?? !!session.offline;
  const target = useRef<HTMLDivElement>(null);
  const fail = useRef(onFail);
  fail.current = onFail;
  const log = useRef(onLog);
  log.current = onLog;
  const debug = !!onLog;
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let live = true;
    setReady(false);
    const inputs = () => host.get() as unknown as Record<string, unknown>;
    // Online play loads frames directly, which takes keyboard focus in every browser.
    const cache = away.current && !debug && !src.includes('?') ? frameCache(frameOrigin) : null;
    let frame: Frame;
    const mount = (from: FrameCache | null) => {
      const made: Frame = mountFrame({
        target: target.current!,
        src,
        title,
        origin: frameOrigin ?? undefined,
        cache: from ?? undefined,
        manifest: manifestFor(
          title,
          debug ? [BRIDGE_NAMESPACE, DEBUG_NAMESPACE] : [BRIDGE_NAMESPACE],
        ),
        inputs: inputs(),
        call: debug
          ? debugBridge(bridgeFor(host), (lines) => live && log.current?.(lines))
          : bridgeFor(host),
        onResize: (h) => {
          made.iframe.style.height = `${h}px`;
        },
        onError: (r) => live && fail.current(r),
        onStop: (r) => live && fail.current(r),
      });
      frame = made;
      made.ready.then(
        () => {
          if (!live) return;
          setReady(true);
          // Keys reach the game without a first click. Embeds and controls in use keep focus.
          const held = document.activeElement?.closest(
            'input, select, textarea, [contenteditable], dialog, [role="dialog"]',
          );
          if (window === window.top && !held) {
            made.iframe.focus({ preventScroll: true });
          }
        },
        (e: Error) => {
          if (!live) return;
          if (!cacheFailure(e)) return fail.current(e.message);
          if (away.current) return fail.current(FRAME_LOST);
          made.unmount();
          mount(null);
        },
      );
    };
    mount(cache);
    const off = host.subscribe(() => frame.update(inputs()));
    return () => {
      live = false;
      off();
      frame.unmount();
    };
  }, [src, title, host, frameOrigin, debug]);

  return <div ref={target} className="game-frame" data-ready={ready || undefined} />;
}

/** Mounts a frame out of sight until `work` settles. */
export async function offscreen<T>(src: string, host: MatchHost, work: Promise<T>, ms: number) {
  const target = document.createElement('div');
  target.hidden = true;
  document.body.append(target);
  let frame: Frame | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const failed = new Promise<never>((_, no) => {
      const fail = (why: string) => no(new Error(why));
      timer = setTimeout(() => fail('The game took too long'), ms);
      frame = mountFrame({
        target,
        src,
        // Frame addresses come from the server, which names their origin.
        origin: new URL(src, location.href).origin,
        manifest: manifestFor('Sample', [BRIDGE_NAMESPACE]),
        inputs: host.get() as unknown as Record<string, unknown>,
        call: bridgeFor(host),
        onError: fail,
        onStop: fail,
      });
      frame.ready.catch(no);
    });
    return await Promise.race([work, failed]);
  } finally {
    clearTimeout(timer);
    frame?.unmount();
    target.remove();
  }
}
