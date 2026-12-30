import { Box3 } from 'three';
import { expect, it } from 'vitest';
import { composeAct, createPropPose, Pattern, prelude, type RandomOptions } from '../src/core';
import { Framing } from '../src/render/framing';

it.each<RandomOptions>([{}, { mode: 'passing' }, { style: 'bounce' }, { style: 'club' }, { props: 5 }, { props: 8 }])(
  'keeps the camera still from one act to the next with %o',
  { timeout: 60_000 },
  (options) => {
    let state = 5;
    const random = () => (state = (state * 16807) % 2147483647) / 2147483647;
    const views = Array.from({ length: 3 }, (_, i) => {
      const { spec, handover } = i ? composeAct(options, random) : prelude(options);
      const box = new Box3();
      const company = new Framing(new Pattern(spec), 0.1).sampleInto(box, handover * spec.beat);
      return [...box.min.toArray(), ...box.max.toArray(), company];
    });
    for (const view of views) view.forEach((v, i) => expect(Math.abs(v - views[0][i])).toBeLessThan(0.02));
  },
);

it.each<RandomOptions>([{}, { style: 'bounce' }, { style: 'club' }, { props: 7 }])(
  'keeps the floor below every prop with %o',
  { timeout: 60_000 },
  (options) => {
    let state = 11;
    const random = () => (state = (state * 16807) % 2147483647) / 2147483647;
    const pattern = new Pattern(composeAct(options, random).spec);
    const framing = new Framing(pattern, 0.08, -0.004);
    const pose = createPropPose();
    for (let time = 0; time < pattern.period; time += 0.02) {
      const floor = framing.floorAt(time);
      expect(floor).toBeGreaterThan(-0.005);
      pattern.props.forEach((_, prop) => {
        pattern.sampleProp(pose, prop, time);
        if (pose.presence === 1) expect(pose.position.y).toBeGreaterThan(floor);
      });
    }
  },
);
