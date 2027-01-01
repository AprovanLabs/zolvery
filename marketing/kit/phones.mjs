// The phones the toolkit records whole app screens for. capture/phone.ts records on them
// and compose/store.mjs finds what was recorded by these names.

/**
 * `still` and `film` are the screen in CSS pixels. `bars` is what the phone and its native app
 * draw above and below the page, in the same pixels.
 */
export const PHONES = {
  // Tall enough that boards such as Hockey's stand upright over their buttons.
  android: {
    still: { w: 400, h: 720, dpr: 2.5 },
    film: { w: 400, h: 720, dpr: 2.25 },
  },
  // A 6.3-inch iPhone: 62 points of status bar over the app's 36-point back bar, and the home indicator's 34.
  iphone: {
    still: { w: 402, h: 874, dpr: 3 },
    film: { w: 402, h: 874, dpr: 2 },
    bars: { status: 62, back: 36, bottom: 34 },
  },
};
/** The phone each store's media shows. */
export const PHONE_OF = { google: 'android', apple: 'iphone' };

/** Names of a scene's take and still on one phone. */
export const sceneTake = (phone, scene) => `${phone}-film-${scene}`;
export const sceneStill = (phone, scene) => `${phone}-still-${scene}`;
