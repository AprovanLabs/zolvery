import { type Frame, manifestFor, mountFrame } from '@zolvery/frame/host';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { BRIDGE_NAMESPACE, bridgeFor, type MatchHost } from 'zolvery/runtime';
import { useSession } from './api';

export const useObservation = (host: MatchHost) => useSyncExternalStore(host.subscribe, host.get);

/** Shows a game's view for one match. The only place the app mounts frames. */
export function GameFrame({
  src,
  title,
  host,
  onFail,
}: {
  src: string;
  title: string;
  host: MatchHost;
  onFail: (reason: string) => void;
}) {
  const { frameOrigin } = useSession();
  const target = useRef<HTMLDivElement>(null);
  const fail = useRef(onFail);
  fail.current = onFail;
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let live = true;
    setReady(false);
    const inputs = () => host.get() as unknown as Record<string, unknown>;
    const frame: Frame = mountFrame({
      target: target.current!,
      src,
      title,
      origin: frameOrigin ?? undefined,
      manifest: manifestFor(title, [BRIDGE_NAMESPACE]),
      inputs: inputs(),
      call: bridgeFor(host),
      onResize: (h) => {
        frame.iframe.style.height = `${h}px`;
      },
      onError: (r) => live && fail.current(r),
      onStop: (r) => live && fail.current(r),
    });
    frame.ready.then(
      () => live && setReady(true),
      (e: Error) => live && fail.current(e.message),
    );
    const off = host.subscribe(() => frame.update(inputs()));
    return () => {
      live = false;
      off();
      frame.unmount();
    };
  }, [src, title, host, frameOrigin]);

  return <div ref={target} className="game-frame" data-ready={ready || undefined} />;
}
