import { cross, vec, type Vec3 } from './vec3';

/** A square that props bounce off, as the user describes it. */
export interface SurfaceSpec {
  x: number;
  y: number;
  z: number;
  /** Degrees from a floor (0) through a wall (90) to a ceiling (180). */
  tilt: number;
  /** Degrees around the vertical that a tilted surface faces. 0 faces the juggler, 90 faces their right. */
  heading: number;
  /** Half the length of a side, in metres. */
  size: number;
  /** The note it plays, as a MIDI number. Without one, it is given a note by its place in the list. */
  note?: number;
}

/** The same square, ready for geometry. `right` and `up` are unit vectors along its sides. */
export interface Surface {
  center: Vec3;
  normal: Vec3;
  right: Vec3;
  up: Vec3;
  size: number;
  note?: number;
}

const RADIANS = Math.PI / 180;

export function toSurface({ x, y, z, tilt, heading, size, note }: SurfaceSpec): Surface {
  const t = tilt * RADIANS;
  const h = heading * RADIANS;
  const normal = vec(Math.sin(t) * Math.sin(h), Math.cos(t), Math.sin(t) * Math.cos(h));
  // One pair of sides is always horizontal.
  const right = vec(Math.cos(h), 0, -Math.sin(h));
  return { center: vec(x, y, z), normal, right, up: cross(normal, right), size, note };
}

const surface = (spec: Partial<SurfaceSpec>): SurfaceSpec => ({
  x: 0,
  y: 0,
  z: 0,
  tilt: 0,
  heading: 0,
  size: 1,
  ...spec,
});

export const SURFACE_PRESETS = {
  floor: [surface({})],
  slope: [surface({ z: -0.4, tilt: 15 })],
  wall: [surface({ y: 1.4, z: -1.4, tilt: 90, size: 1.2 })],
  floorAndWall: [surface({ z: -0.5 }), surface({ y: 1, z: -1.5, tilt: 90 })],
  valley: [
    surface({ x: 0.45, y: 0.25, tilt: 28, heading: -90, size: 0.5 }),
    surface({ x: -0.45, y: 0.25, tilt: 28, heading: 90, size: 0.5 }),
  ],
} satisfies Record<string, SurfaceSpec[]>;
