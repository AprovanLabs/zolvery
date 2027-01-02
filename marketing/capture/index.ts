// Everything a capture spec needs. Import it as `kit`.
export * from './lib';
export * from './phone';
export * from './plays';
export * from './sim';
export * from './spec';
export { takeScene } from './take';
export * from './moments';
export * as app from './app';
export { runs, prompt } from '../kit/runs.mjs';
export { stillFile } from '../kit/takes.mjs';
export { ff } from '../kit/env.mjs';
export { widgetVideo } from './widget';
export type { MiniStep, MiniLog, MiniGame } from './mini';
export { watchVideo, type WatchStep, type WatchLog, type WatchGame } from './wrist';
export { voiceTake, tryVoice, type VoiceTake, type Said } from './voice';
