// Everything a video or still spec needs.
export { GAMES, COUNT, TAGLINE, WHERE, SUB, PANEL, logo, mark, brandColor } from '../kit/brand.mjs';
export { prompt, runs } from '../kit/runs.mjs';
export { meta, nameOf, cropOf, frameOf, pic, frame, still } from './takes.mjs';
export { clip, img, place, box } from './timeline.mjs';
export * from './stills.mjs';
export { storefront, lineup } from './store.mjs';
export { wrist } from './wrist.mjs';
export { sceneStill, sceneTake } from '../kit/phones.mjs';
export { image as captured } from '../kit/device.mjs';

/** Makes each value of an object lazy, so a spec touches only the takes it uses. */
export const lazy = (o) => Object.defineProperties({}, Object.fromEntries(Object.entries(o).map(([k, f]) => [k, { get: f, enumerable: true }])));
