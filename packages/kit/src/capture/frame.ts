// The frame's end of a capture.
import { BRIDGE_NAMESPACE } from '../runtime/bridge';
import { answerAsk, BRIDGE_CAPTURE, FRAME_BYTES, readAsk } from './bridge';
import { drawPage, toJpeg } from './draw';

type Call = (namespace: string, operation: string, args: object) => Promise<unknown>;

/** Answers the host's requests for a picture of this frame. Other notices pass through. */
export function answerCaptures<R extends object>(
  runtime: R & { call?: Call; onReveal?: (id: string) => void },
) {
  let busy = false;
  const other = runtime.onReveal;
  runtime.onReveal = async (text) => {
    const ask = readAsk(text);
    if (!ask) return other?.(text);
    if (busy) return;
    busy = true;
    const call = (args: object) => runtime.call!(BRIDGE_NAMESPACE, BRIDGE_CAPTURE, args);
    try {
      let picture: string | null = null;
      try {
        const canvas = await drawPage({ scale: ask.scale, background: `#${ask.background}` });
        picture = toJpeg(canvas, FRAME_BYTES);
      } catch {
        picture = null;
      }
      await answerAsk(call, ask.id, picture);
    } catch {
      // An uncaught error here would stop the game.
    } finally {
      busy = false;
    }
  };
  return runtime;
}
