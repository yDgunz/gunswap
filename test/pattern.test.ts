import { describe, expect, it } from 'vitest';
import {
  countCollisions, createHandPose, createPropPose, DEFAULT_SPEC, Pattern, PROP_SHAPES, SURFACE_PRESETS, type PatternSpec,
  type Side,
} from '../src/core';
import { distance, length } from '../src/core/vec3';
import { EXAMPLES } from '../src/library/examples';

const compile = (spec: Partial<PatternSpec>) => new Pattern({ ...DEFAULT_SPEC, ...spec });
const all = EXAMPLES.flatMap((g) => g.examples);

describe('every example', () => {
  it.each(all.map((e) => [e.name, e.spec] as const))('%s moves smoothly', (_, spec) => {
    const pattern = new Pattern(spec);
    const dt = 0.0005;
    const [a, b] = [createPropPose(), createPropPose()];
    const [h, k] = [createHandPose(), createHandPose()];
    // Nothing may teleport: over half a millisecond, a 14 m/s prop moves 7 mm.
    for (let t = 0; t < Math.min(pattern.loop, 6); t += dt) {
      for (let i = 0; i < pattern.props.length; i++) {
        pattern.sampleProp(a, i, t);
        pattern.sampleProp(b, i, t + dt);
        if (!(distance(a.position, b.position) < 14 * dt))
          expect.fail(`prop ${i} jumps ${distance(a.position, b.position)} m at beat ${t / spec.beat}`);
        if (pattern.props[i].kind === 'club' && !(distance(a.axis, b.axis) < 60 * dt))
          expect.fail(`club ${i} snaps ${distance(a.axis, b.axis)} at beat ${t / spec.beat}`);
        if (!(Math.abs(length(a.axis) - 1) < 1e-6)) expect.fail(`axis is not a unit vector`);
      }
      for (let j = 0; j < pattern.jugglerCount; j++)
        for (const side of ['left', 'right'] as Side[]) {
          pattern.sampleHand(h, j, side, t);
          pattern.sampleHand(k, j, side, t + dt);
          if (!(distance(h.position, k.position) < 14 * dt)) expect.fail(`${side} hand jumps at ${t}`);
          if (!(distance(h.palm, k.palm) < 0.2)) expect.fail(`${side} palm flips at ${t}`);
        }
    }
  });

  it.each(all.map((e) => [e.name, e.spec] as const))('%s repeats exactly', (_, spec) => {
    const pattern = new Pattern(spec);
    const [a, b] = [createPropPose(), createPropPose()];
    for (let i = 0; i < pattern.props.length; i++) {
      pattern.sampleProp(a, i, 0.123);
      pattern.sampleProp(b, i, 0.123 + pattern.loop);
      expect(distance(a.position, b.position)).toBeLessThan(1e-6);
    }
  });
});

describe('Pattern', () => {
  it('derives the number of props', () => {
    expect(compile({ siteswap: '3' }).props).toHaveLength(3);
    expect(compile({ siteswap: '[54]24' }).props).toHaveLength(5);
    expect(compile({ siteswap: '(6x,4)*' }).props).toHaveLength(5);
    expect(compile({ siteswap: '<4P3|34P>' }).props).toHaveLength(7);
  });

  it('throws props under gravity', () => {
    // A 5 with a dwell of 1 flies for 4 beats, so it rises g·t²/8 above the hands.
    const pattern = compile({ siteswap: '5', beat: 0.25, dwell: 1, path: '(20)' });
    const pose = createPropPose();
    let top = 0;
    for (let t = 0; t < pattern.loop; t += 0.001) {
      pattern.sampleProp(pose, 0, t);
      top = Math.max(top, pose.position.y);
    }
    expect(top).toBeCloseTo(1.05 + 9.8 / 8, 2);
  });

  it('keeps a cascade free of collisions, and notices when there are some', () => {
    expect(countCollisions(compile({ siteswap: '3' }))).toBe(0);
    expect(countCollisions(compile({ siteswap: '(4x,4x)', path: '(20)' }))).toBeGreaterThan(0);
  });

  it('keeps very long dwells physical', () => {
    expect(() => compile({ siteswap: '31', dwell: 1.9 })).not.toThrow();
  });

  it('points at the throw whose bounce is impossible', () => {
    expect(() => compile({ siteswap: '35B' })).toThrow(expect.objectContaining({ name: 'PatternError' }));
    expect(() => compile({ siteswap: '5B' })).toThrow(/Add a surface/);
  });

  it('knows when and where props bounce', () => {
    const p = compile({ siteswap: '5B{L}3', surfaces: SURFACE_PRESETS.floor, beat: 0.3 });
    const bounces = p.bouncesBetween(1, 1 + p.loop);
    // One of every two throws bounces.
    expect(bounces).toHaveLength(Math.round(p.loop / p.spec.beat / 2));
    const pose = createPropPose();
    for (const { time, prop, position, speed } of bounces) {
      p.sampleProp(pose, prop, time);
      expect(pose.position.y).toBeCloseTo(PROP_SHAPES.ball.radius, 5);
      expect(pose.position.x).toBeCloseTo(position.x, 5);
      expect(speed).toBeGreaterThan(2);
    }
    expect(compile({ siteswap: '531' }).hasBounces).toBe(false);
  });

  it.each(all.map((e) => [e.name, e.spec] as const))('props never touch in %s', (_, spec) => {
    expect(countCollisions(new Pattern(spec))).toBe(0);
  });
});
