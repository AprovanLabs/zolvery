// The pictures in this game's `art/` folder, as addresses by name.
let kept: Record<string, string> = {};

export const keepArt = (art: Record<string, string>) => {
  kept = art;
};

export const keptArt = (name: string): string | undefined =>
  Object.hasOwn(kept, name) ? kept[name] : undefined;
