/**
 * The juggling library: siteswap notation, scheduling, physics and search.
 * It knows nothing about rendering or the DOM, and can be used on its own.
 */
export * from './body';
export * from './posture';
export * from './collide';
export * from './errors';
export * from './machine';
export * from './notation';
export * from './pattern';
export { PROP_SHAPES, type PropKind } from './props';
export { randomPattern, type RandomOptions } from './random';
export { composeAct, composing, labelProps, prelude, type Act, type Caption, type Tableau } from './routine';
export * from './schedule';
export * from './search';
export { composeSong, noteName, noteNumber, noteOf, readPart, type Song } from './song';
export { arrange, Frame, type Formation, type Stance } from './stance';
export * from './surface';
export { swapLandings, timedThrows, type Moment, type TimedThrow } from './timeline';
export { CROSSINGS, fitFlourish, FLOURISHES, type Flourish } from './flourish';
export type { HandPose } from './handTrack';
export type { Vec3 } from './vec3';
