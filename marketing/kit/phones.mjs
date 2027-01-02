// The phones and tablets the toolkit records whole app screens for. capture/phone.ts records on
// them and compose/store.mjs finds what was recorded by these names.

/**
 * `app` is the native app that hosts the page. `still` and `film` are the screen in CSS pixels.
 * `bars` is what the device and its native app draw above and below the page, in the same pixels.
 * `tablet` draws an iPad's status bar in place of an iPhone's. `tabs` is the room above and below the
 * catalog at the root of the Games tab, where the tab bar replaces the back bar: at the top on an
 * iPad and at the bottom on an iPhone.
 */
const screen = (app, w, h, still, film, bars) => ({ app, still: { w, h, dpr: still }, film: { w, h, dpr: film }, bars });
// An iPad: 32 points of status bar over the same 36-point back bar, or the tab bar, and the home indicator's 20.
const PAD = { status: 32, back: 36, tabs: { top: 64, bottom: 20 }, bottom: 20, tablet: true };

export const PHONES = {
  // Tall enough that boards such as Hockey's stand upright over their buttons.
  android: screen('android', 400, 720, 2.5, 2.25),
  // A 6.3-inch iPhone: 62 points of status bar over the app's 36-point back bar, and the home indicator's 34.
  iphone: screen('ios', 402, 874, 3, 2, { status: 62, back: 36, tabs: { top: 0, bottom: 83 }, bottom: 34 }),
  // A 13-inch iPad held sideways, the size the App Store asks for.
  ipad: screen('ios', 1376, 1032, 2, 1.25, PAD),
  'ipad-portrait': screen('ios', 1032, 1376, 2, 1.25, PAD),
  // An iPad mini, where a game fills more of the screen. Videos and posts use it to stay legible on a phone.
  'ipad-mini': screen('ios', 1132, 744, 2, 1.5, PAD),
  'ipad-mini-portrait': screen('ios', 744, 1132, 2, 1.5, PAD),
};
/** The screen each storefront's media shows. */
export const PHONE_OF = { google: 'android', apple: 'iphone', ipad: 'ipad' };
/** Where a scene is recorded when it doesn't say. */
export const EVERY = [PHONE_OF.google, PHONE_OF.apple];

/** Names of a scene's take and still on one phone. */
export const sceneTake = (phone, scene) => `${phone}-film-${scene}`;
export const sceneStill = (phone, scene) => `${phone}-still-${scene}`;
