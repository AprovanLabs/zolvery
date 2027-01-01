// Errors that stopped a page from drawing.

let heard: ((error: unknown) => void) | undefined;
/** Tells `fn` about each error that stopped a page from drawing. */
export function onCrash(fn: (error: unknown) => void) {
  heard = fn;
}
export const crashed = (error: unknown) => heard?.(error);
