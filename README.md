# Gunswap

A 3D juggling animator for the web, driven by [siteswap](https://en.wikipedia.org/wiki/Siteswap).

- Async, sync, multiplex and passing patterns, with balls, rings and clubs
- Bounce juggling off any arrangement of flat surfaces
- Hand paths, for Mills Mess, factory, backcrosses and the like
- Club flourishes, such as chops and tomahawks, that turn the club while it's in the hand
- Siteswap search, a throw-by-throw builder, and random patterns to order (clubs only, bouncing, passing...)
- Endless routines, where tricks run together, balls take to the floor, and props and a partner come and go
- A throw diagram: drag one landing onto another and the siteswap rewrites itself
- Light painting, where props light up the juggler and a polished floor, and sound: every panel has its own note, and harder hits are louder. Try the songs, where one juggler plays the tune, and the other catches passes and plays chords, by timing single throws to land together
- Links that hold the whole pattern: `?siteswap=531&beat=0.24&props=club`

## Development

Needs Node 22 or later.

```sh
npm install
npm run dev      # develop at http://localhost:5173
npm test         # run the tests
npm run build    # type-check and build into dist/
```

Pushing to `master` tests, builds and deploys to [GitHub Pages](https://ydgunz.github.io/gunswap/), by way of the
`gh-pages` branch.

## How it fits together

```
src/core/     the juggling library: no rendering, no DOM, no dependencies
src/library/  example patterns, as plain data
src/render/   three.js scene, driven by a compiled Pattern
src/audio/    a synthesiser, driven by the same
src/ui/       React controls
```

`src/core` can be used on its own:

```ts
import { createPropPose, DEFAULT_SPEC, Pattern } from './core';

const pattern = new Pattern({ ...DEFAULT_SPEC, siteswap: '531', props: ['club'] });
const pose = createPropPose();
pattern.sampleProp(pose, 0, 1.5); // where the first club is after 1.5 seconds
```

A pattern goes through these steps, each in its own file:

| Step | File | Result |
| --- | --- | --- |
| Parse | `notation.ts`, `handPath.ts` | Throws and hand waypoints |
| Schedule | `schedule.ts` | Who throws what to whom, checked for collisions, as closed orbits of props |
| Fly | `flight.ts`, `bounce.ts` | A parabola, or a chain of them, for each throw |
| Carry | `handTrack.ts`, `props.ts` | A smooth path for each hand, and the spin of each prop |
| Compile | `pattern.ts` | A `Pattern` |

A `Pattern` is closed-form: nothing is simulated or baked into frames. Any prop or hand can be sampled at any
time without allocating, which is what makes slow motion, scrubbing and trails cheap and exact.

### Bounces

`bounce.ts` finds how to throw a ball so that it hits the chosen surfaces in order and arrives in the right hand
on the beat. The first version of Gunswap did this by evolving throws with a genetic algorithm. This one keeps the
idea of searching over the throw velocity, but traces each path exactly by solving for when a parabola meets a
plane, and refines it with Newton's method. It starts from throws aimed all over the first surface, collects the
distinct solutions it reaches (lift, force, hyperlift, hyperforce) and picks the gentlest that fits.

### Collisions

`collide.ts` finds when props touch, by their real shapes: clubs are tapered rods, and rings are flat and hollow, so
they can pass close side by side. It looks between frames as well as at them, so fast props can't slip through each
other. Random patterns are thrown away if anything touches. Routines are too long for that, so each trick is tried out as
it is added, and if anything touches it is entered another way, done with other hand paths, or swapped for another.

### Searching

`machine.ts` treats siteswaps as walks through a graph of states. Async, sync and passing patterns differ only in
their lanes (one, one per hand, one per juggler), so search, random patterns, the builder, and the ways in and out
of excited patterns all share it.

### Editing and routines

`timeline.ts` lists every throw at every moment, which drives the diagram. Swapping two landings is the operation
siteswaps are named after, and it always leaves a valid pattern with the same number of props.
`routine.ts` joins tricks by the shortest route between their states. The result, an act, is one long siteswap.
Props join with an `I` and leave with an `O`, and are recycled out of sight, so that they stay on closed orbits.
Every act begins with the same few seconds of cascade. During those one act can be exchanged for the next without
anything moving, which is how a routine never ends. `Framing` in `src/render` works out where the camera should be.

## Notation

The full list is in the app under **Help**. It follows the earlier versions, including `B{HL2}`,
`S{2,.1,.1,1}`, `D{.5}`, `C{C}`, `T{P}` and `<3P333|3P333>`.
