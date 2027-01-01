// Lets features find where things are drawn inside a mounted game frame.
import type { FrameLocator } from 'zolvery/locate/bridge';

const frames = new Map<HTMLIFrameElement, FrameLocator>();

/** Registers how to ask one mounted frame. Returns the way to forget it. */
export function locatable(iframe: HTMLIFrameElement, ask: FrameLocator) {
  frames.set(iframe, ask);
  return () => void frames.delete(iframe);
}

/** The way to ask the frame inside `within`, with its iframe. */
export function locatorIn(within: Element | null | undefined) {
  for (const [iframe, ask] of frames)
    if (within?.contains(iframe) && iframe.closest('[data-ready]')) return { iframe, ask };
  return null;
}
