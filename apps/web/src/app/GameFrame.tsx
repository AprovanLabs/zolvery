import { type Frame, type FrameCache, manifestFor, mountFrame } from '@aprovan/patchwork/host';
import { use, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { captureBridge } from 'zolvery/capture/bridge';
import {
  BRIDGE_NAMESPACE,
  bridgeFor,
  DEBUG_NAMESPACE,
  dataBridge,
  debugBridge,
  draftsFor,
  type Ending,
  type LogLine,
  liveNotice,
  type MatchHost,
  preferBridge,
  roomBridge,
  roomNotice,
  shapeNotice,
  soundBridge,
  tiltBridge,
  tiltNotice,
  type Whose,
  withLandscape,
  withPreferences,
  withWhose,
} from 'zolvery/runtime';
import { useSession } from './api';
import { picturable } from './capture';
import { gameDataAt } from './data';
import { drafts } from './drafts';
import { cacheFailure, FRAME_LOST, frameCache } from './frames';
import { host as around } from './host';
import { Sideways } from './orientation';
import { hurry, prefer, preferred, speed } from './prefer';
import { watchRoom } from './room';
import { soundFor, soundOn, watchSound } from './sound';
import { tiltFor } from './tilt';
import { Button, Dialog } from './ui';

export const useObservation = (host: MatchHost) => useSyncExternalStore(host.subscribe, host.get);

/** Shows a game's view for one match. The only place the app mounts frames. */
export function GameFrame({
  src,
  title,
  host,
  onFail,
  onLog,
  offline,
  ending,
  whose,
}: {
  src: string;
  title: string;
  host: MatchHost;
  onFail: (reason: string) => void;
  /** Receives console output from an editor preview frame. */
  onLog?: (lines: LogLine[]) => void;
  /** Shows the copy saved on this device. Defaults to whether the server is out of reach. */
  offline?: boolean;
  /** Hears whether the view is still showing the end of the match. */
  ending?: Ending;
  /** Leaves saying whose turn it is to the view. */
  whose?: Whose | null;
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
  const sideways = use(Sideways);
  const side = useRef(sideways);
  side.current = sideways;
  const turn = useRef<(sideways: boolean) => void>(() => {});
  const told = useRef(whose);
  told.current = whose;
  const retell = useRef<(whose: Whose | null | undefined) => void>(() => {});
  const [asking, setAsking] = useState<{ answer: (allow: boolean) => void } | null>(null);

  useEffect(() => {
    let live = true;
    setReady(false);
    // Makers trying a game in the editor keep the quick pace.
    const unsent = draftsFor(host, drafts);
    const inputs = () => {
      const pace = debug ? 'fast' : speed();
      return unsent.inputs(
        withWhose(
          withLandscape(
            withPreferences(host.get() as unknown as Record<string, unknown>, {
              ...preferred(),
              speed: pace,
              sound: soundOn(),
              ...(hurry(pace) ? { hurry: true } : {}),
            }),
            side.current,
          ),
          told.current,
        ),
      );
    };
    const upright = () => !side.current && window.innerHeight > window.innerWidth;
    // Online play loads frames directly, which takes keyboard focus in every browser.
    const cache = away.current && !debug && !src.includes('?') ? frameCache(frameOrigin) : null;
    let frame: Frame;
    let forget = () => {};
    let unhear = () => {};
    let space: ReturnType<typeof watchRoom> | undefined;
    let settle: ReturnType<typeof setTimeout> | undefined;
    let show: (() => void) | undefined;
    const box = target.current!;
    box.removeAttribute('data-fill');
    const room = () => {
      if (!live) return 0;
      if (!space) {
        box.setAttribute('data-fill', '');
        space = watchRoom(
          box,
          (h) => frame.reveal(roomNotice(h)),
          (p) => frame.reveal(shapeNotice(p)),
          upright,
        );
      }
      return space.now();
    };
    const tilt = tiltFor(
      (what) => frame.reveal(tiltNotice(what)),
      (answer) => setAsking(answer && { answer }),
    );
    const moves = bridgeFor(host);
    const sounds = soundFor();
    const bridge = roomBridge(
      tiltBridge(
        soundBridge(
          preferBridge(
            unsent.bridge(dataBridge(ending?.bridge(moves) ?? moves, gameDataAt(src))),
            (p) => prefer({ auto: p.auto }),
          ),
          (b) => live && sounds.hear(b),
        ),
        tilt.want,
      ),
      room,
      () => space?.portrait() ?? upright(),
    );
    const mount = (from: FrameCache | null) => {
      const shots = captureBridge(bridge, (text) => made.reveal(text));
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
        call: debug ? debugBridge(bridge, (lines) => live && log.current?.(lines)) : shots.call,
        onResize: (h) => {
          made.iframe.style.height = `${h}px`;
          show?.();
        },
        onError: (r) => live && fail.current(r),
        onStop: (r) => live && fail.current(r),
      });
      frame = made;
      made.ready.then(
        () => {
          if (!live) return;
          if (host.run?.link) unhear = host.run.link.listen((d) => made.reveal(liveNotice(d)));
          if (space) {
            // A view that fills is shown once it has grown.
            show = () => {
              clearTimeout(settle);
              show = undefined;
              if (live) setReady(true);
            };
            settle = setTimeout(show, 160);
          } else setReady(true);
          if (!debug) {
            const off = picturable(made.iframe, (scale, back) => shots.capture(scale, back, 8000));
            forget = () => {
              off();
              shots.close();
            };
          }
          // Keys reach the game without a first click. Embeds and controls in use keep focus.
          const held = document.activeElement?.closest(
            'input, .pick, .pick-list, textarea, [contenteditable], dialog, [role="dialog"]',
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
    const off = host.subscribe(() => {
      unsent.follow();
      frame.update(inputs());
    });
    let shown = side.current;
    turn.current = (now) => {
      if (now === shown) return;
      shown = now;
      space?.update();
      frame.update(inputs());
    };
    let saying = told.current;
    retell.current = (now) => {
      if (now === saying) return;
      saying = now;
      frame.update(inputs());
    };
    const chosen = () => `${speed()}|${soundOn()}`;
    let paced = chosen();
    const unpace = watchSound(() => {
      if (chosen() === paced) return;
      paced = chosen();
      frame.update(inputs());
    });
    return () => {
      live = false;
      turn.current = () => {};
      retell.current = () => {};
      off();
      unpace();
      unhear();
      forget();
      space?.stop();
      tilt.stop();
      sounds.stop();
      clearTimeout(settle);
      frame.unmount();
    };
  }, [src, title, host, frameOrigin, debug, ending]);

  useEffect(() => {
    if (ready && !debug) around.ready?.();
  }, [ready, debug]);

  useEffect(() => {
    turn.current(sideways);
  }, [sideways]);

  useEffect(() => {
    retell.current(whose);
  }, [whose]);

  return (
    <div ref={target} className="game-frame" data-ready={ready || undefined}>
      {asking && (
        <Dialog
          title="Tilt controls"
          onClose={() => asking.answer(false)}
          footer={
            <>
              <Button onClick={() => asking.answer(false)}>Not now</Button>
              <Button kind="primary" onClick={() => asking.answer(true)}>
                Allow tilt
              </Button>
            </>
          }
        >
          <p>
            This game can respond when you tip your device up or down. It learns only those
            movements and whether you hold the device sideways.
          </p>
        </Dialog>
      )}
    </div>
  );
}

/** A frame laid out at a fixed width, whose debug calls the caller answers. */
export interface Measured {
  width: number;
  /** The height a game may fill there. */
  height?: number;
  debug: (operation: string, args: Record<string, unknown>) => Promise<object>;
}

/** Mounts a frame out of sight until `work` settles. */
export async function offscreen<T>(
  src: string,
  host: MatchHost,
  work: Promise<T>,
  ms: number,
  measured?: Measured,
) {
  const target = document.createElement('div');
  if (measured) {
    target.setAttribute('aria-hidden', 'true');
    target.inert = true;
    target.style.cssText = `position:fixed;top:0;left:-${measured.width + 2000}px;width:${measured.width}px`;
  } else target.hidden = true;
  document.body.append(target);
  const inputs = () => host.get() as unknown as Record<string, unknown>;
  let frame: Frame | undefined;
  let off: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const failed = new Promise<never>((_, no) => {
      const fail = (why: string) => no(new Error(why));
      timer = setTimeout(() => fail('The game took too long'), ms);
      const made = mountFrame({
        target,
        src,
        // Frame addresses come from the server, which names their origin.
        origin: new URL(src, location.href).origin,
        manifest: manifestFor(
          'Sample',
          measured ? [BRIDGE_NAMESPACE, DEBUG_NAMESPACE] : [BRIDGE_NAMESPACE],
        ),
        inputs: inputs(),
        call: measured
          ? (namespace, operation, args) =>
              namespace === DEBUG_NAMESPACE
                ? measured.debug(operation, args).catch((e) => {
                    no(e);
                    throw e;
                  })
                : roomBridge(
                    // Whoever measures decides which moves are played.
                    () => ({ ok: false, reason: 'Not now' }),
                    () => measured.height ?? 0,
                    () => (measured.height ?? 0) > measured.width,
                  )(namespace, operation, args)
          : bridgeFor(host),
        onResize: measured
          ? (h) => {
              made.iframe.style.height = `${h}px`;
            }
          : undefined,
        onError: fail,
        onStop: fail,
      });
      frame = made;
      if (measured) {
        made.iframe.style.cssText = `display:block;border:0;width:${measured.width}px;height:700px`;
        made.iframe.tabIndex = -1;
        off = host.subscribe(() => made.update(inputs()));
      }
      made.ready.catch(no);
    });
    return await Promise.race([work, failed]);
  } finally {
    clearTimeout(timer);
    off?.();
    frame?.unmount();
    target.remove();
  }
}
