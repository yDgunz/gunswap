import { Bone, Matrix4, MeshBasicMaterial, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { BODY, DEFAULT_SPEC, measureJoints, Pattern, postureInto, solveArm, UPRIGHT, type PatternSpec } from '../src/core';
import { vec } from '../src/core/vec3';
import { EXAMPLES } from '../src/library/examples';
import { Figure } from '../src/render/figure';
import { armBone, BONES, REST_ARM, REST_WRIST, rest } from '../src/render/rig';

const DEGREES = 180 / Math.PI;
const CASES = EXAMPLES.flatMap((g) => g.examples).map((e) => [e.name, e.spec] as const);

/** Goes through a pattern, giving the joints of each arm in degrees, as if it were the right one. */
function forJoints(spec: PatternSpec, see: (joints: ReturnType<typeof measureJoints>, bones: Bone[], side: 1 | -1) => void): void {
  const pattern = new Pattern(spec);
  const figure = new Figure(pattern, 0, new MeshBasicMaterial());
  const { bones } = figure as unknown as { bones: Bone[] };
  for (let t = 0; t < Math.min(pattern.period, 4); t += 1 / 60) {
    figure.update(t);
    for (const side of [1, -1] as const) {
      const at = (v: Vector3) => v.setX(v.x * side);
      const [shoulder, elbow, wrist] = (['upper', 'below', 'hand'] as const).map((part) => at(bones[armBone(side, part)].position.clone()));
      const hand = bones[armBone(side, 'hand')].quaternion;
      const hinge = wrist.clone().sub(elbow).cross(elbow.clone().sub(shoulder)).normalize();
      const joints = measureJoints({ shoulder, elbow, hinge }, wrist, at(new Vector3(0, 1, 0).applyQuaternion(hand)), at(new Vector3(0, 0, -1).applyQuaternion(hand)));
      for (const name of Object.keys(joints) as (keyof typeof joints)[]) joints[name] *= DEGREES;
      see(joints, bones, side);
    }
  }
}

describe('joints', () => {
  it('are measured the way that they turn', () => {
    // An upper arm that hangs, with the forearm level ahead of it.
    const arm = { shoulder: vec(0, 1.3, 0), elbow: vec(0, 1, 0), hinge: vec(-1, 0, 0) };
    const wrist = vec(0, 1, -0.3);
    const ahead = vec(0, 0, -1);
    expect(measureJoints(arm, wrist, vec(-1, 0, 0), ahead).roll).toBeCloseTo(0);
    expect(measureJoints(arm, wrist, vec(0, 1, 0), ahead).roll).toBeCloseTo(-Math.PI / 2);
    expect(measureJoints(arm, wrist, vec(0, -1, 0), ahead).roll).toBeCloseTo(Math.PI / 2);
    expect(measureJoints(arm, wrist, vec(0, 1, 0), ahead).elbow).toBeCloseTo(Math.PI / 2);
    const [c, s] = [Math.cos(0.5), Math.sin(0.5)];
    // Palm up, and bent up at the wrist.
    expect(measureJoints(arm, wrist, vec(0, c, s), vec(0, s, -c)).flex).toBeCloseTo(0.5);
    // Palm in, and bent towards the thumb, which is up.
    expect(measureJoints(arm, wrist, vec(-1, 0, 0), vec(0, s, -c)).tilt).toBeCloseTo(0.5);
  });

  it.each(CASES)('go no further than they can in %s', (_, spec) => {
    forJoints(spec, ({ elbow, roll, flex, tilt }) => {
      expect(elbow).toBeGreaterThan(5);
      expect(elbow).toBeLessThan(145);
      expect(Math.abs(roll + 10)).toBeLessThan(108);
      expect(Math.abs(flex)).toBeLessThan(65);
      expect(tilt).toBeGreaterThan(-38);
      expect(tilt).toBeLessThan(30);
    });
  });

  it('do not wring the forearm with hands overhead', () => {
    forJoints({ ...DEFAULT_SPEC, path: '(20,60)(12,75)' }, ({ roll }) => expect(Math.abs(roll + 10)).toBeLessThan(110));
  });
});

describe('the shoulder', () => {
  it('goes up with a raised arm and forward with one that reaches across', () => {
    const low = solveArm(vec(0.22, 1, 0), 1);
    expect(solveArm(vec(0.25, 1.8, 0), 1).up).toBeGreaterThan(low.up + 0.1);
    expect(solveArm(vec(-0.2, 1.05, 0), 1).forward).toBeGreaterThan(low.forward + 0.2);
    expect(solveArm(vec(0.1, 1.05, 0.5), 1).forward).toBeLessThan(0);
  });

  it('stays as far from the breastbone', () => {
    const { collar, shoulder } = solveArm(vec(-0.2, 1.4, 0), 1, { turn: 0.1, lean: 0.05, arch: 0.02 });
    const span = (a: typeof collar, b: typeof collar) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
    expect(span(collar, shoulder)).toBeCloseTo(span(BODY.collar, BODY.shoulder), 6);
  });
});

describe('bones', () => {
  it('start where the body is modelled', () => {
    const bones = Array.from({ length: BONES }, () => new Bone());
    rest(bones);
    for (const side of [1, -1] as const) {
      const { x, y, z } = bones[armBone(side, 'below')].position;
      expect([x * side, y, z].map((v) => +v.toFixed(6))).toEqual([REST_ARM.elbow.x, REST_ARM.elbow.y, REST_ARM.elbow.z].map((v) => +v.toFixed(6)));
      expect(bones[armBone(side, 'hand')].position.y).toBeCloseTo(REST_WRIST.y);
      expect(bones[armBone(side, 'biceps')].scale.x).toBeCloseTo(1, 2);
    }
  });

  it('have the biceps bulge as the elbow bends', () => {
    const seen: [number, number][] = [];
    forJoints({ ...DEFAULT_SPEC, path: '(20,40)(12,-10)' }, ({ elbow }, bones, side) => seen.push([elbow, bones[armBone(side, 'biceps')].scale.x]));
    seen.sort(([a], [b]) => a - b);
    expect(seen[seen.length - 1][1]).toBeGreaterThan(seen[0][1] + 0.05);
  });

  it('meet end to end', () => {
    forJoints({ ...DEFAULT_SPEC, path: '(30,20)(-10,-5)' }, (_, bones, side) => {
      const [upper, below, hand] = (['upper', 'below', 'hand'] as const).map((part) => bones[armBone(side, part)]);
      const tip = (bone: Bone, length: number) => new Vector3(0, length, 0).applyMatrix4(new Matrix4().compose(bone.position, bone.quaternion, bone.scale));
      expect(tip(upper, BODY.upperArm).distanceTo(below.position)).toBeLessThan(1e-6);
      expect(tip(below, BODY.forearm).distanceTo(hand.position)).toBeLessThan(1e-6);
    });
  });
});

describe('the ribcage', () => {
  it.each(CASES)('stays calm in %s', (_, spec) => {
    const pattern = new Pattern(spec);
    const [now, last] = [{ ...UPRIGHT }, { ...UPRIGHT }];
    for (let t = 0; t < Math.min(pattern.period, 4); t += 1 / 60) {
      postureInto(now, pattern, 0, t);
      expect(Math.max(Math.abs(now.turn), Math.abs(now.lean), Math.abs(now.arch))).toBeLessThan(0.2);
      if (t) expect(Math.abs(now.turn - last.turn) * 60).toBeLessThan(1.5);
      Object.assign(last, now);
    }
  });
});
