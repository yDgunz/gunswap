import { Box3 } from 'three';
import { expect, it } from 'vitest';
import { composeAct, Pattern, prelude, type RandomOptions } from '../src/core';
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
