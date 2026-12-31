import { vec, type Vec3 } from './vec3';

/** Where a juggler stands. `facing` is in degrees; 0 looks along -z. */
export interface Stance {
  x: number;
  z: number;
  facing: number;
}

export type Formation = 'facing' | 'line' | 'side' | 'back';

/** Arranges jugglers `spacing` metres apart. */
export function arrange(count: number, formation: Formation, spacing: number): Stance[] {
  // Neighbours on a circle are `spacing` apart, which for two means either side of the middle.
  const radius = count > 1 ? spacing / 2 / Math.sin(Math.PI / count) : 0;
  return Array.from({ length: count }, (_, i) => {
    const turn = i / count;
    const angle = turn * 2 * Math.PI;
    const row = (i - (count - 1) / 2) * spacing;
    switch (formation) {
      case 'facing':
        return tidy(-radius * Math.sin(angle), radius * Math.cos(angle), turn * 360);
      case 'back':
        return tidy(-radius * Math.sin(angle), radius * Math.cos(angle), turn * 360 + 180);
      case 'line':
        return tidy(0, row, 0);
      case 'side':
        return tidy(row, 0, 0);
    }
  });
}

const tidy = (x: number, z: number, facing: number): Stance => ({
  x: Math.round(x * 1000) / 1000 + 0,
  z: Math.round(z * 1000) / 1000 + 0,
  facing: Math.round(facing * 10) / 10 % 360,
});

/** Converts between a juggler's own directions (x right, y up, z backwards) and the world's. */
export class Frame {
  private readonly cos: number;
  private readonly sin: number;

  constructor(readonly stance: Stance) {
    const angle = (stance.facing * Math.PI) / 180;
    this.cos = Math.cos(angle);
    this.sin = Math.sin(angle);
  }

  direction(v: Vec3): Vec3 {
    return vec(v.x * this.cos - v.z * this.sin, v.y, v.x * this.sin + v.z * this.cos);
  }

  point(v: Vec3): Vec3 {
    const d = this.direction(v);
    return vec(d.x + this.stance.x, d.y, d.z + this.stance.z);
  }

  /** The reverse of `direction`. */
  localDirection({ x, y, z }: Vec3): Vec3 {
    return vec(x * this.cos + z * this.sin, y, -x * this.sin + z * this.cos);
  }

  /** The reverse of `point`. */
  local(p: Vec3): Vec3 {
    const x = p.x - this.stance.x;
    const z = p.z - this.stance.z;
    return vec(x * this.cos + z * this.sin, p.y, -x * this.sin + z * this.cos);
  }
}
