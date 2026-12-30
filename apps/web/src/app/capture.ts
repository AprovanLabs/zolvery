// Lets features take a picture of the page, including the games in its frames.
import type { FrameCapture } from 'zolvery/capture';

const frames = new Map<HTMLIFrameElement, FrameCapture>();

/** Registers how to picture one mounted frame. Returns the way to forget it. */
export function picturable(iframe: HTMLIFrameElement, ask: FrameCapture) {
  frames.set(iframe, ask);
  return () => void frames.delete(iframe);
}

/** A JPEG data URL of what this window shows. */
export async function screenshot(limits: { bytes: number; side: number }) {
  const { capturePage } = await import('zolvery/capture');
  return capturePage((f) => frames.get(f), limits);
}
