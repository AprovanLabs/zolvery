// Everything a capture spec needs. Import it as `kit`.
export * from './lib';
export * from './phone';
export * from './plays';
export * from './sim';
export * from './spec';
export * from './moments';
export * as app from './app';
export { recorder, clockScript } from './recorder';
export { voice, voiceTake, pageTake, spotsOf } from '../voice/take';
export { miniGame, miniTake } from '../voice/mini';
export { utter } from '../voice/audio.mjs';
export { LEGAL, legalTurn, rulesOf } from '../voice/legal';
export { describe, fromMini, fromWidget, fromControls } from '../voice/describe.mjs';
export { runs, prompt } from '../kit/runs.mjs';
export { stillFile } from '../kit/takes.mjs';
export { ff } from '../kit/env.mjs';
