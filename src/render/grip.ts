import { Quaternion, Vector3 } from 'three';
import type { HandPose, PropKind, Vec3 } from '../core';
import { smoothstep } from '../core/vec3';
import { DIGITS, type Digit } from './sculpt';

/**
 * How hands hold each kind of prop, for a right hand. A left one is its mirror image.
 * As in `sculpt`, +x is the thumb's side, +y is out of the palm, and −z is where fingers point.
 */

/** From the middle of the hand to the point of the prop that it holds. */
const HELD_AT: Record<PropKind, Vector3> = {
  // Resting in the palm.
  ball: new Vector3(0, 0.0475, -0.004),
  // A handle lies across the base of the fingers, on its way to the heel of the hand.
  club: new Vector3(0, 0.0225, -0.012),
  // A ring is flat against the fingers, with its rim between them and the thumb.
  ring: new Vector3(0, 0.0135, -0.034),
};

const DEGREES = Math.PI / 180;
/** The angle between a handle and the way the hand points: what a grip is made for, and what a wrist can do. */
const HANDLE = 62 * DEGREES;
const HANDLE_MIDDLE = 64 * DEGREES;
const HANDLE_RANGE = 25 * DEGREES;
/** How far palms turn in from facing up, to take hold of a club. */
const TURN_IN = 60 * DEGREES;
/** How much a straight wrist matters, compared with that. */
const STRAIGHTEN = 4;
/** The furthest a wrist bends to face a ball the way it goes. */
const PALM_RANGE = 36 * DEGREES;
/** The furthest it bends back to claw, with the fingers up. */
const CLAW_RANGE = 60 * DEGREES;
/** How far the wrist bends for that, compared with how far up the fingers should point. */
const CLAW_BEND = 1.3;
/** How far fingers that should point back are turned from the line of the forearm. */
const TURN_OUT = 0.9;
/** The furthest a hand points away from the middle of a ring that it holds. */
const RING_RANGE = 76 * DEGREES;

/** Keeps an angle within `most` of nothing, coming up to that gradually so that hands don't stop dead there. Less sharpness is more gradual. */
const within = (angle: number, most: number, sharpness = 6): number => angle / (1 + Math.abs(angle / most) ** sharpness) ** (1 / sharpness);

const palm = new Vector3();
const thumb = new Vector3();
const lean = new Vector3();
const across = new Vector3();
const forearm = new Vector3();
const points = new Vector3();

/**
 * Finds how a right hand is turned to hold a kind of prop, as the directions of its palm and its fingers.
 * `arm` is which way the forearm points.
 */
function aim(kind: PropKind, pose: HandPose, arm: Vector3): void {
  palm.copy(pose.palm as Vector3);
  points.copy(pose.fingers as Vector3);
  thumb.copy(points).cross(palm).normalize();
  if (kind === 'ball') {
    // Penguins have their fingers turned out and back. Bend the wrist that way, but not all of it.
    across.copy(points).multiplyScalar(TURN_OUT * smoothstep(Math.min(1, Math.max(0, -1.5 * points.dot(arm))))).add(arm).normalize();
    // Any turn about the ball holds it just as well, so stay in line with the forearm. The palm faces the way
    // the ball goes, as far as the wrist allows.
    const along = palm.dot(across);
    const back = Math.asin(Math.min(1, Math.max(0, points.y))) * (1 - palm.y) * 0.5;
    const most = Math.sin(PALM_RANGE);
    palm.addScaledVector(across, -along).normalize();
    points.copy(across);
    const straight = Math.asin(most * Math.tanh(along / most));
    const bent = back > 0 ? within(straight + back * CLAW_BEND, CLAW_RANGE) : straight;
    points.multiplyScalar(Math.cos(bent)).addScaledVector(palm, -Math.sin(bent));
    palm.multiplyScalar(Math.cos(bent)).addScaledVector(across, Math.sin(bent));
    return;
  }
  lean.copy(pose.lean as Vector3);
  if (kind === 'club') {
    // Square to the handle, the palm faces up and in.
    palm.multiplyScalar(Math.cos(TURN_IN)).addScaledVector(thumb, -Math.sin(TURN_IN));
    palm.addScaledVector(lean, -palm.dot(lean)).normalize();
    // Any turn about the handle holds it just as well. The one that is square to the forearm too has the wrist
    // straight, so go that way, the more so the further they are from being in line, when there is no such turn.
    across.copy(lean).cross(arm);
    palm.addScaledVector(across, STRAIGHTEN * Math.max(0, across.dot(palm))).normalize();
    // The handle comes out past the thumb, at whichever angle is kindest to the wrist.
    across.copy(palm).cross(lean);
    const angle = HANDLE_MIDDLE + within(Math.atan2(arm.dot(across), arm.dot(lean)) - HANDLE_MIDDLE, HANDLE_RANGE);
    points.copy(lean).multiplyScalar(Math.cos(angle)).addScaledVector(across, Math.sin(angle));
    return;
  }
  // The palm is against the outer face of a ring.
  palm.set(-1, 0, 0);
  lean.addScaledVector(palm, -lean.dot(palm)).normalize();
  across.copy(palm).cross(lean);
  const angle = Math.atan2(arm.dot(across), arm.dot(lean));
  const turn = within(angle, RING_RANGE);
  points.copy(lean).multiplyScalar(Math.cos(turn)).addScaledVector(across, Math.sin(turn));
}

const BASIS = { x: new Vector3(), z: new Vector3() };
const OTHER = { turn: new Quaternion(), middle: new Vector3() };

function place(kind: PropKind, pose: HandPose, arm: Vector3, turn: Quaternion, middle: Vector3): void {
  aim(kind, pose, arm);
  const { x, z } = BASIS;
  z.copy(points).negate();
  x.copy(palm).cross(z);
  setFromAxes(turn, x, palm, z);
  const at = HELD_AT[kind];
  middle.copy(pose.position as Vector3).addScaledVector(x, -at.x).addScaledVector(palm, -at.y).addScaledVector(z, -at.z);
}

/** Turns a right hand to hold what it does, or is about to, and finds where its middle goes. */
export function hold(pose: HandPose, arm: Vector3, turn: Quaternion, middle: Vector3): void {
  forearm.copy(arm).normalize();
  place(pose.kind, pose, forearm, turn, middle);
  if (pose.nextKind === pose.kind || !pose.change) return;
  place(pose.nextKind, pose, forearm, OTHER.turn, OTHER.middle);
  turn.slerp(OTHER.turn, pose.change);
  middle.lerp(OTHER.middle, pose.change);
}

/** The middle of how far a forearm rolls, from having the thumb up, and how far it could go either way. It eases off long before. */
const ROLL_MIDDLE = -12 * DEGREES;
const ROLL_RANGE = 130 * DEGREES;

/**
 * Keeps a forearm from rolling further than it can. Balls are held just as well at any turn, so the hand goes round what it holds instead.
 * `roll` is how far it would go, about `arm`. `hand` is turned, and `wrist` goes round with it.
 */
export function easeRoll(pose: HandPose, roll: number, arm: Vector3, hand: Quaternion, wrist: Vector3): void {
  const balls = (pose.kind === 'ball' ? 1 - pose.change : 0) + (pose.nextKind === 'ball' ? pose.change : 0);
  const excess = roll - ROLL_MIDDLE - within(roll - ROLL_MIDDLE, ROLL_RANGE, 2);
  if (!balls || Math.abs(excess) < 1e-6) return;
  OTHER.turn.setFromAxisAngle(forearm.copy(arm).normalize(), excess * balls);
  hand.premultiply(OTHER.turn);
  wrist.sub(pose.position as Vector3).applyQuaternion(OTHER.turn).add(pose.position as Vector3);
}

/** The turn that takes x, y and z to three directions at right angles. */
function setFromAxes(out: Quaternion, x: Vector3, y: Vector3, z: Vector3): void {
  const trace = x.x + y.y + z.z;
  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1);
    out.set((y.z - z.y) * s, (z.x - x.z) * s, (x.y - y.x) * s, 0.25 / s);
  } else if (x.x > y.y && x.x > z.z) {
    const s = 2 * Math.sqrt(1 + x.x - y.y - z.z);
    out.set(0.25 * s, (y.x + x.y) / s, (z.x + x.z) / s, (y.z - z.y) / s);
  } else if (y.y > z.z) {
    const s = 2 * Math.sqrt(1 + y.y - x.x - z.z);
    out.set((y.x + x.y) / s, 0.25 * s, (z.y + y.z) / s, (z.x - x.z) / s);
  } else {
    const s = 2 * Math.sqrt(1 + z.z - x.x - y.y);
    out.set((z.x + x.z) / s, (z.y + y.z) / s, 0.25 * s, (x.y - y.x) / s);
  }
}

/** How far each joint of a finger is turned, relative to the one before. */
type Bent = Quaternion[];

const PALM = new Vector3(0, 1, 0);
const KNUCKLES = new Vector3(1, 0, 0);
/** Half the thickness of a palm. */
const PALM_DEPTH = 0.0095;
/** The furthest that joints bend. */
const MOST = [88, 105, 75].map((a) => a * DEGREES);
const THUMB_MOST = [38, 45, 60].map((a) => a * DEGREES);

const vector = ({ x, y, z }: Vec3) => new Vector3(x, y, z);
const about = (axis: Vector3, angle: number) => new Quaternion().setFromAxisAngle(axis, angle);
const waysOf = (digit: Digit) => digit.map(([from, to]) => vector(to).sub(vector(from)));

/** A finger whose joints turn about one axis, by so much each, after going sideways to be nearer to the others. */
function curl(axis: Vector3, angles: number[], together: number): Bent {
  const fan = about(PALM, together);
  const back = fan.clone().invert();
  return angles.map((angle, i) => (i === 0 ? about(axis, angle).multiply(fan) : back.clone().multiply(about(axis, angle)).multiply(fan)));
}

/** A finger whose parts point in the given directions. */
function pointing(digit: Digit, ways: Vector3[]): Bent {
  const turns = waysOf(digit).map((way, i) => new Quaternion().setFromUnitVectors(way.normalize(), ways[i].clone().normalize()));
  return turns.map((turn, i) => (i === 0 ? turn : turns[i - 1].clone().invert().multiply(turn)));
}

/** Bends each joint in turn, until the part beyond it touches what is held. `gap` is the distance to that. */
function close(digit: Digit, axis: Vector3, together: number, most: number[], gap: (point: Vector3) => number): Bent {
  const ways = waysOf(digit).map((way) => way.applyAxisAngle(PALM, together));
  const from = vector(digit[0][0]);
  let bent = 0;
  const angles = ways.map((way, i) => {
    const size = digit[i][3];
    const end = (angle: number) => way.clone().applyAxisAngle(axis, bent + angle);
    const touches = (angle: number) =>
      [0.4, 0.7, 1].some((t) => {
        const point = end(angle).multiplyScalar(t).add(from);
        return gap(point) < size || (i > 0 && point.y < PALM_DEPTH + size && point.z > digit[0][0].z);
      });
    let angle = 0;
    while (angle < most[i] && !touches(angle + DEGREES)) angle += DEGREES;
    // Stopping a little short leaves the rest something to curl round.
    if (i < 2) angle *= 0.93;
    from.add(end(angle));
    bent += angle;
    return angle;
  });
  return curl(axis, angles, together);
}

const gapToBall = (p: Vector3) => p.distanceTo(HELD_AT.ball) - 0.036;
const alongHandle = new Vector3(Math.sin(HANDLE), 0, -Math.cos(HANDLE));
const gapToHandle = (p: Vector3) => p.clone().sub(HELD_AT.club).cross(alongHandle).length() - 0.0115;

interface Poses {
  open: Bent;
  easy: Bent;
  closed: Record<PropKind, Bent>;
}

const degrees = (...angles: number[]) => angles.map((a) => a * DEGREES);

const POSES: Poses[] = DIGITS.map((digit, n) => {
  const [way] = waysOf(digit);
  if (n === DIGITS.length - 1) {
    // The thumb folds in towards the middle of a ball, over a handle, and flat against a ring.
    const axis = way.clone().cross(HELD_AT.ball.clone().sub(vector(digit[0][0]))).normalize();
    return {
      open: curl(axis, degrees(-14, -8, -6), 0),
      easy: curl(axis, degrees(5, 8, 8), 0),
      closed: {
        ball: close(digit, axis, 0, THUMB_MOST, gapToBall),
        club: pointing(digit, [new Vector3(0.6, 0.64, -0.48), new Vector3(-0.2, 0.75, -0.62), new Vector3(0.42, 0.08, -0.9)]),
        ring: pointing(digit, [new Vector3(0.5, 0.66, -0.56), new Vector3(-0.16, 0.24, -0.95), new Vector3(-0.3, -0.12, -0.94)]),
      },
    };
  }
  const fan = Math.atan2(way.x, -way.z);
  return {
    open: curl(KNUCKLES, degrees(-15, -7, -3), 0),
    easy: curl(KNUCKLES, degrees(12, 16, 12), fan * 0.45),
    closed: {
      ball: close(digit, KNUCKLES, fan * 0.6, MOST, gapToBall),
      club: close(digit, KNUCKLES, fan, MOST, gapToHandle),
      ring: curl(KNUCKLES, degrees(-3, -1, 3), fan * 0.85),
    },
  };
});

const CLOSED = new Quaternion();

/** Turns the joints of a finger, for how far closed the hand is, and around what. */
export function bend(joints: { quaternion: Quaternion }[], digit: number, side: 1 | -1, { grip, kind, nextKind, change }: HandPose): void {
  const { open, easy, closed } = POSES[digit];
  joints.forEach(({ quaternion }, i) => {
    quaternion.copy(easy[i]);
    if (grip < 0) quaternion.slerp(open[i], -grip);
    else {
      CLOSED.copy(closed[kind][i]);
      if (change && nextKind !== kind) CLOSED.slerp(closed[nextKind][i], change);
      quaternion.slerp(CLOSED, grip);
    }
    if (side < 0) quaternion.set(quaternion.x, -quaternion.y, -quaternion.z, quaternion.w);
  });
}
