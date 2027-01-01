// The pictures in this game's `art/` folder, by name.

/** One SVG element: its tag, its attributes as React names them, and what it holds. */
export type ArtShape = [tag: string, traits: Record<string, string>, inside?: ArtShape[]];

/** The address of a picture, or the shapes of one whose `currentColor` can change. */
export type KeptArt = string | { box: string; shapes: ArtShape; usual?: string };

let kept: Record<string, KeptArt> = {};

export const keepArt = (art: Record<string, KeptArt>) => {
  kept = art;
};

export const keptArt = (name: string): KeptArt | undefined =>
  Object.hasOwn(kept, name) ? kept[name] : undefined;
