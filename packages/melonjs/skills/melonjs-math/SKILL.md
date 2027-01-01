---
name: melonjs-math
description: "Use this skill for vector and matrix maths in melonJS — Vector2d, Vector3d, their observable variants, Matrix2d, Matrix3d, and the math utility functions. Covers which methods mutate and which allocate, the vector pool and when clone() is the wrong tool, interpolation with lerp, lerpAngle, slerp, damp and moveTowards, and the argument defaults that silently drop a component. Triggers on: Vector2d, Vector3d, ObservableVector2d, ObservableVector3d, Matrix2d, Matrix3d, Quaternion, vector, vector maths, dot, cross, normalize, length, distance, angle, lerp, lerpAngle, slerp, damp, moveTowards, project, clamp, wrap, degToRad, radToDeg, clone, vector pool, vector3dPool, setMuted, setCallback, my vector is wrong, z is zero, scale ignores z, moveTowards ignores z, setPosition, projectN, currentTransform, setTransform, matrix, transform matrix, column-major, val, Float32Array, orientation matrix, Curve2d, Curve3d, follow a path, Noise, getNoise1d, flicker, wobble, Color, toArray, color components."
license: MIT
---

# Vectors, matrices and maths

## The one rule that explains most surprises

**Methods mutate `this` and return it. They do not return a new vector.**

```js
const a = new Vector3d(1, 0, 0);
const b = new Vector3d(0, 1, 0);

a.cross(b);        // a IS NOW the cross product; the original a is gone
a.add(b).normalize().scale(3, 3, 3);   // chains, all in place
```

That is what makes the API allocation-free, and it is the opposite of what a
functional style expects. If you need to keep the original, copy into
something you own first:

```js
out.copy(a).cross(b);    // a untouched, nothing allocated
```

**The exceptions are named.** A handful of methods return a NEW vector, and
each has a `*Self` sibling that does not:

| allocates a new vector | mutates in place |
|---|---|
| `negate()` | `negateSelf()` |
| `floor()` | `floorSelf()` |
| `ceil()` | `ceilSelf()` |
| `clamp(low, high)` | `clampSelf(low, high)` |
| `clone()` | `copy(v)` |

So `v.negate()` in a per-frame loop allocates every frame and `v.negateSelf()`
does not. The names are the only clue; nothing in the call site shows it.

## `clone()` comes from a pool, and only pays off if you give it back

`clone()` is `vector3dPool.get(...)`. A pool is fast when instances come back:
`get()` takes a free one and resets it. Nothing comes back on its own, so a
clone that is simply dropped makes `get()` miss, construct, and mark the new
object as the pool's.

Measured, 3M operations:

| | |
|---|---|
| `out.copy(a).cross(b)` | 18ms |
| `new Vector3d(ax, ay, az).cross(b)` | 18ms |
| `a.clone()`, `cross(b)`, then `release()` | 187ms |
| `a.clone().cross(b)`, dropped | **379ms** |

So:

- **Transient value inside a function?** Use a module-level scratch vector, or
  `new Vector3d()`. Not `clone()`.
- **Keeping it, then done with it?** `clone()` and `vector3dPool.release(v)`
  when finished. Releasing is what makes the pool a pool.
- **Writing a helper that returns a vector?** Take an optional `out`:

```js
const cross = (a, b, out = new Vector3d()) => out.copy(a).cross(b);
```

That is the engine's own convention, and it lets a hot caller supply scratch
while a casual one ignores it.

**A returned value can never be shared scratch.** The next call overwrites
something the caller is still holding, and nothing fails loudly:

```js
const _t = new Vector3d();
const bad = (v) => _t.copy(v).normalize();   // WRONG: two calls alias
```

## Argument defaults that drop a component

Three signatures quietly discard what you did not pass. All three are
reachable by writing the obvious thing.

**`scale(x, y = x, z = 1)`** — `z` defaults to **1**, not to `x`. A uniform
scale has to say so three times:

```js
v.scale(2);          // (1,2,3) -> (2,4,3)   z UNTOUCHED
v.scale(2, 2, 2);    // (1,2,3) -> (2,4,6)   what you meant
```

**`set(x, y, z = 0)`** — setting two components **zeroes the third**:

```js
v.set(10, 20);       // z is now 0, whatever it was
```

To move a renderable, `setPosition(x, y)` (20.8) is the call that keeps its
depth: leave out `z` and it stays as it was, where `pos.set(x, y)` zeroes it.

**A renderable's `pos` is an `ObservableVector3d`**, and typed as one (20.25):
`pos.set(x, y, z)`, `.z`, `.setMuted` and `.setCallback` need no cast. A shape's
`pos` (`Rect`, `Polygon`, `Ellipse`) is a `Vector2d`. A 3D vector is accepted
wherever a 2D one is asked for, not the other way round.

## `cross` is two different functions

```js
v3.cross(other);   // Vector3d: MUTATES v3, returns this
v2.cross(other);   // Vector2d: returns a NUMBER, mutates nothing
```

The 2D one is the z component of the 3D cross, which is the useful scalar for
"which side is this on". Same name, different shape, different return. A
`Vector3d` held in a variable typed `Vector2d` is still a 3D vector: its `cross`
returns the vector, whatever TypeScript says there.

## Interpolation: four of them, and they are not interchangeable

```js
a.lerp(b, t);            // straight line, t in 0..1
a.slerp(b, t);           // along the ARC, constant angular rate
a.damp(b, lambda, dt);   // frame-rate independent ease toward b (dt in seconds)
a.moveTowards(b, step);  // fixed distance per call, never overshoots
```

**`moveTowards` is X/Y ONLY, on `Vector3d` as well as `Vector2d`.** It is the
one of the four that is not 3D: it measures the distance from `dx` and `dy`,
steps along `atan2(dy, dx)`, and leaves `z` exactly where it was. The source
says so in a comment and the JSDoc says "on the x and y axis", but the name
gives no hint, and in a list like the one above it reads as the sibling of the
other three. Anything moving in three dimensions wants `damp` or an explicit
step; reach for `moveTowards` only when the motion really is planar.

**`lerp` between two directions is uneven**: it slows at the ends, runs fast
through the middle, and shortens the vector as it passes halfway. Anything
whose direction matters more than its components wants `slerp` — a camera
swinging to look somewhere, a turret tracking, a body moving over a sphere.
`slerp` carries length linearly, so two unit vectors give a unit vector and
nothing needs normalising afterwards.

**`damp` is the one to use for "ease toward a target every frame"**, because
`lerp(current, target, 0.1)` per frame is frame-rate dependent: it converges
twice as fast at 120fps as at 60.

## `project` scales THIS, and `projectN` is the one without the divide

`a.project(b)` does not return the component of `a` along `b`. It scales **a**
by `a.b / |b|^2` and returns `a`, so the result points along `a`, not along
`b`. Worth knowing before you reach for it expecting the textbook projection.

`projectN(v)` is the same thing for a `v` that is already unit, so it skips
the `/ v.length2()`:

```js
a.project(b);   // a scaled by (a.b / |b|^2)
a.projectN(b);  // a scaled by (a.b)      -- only correct when |b| = 1
```

Handing `projectN` a target that is NOT unit does not normalise anything, it
just scales by the raw dot product. That is the price of it being cheaper, and
it is the caller's job to meet the contract.

Until 20.9 both 3D classes got this wrong: `Vector3d.projectN` and
`ObservableVector3d.projectN` were copies of `project`, division and all,
under `projectN`'s name and its "slightly more efficient" doc comment. Nothing
in the engine called either one and nothing tested them, which is how it
survived. Both are fixed and all four classes are now pinned by tests.

## `length()` is `sqrt(x*x + y*y + z*z)`

Fast and correct to 1 ULP for anything a game holds. It is NOT robust at
extremes: components above ~1e154 overflow to `Infinity` and below ~1e-162
underflow to `0`, because the squares are formed before the root. `Math.hypot`
avoids that and costs 35 to 65% more. The engine takes the speed, which is the
right trade for coordinates between 1e-3 and 1e6; nothing in a game is 148
orders of magnitude from unit scale.

`length2()` skips the square root. Use it for comparisons:

```js
if (a.distance(b) < r) { }            // a square root you did not need
if (a.sub(b).length2() < r * r) { }   // same answer, cheaper
```

## Observable vectors

`ObservableVector2d` / `ObservableVector3d` call a callback on every write,
which is how a renderable knows its bounds went stale.

```js
v.setCallback(() => { ... });
v.setMuted(x, y, z);  // write without firing it
v.setCallback(undefined); // stop observing
```

**`setMuted` is what you want when writing several components**, so a
half-updated vector does not fire a callback that reads the other half.
`set()` already does this internally: it disables the callback, writes all
three, fires once, and re-enables. Every mutating method (`add`, `scale`,
`negateSelf`, `floorSelf`, `clampSelf`, `normalize`, `lerp`, …) goes through
`set()`, so it fires once and returns the observable vector itself. Before
20.13 `negateSelf`, `floorSelf`, `ceilSelf` and `clampSelf` (and the 3D
`normalize` and `perp`) fired once per component and returned the wrapped
plain vector instead.

`clone()` takes from a pool, and gets the callback you pass it or none: before
20.13 a recycled clone kept the callback of the vector released before it.

Note the observable `set(x = 0, y = 0, z = 0)` defaults EVERY argument, so
`set(10, 20)` zeroes z exactly as the plain vector does.

## Matrices

`Matrix2d` is 3x3 for 2D affine transforms; `Matrix3d` is 4x4. Both mutate and
chain, same as vectors, and both come from pools.

```js
m.identity().translate(x, y).rotate(angle).scale(sx, sy);
```

`Matrix3d#determinant()` says how much a matrix scales a volume, and whether
it mirrors: negative for a transform that flips handedness (an odd number of
negative scales), `0` for one that cannot be inverted: `invert()` turns such a
matrix, 2D or 3D, into the identity.

**Order is the reverse of how it reads.** These post-multiply, so the call
made LAST reaches the vertex FIRST. To rotate a thing about its own centre,
translate to the centre last.

### Every renderable already HAS one

`Renderable.currentTransform` is a `Matrix3d`. If you are orienting something
on screen, the matrix exists: write into it rather than building a parallel
structure and copying.

```js
// the whole transform of a renderable, written in place
mesh.currentTransform.identity().translate(x, y, z).rotate(angle, axis);
```

### The sixteen numbers are `val`, column-major

Composing with `translate`/`rotate`/`scale` is one way to fill a matrix. The
other is to write the numbers, which is what you want when the orientation
comes from a basis you have already computed — three orthonormal vectors, a
surface frame, a camera basis.

`val` is a `Float32Array(16)` in **column-major** order, the OpenGL
convention: each basis vector occupies a stride-4 run, and the translation is
the last column.

| | X column | Y column | Z column | translation |
|---|---|---|---|---|
| indices | `0,1,2` | `4,5,6` | `8,9,10` | `12,13,14` |

```js
// an orientation from three axes, straight into the renderable's own matrix
const m = mesh.currentTransform.val;
m[0] = right.x;   m[1] = right.y;   m[2] = right.z;   m[3] = 0;
m[4] = up.x;      m[5] = up.y;      m[6] = up.z;      m[7] = 0;
m[8] = fwd.x;     m[9] = fwd.y;     m[10] = fwd.z;    m[11] = 0;
m[12] = 0;        m[13] = 0;        m[14] = 0;        m[15] = 1;
```

A helper that builds one should take the destination, the same way the engine
takes an `out`, so it writes once into the matrix that will be used:

```js
const orient = (frame, out) => { /* writes out.val */ return out; };
orient(frame, mesh.currentTransform);
```

### Getting numbers IN from somewhere else

`setTransform(...)` takes the sixteen as arguments, and `copy(m)` takes
another matrix:

```js
m.setTransform(a, b, c, d, e, f, g, h, i, j, k, l, p, q, r, s);
m.copy(other);                 // sixteen plain stores, nothing allocated
```

Both are fine occasionally. In a per-frame loop, prefer writing `val` or
`copy()` over spreading sixteen arguments, and note that **one matrix built
once and applied to many renderables** is a `copy()` per renderable, not a
rebuild per renderable.

**`val` is `Float32Array`, so it holds float32.** Numbers you put in are
rounded to single precision. That is where they were always heading, since
this is what reaches the GPU, but it means a value read back out is not
bit-identical to the double you wrote.

### Putting a vector through one: `apply`

`m.apply(v)` transforms `v` **in place** and returns it; `m.applyInverse(v)`
takes it back. Do not write the nine products out against `val`.

```js
mesh.currentTransform.apply(corner.set(10, 0, 0));   // a point: moved too
basis.apply(light.direction.set(sx, sy, sz));        // a direction: turned only
```

It treats `v` as a **point**: the matrix's translation is added, and the
result is divided by `w` under a projection. A direction (a light's, a
normal, an axis) must not be moved, so give it a matrix with no translation:
a rotation, or a basis written into `val` with `12, 13, 14` left at 0.

### Orientations: `Quaternion`

A `Quaternion` is an orientation in 3D: what a 3D physics adapter's
`getRotation` returns and `setRotation` takes. It turns without the gimbal
lock of three angles, and blends between two orientations along the shortest
arc with `slerp`.

It reads as a `Matrix3d` does: a new one is no turn, and the same calls build
the same turn, so code moves between the two unchanged.

```js
const q = new Quaternion().rotate(Math.PI / 2, new Vector3d(0, 1, 0));
const m = new Matrix3d().rotate(Math.PI / 2, new Vector3d(0, 1, 0)); // the same turn
q.rotate(0.3);                    // turned further, about Z by default, as m.rotate(0.3)
q.apply(v);                       // turns v IN PLACE (+X goes to -Z here)
q.applyInverse(v);                // and back
a.multiply(b);                    // a = a × b: b is applied first, then a
a.slerp(b, 0.25);                 // a quarter of the way from a to b, in place
q.setFromUnitVectors(from, to);   // the shortest turn taking direction `from` onto `to`
mesh.rotate(q);                   // a renderable, or a Matrix3d, turned by q
m.compose(position, q, scale);    // a whole matrix: scale, then turn, then move
```

Like the vectors, its methods mutate `this` and return it, so `clone()` first
to keep the original. The two that write somewhere else return what they
wrote, as their `Matrix3d` namesakes do: `apply(v)` returns `v`, and
`toMatrix3d(out)` returns the matrix. `length2()` is the squared length, as on
a vector.

`rotate(angle, axis)` **adds** to the turn, `this = this × R`, the new turn
applied first, exactly as `Matrix3d#rotate` does: to set a turn outright,
`identity()` first. `fromMat3d(m)` reads a turn back out of a matrix, as
`Matrix2d#fromMat3d` does, and takes a scale out on the way, so a
renderable's `currentTransform` can be read as it is; `toMatrix3d(out)` goes
the other way. An angle or an axis that is not finite, or an axis too short to
turn about (under `1e-6`, the same cut-off as `Matrix3d#rotate`), turns
nothing, on a quaternion and on a matrix alike; a zero quaternion normalized
gives the identity rather than `NaN`.

To point something modeled along an axis at a direction, use
`setFromUnitVectors(axis, direction)`, which needs neither the angle nor the
axis of the turn, and works for any two directions, opposite ones included
(a half turn). Neither has to be of unit length. To set a renderable's turn
outright rather than add to it, start from `currentTransform.identity()`:

```js
// a beam modeled along +X, laid from a to b
const along = b.clone().sub(a);
beam.currentTransform.identity();
beam.rotate(new Quaternion().setFromUnitVectors(new Vector3d(1, 0, 0), along));
beam.scale(along.length(), 1, 1);
```

End with the renderable's own `rotate()` or `scale()`, as here: they update its
bounds, which a change to `currentTransform` alone does not. The engine draws
what its bounds say is in view, so a picture stretched through the matrix alone
can vanish while it still covers the screen.

`Matrix3d#rotate(q)` and `Renderable#rotate(q)` normalize `q`, and a zero or
`NaN` one turns nothing. `Matrix3d#compose(t, q, s)` overwrites the whole
matrix; a missing `z` is 0 for the position and 1 for the scale.

## Utilities

```js
import { math } from "melonjs";

math.clamp(v, lo, hi);
math.wrap(v, lo, hi);            // goes round: hi is lo again, and below lo is its top (20.24)
math.lerp(a, b, t);              // scalars
math.lerpAngle(a, b, t);         // angles, the shorter way round (20.23)
math.angleDifference(a, b);      // how far to turn from a to b, -PI to PI: which way, and how much (20.24)
math.damp(a, b, lambda, dt);     // frame-rate independent
math.moveTowards(a, b, step);    // a fixed step closer, never past b: step = speed * dt / 1000 (20.24)
math.degToRad(deg);  math.radToDeg(rad);
math.random(lo, hi);             // integer, hi EXCLUDED: random(1, 6) never gives 6
math.randomFloat(lo, hi);
math.weightedRandom(lo, hi);     // integer, biased toward LO, hi excluded
utils.array.random(list);        // one of a list; `utils.array.shuffle(list)` puts it in a random order (20.27)
math.round(n, decimals);        // nearest; a tie goes up, as Math.round: -2.5 → -2
math.pow(n);                     // n squared
math.lerpArray([1, 0.5, 0], t);  // a value along evenly spaced samples, t in 0..1 (past 1 the last; below 0 extended)
math.isPowerOfTwo(n);  math.nextPowerOfTwo(n);  // next: the power of two at or above n, 1 for n <= 1
math.DEG_TO_RAD  math.RAD_TO_DEG  math.TAU  math.ETA  math.EPSILON
```

### A path: `Curve2d` and `Curve3d`

A race track's middle line, a patrol, the wave an enemy flies in (20.24): a
line through points, measured along its length. A place on it is an **offset**
in pixels from its start, so `offset += speed * dt / 1000` goes at that speed
however far apart the points are.

```js
import { Curve2d } from "melonjs";

// from plain points, a Path2D's, or a polyline drawn in Tiled
const road = new Curve2d(points, { closed: true, smooth: true });

const place = road.sample(offset);          // a Vector2d
const ahead = road.sampleDirection(offset); // which way it goes there, one unit long
const lap = road.getLength();               // the way back to the start included
const where = road.getClosestOffset(this.pos); // the offset nearest a point
const lane = road.sample(offset, 40);       // 40 px to its right; below 0, its left
const aside = road.getAside(this.pos);      // and how far to its right a point is
```

- **`closed`** goes round: an offset past the end, or below 0, is on the next
  lap or the one before. An open curve stops at its ends.
- **`smooth`** rounds the corners and still goes through every point. Without
  it the line is straight from one point to the next.
- **How far something has come**, laps included: give `getClosestOffset` where it
  was and how far it can get in a frame,
  `progress = road.getClosestOffset(pos, progress, reach)`. It counts on from
  lap to lap; the lap is `Math.floor(progress / road.getLength()) + 1`.
- **Where a path crosses itself**, or a bridge goes over it, the nearest place
  can be on the other stretch: that same `reach` keeps to this one. Pass the
  offset to `getAside(pos, progress)` too, for the same reason.
- **Right is as seen by who goes along it.** In a `Curve3d` it is level with the
  ground, and a point's height counts in what is nearest, not in how far aside
  it is. A 3D renderable's z is its `depth`: `{ x: pos.x, y: pos.y, z: depth }`.
- The points are read once. `sample()` makes a vector unless given one to fill:
  `road.sample(offset, 0, place)`, `road.sampleDirection(offset, ahead)`.

### Values that wobble over time

`Noise`, the generator behind `NoiseTexture2d`, also samples directly. For a
value that should drift without repeating (a torch's flicker, a sway, a camera
wander), sample it with time:

```js
import { Noise } from "melonjs";

const noise = new Noise({ seed: 7, frequency: 1.5, octaves: 3 });
// around 1; give each object its own offset so they do not move together
const flicker = 1 + 0.2 * noise.getNoise1d(seconds + offset);
```

`getNoise1d` returns `[-1, 1]` (with fractal octaves most values fall within
about ±0.6), `frequency` is in changes per unit of the input, and the same seed
gives the same field every run. Both ends of the range can come up, so to pick
from a list keep the index below its length:
`list[Math.min(list.length - 1, Math.floor(((n + 1) / 2) * list.length))]`.
Before 20.25.1 the `"perlin"` and `"valueCubic"` types also went past the range,
up to 1.44. A sum of sines repeats where people notice it,
and `Math.random()` every frame jitters instead of drifting.

## `Color#toArray()` is the colour itself

The same rule holds for colours: `color.toArray()` hands back the colour's own
`Float32Array` of normalized `[r, g, b, a]`, not a copy. Write into it and the
colour changes; keep it and it changes when the colour does. Copy what you
mean to keep or change:

```js
const rgb = color.toArray().slice(0, 3);   // three numbers in 0..1, yours
```

## Symptoms

| symptom | cause |
|---|---|
| z unchanged after scaling | `scale(s)` leaves z alone; pass `scale(s, s, s)` |
| z became 0 for no reason | `set(x, y)` defaults z to 0; move a renderable with `setPosition(x, y)` |
| the original vector changed | the method mutates; `copy()` into something first |
| a position callback fires twice and sees a half-updated vector, or `pos.floorSelf()` returns something that is not `pos` | before 20.13 the observable `negateSelf` / `floorSelf` / `ceilSelf` / `clampSelf` wrote component by component; upgrade |
| `math.round(-2.7)` is -2, or a large value comes back negative | before 20.13 `round` truncated toward zero through 32-bit integers; upgrade |
| `math.isPowerOfTwo(0)` is true, or a fraction passes | before 20.13 it accepted zero, negative and fractional values; upgrade |
| memory climbs in a loop | `clone()` or `negate()`/`floor()`/`ceil()` per frame |
| memory taken by dropped `clone()`s never comes back | before 20.9 the pool kept every instance it handed out; upgrade, and release what you clone |
| two helper results are the same object | a shared scratch vector was returned |
| a colour changes by itself, or values read from one change later | `Color#toArray()` is the colour's own array: `slice()` it before changing or keeping it |
| `.z` is a type error | the `pos` of a shape (`Rect`, `Polygon`, `Ellipse`) is a `Vector2d`; a renderable's has a `z` |
| `list[(i - 1) % list.length]` is `undefined`, or an index goes negative | `%` keeps the sign of a negative number: `math.wrap(i - 1, 0, list.length)` (20.24) |
| something moved from point to point speeds up and slows down | the points are not evenly spaced: move an offset along a `Curve2d` / `Curve3d` (20.24) |
| a lap counter or a place in a race jumps where the road crosses itself or doubles back | the nearest place is on the other stretch: `getClosestOffset(pos, progress, reach)` looks only around where it was (20.24) |
| something turns the long way round, now and then | its angle is eased with `lerp` or `damp`, which know nothing of whole turns: `math.lerpAngle(from, to, math.damp(0, 1, rate, dt / 1000))` |
| something shakes around the value it was going to | a fixed step added each frame goes past it: `math.moveTowards(value, target, step)` lands on it (20.24) |
| a turn between two angles is off by a whole one, or its sign flips at 180° | they were subtracted: `math.angleDifference(from, to)` (20.24) |
| rotation eases oddly between directions | `lerp` on directions; use `slerp` |
| an orientation came back applied in the wrong order | `a.multiply(b)` applies `b` first; `premultiply` for the other order |
| a quaternion built in a loop turns further every frame | `rotate` adds to the turn, as on a matrix: `q.identity().rotate(angle, axis)` to set it |
| you built your own 16-number array | `Renderable.currentTransform` is already a `Matrix3d`; write its `val` |
| a direction put through a matrix comes out too long, or pointing somewhere else | `apply` treats it as a point and adds the translation: use a matrix with none (a rotation, a basis) |
| a value read back from a matrix differs | `val` is `Float32Array`; it holds float32 |
| easing differs at 120fps | per-frame `lerp`; use `damp` |
| a flicker or sway looks mechanical, or visibly repeats | a sum of sines or a per-frame `Math.random()`: sample `Noise#getNoise1d(time)` |
| a mesh pointed along a direction flips, spins or goes NaN when the direction is opposite its axis | an angle from `acos` and an axis from a cross product, which is zero there: `Quaternion#setFromUnitVectors(axis, direction)` |
| a mesh turned by `rotate(q)` keeps turning further every frame | `rotate` adds to the turn: `currentTransform.identity()` first to set it outright |
| `lerpArray()` gives `NaN` for a position below 0, or a very large one | before 20.21 such a position read outside the array; upgrade |
| `math.random()` gives negative numbers for a range as wide as `random(0, 2 ** 32)` | before 20.21 it wrapped past 2^31; upgrade |
| `nextPowerOfTwo(4.5)` gives 4, or a value past 2^31 gives 0 | before 20.21 it worked on 32-bit integers; upgrade |
| a `Matrix2d` scaled to 0 is all `NaN` once inverted | before 20.21 it divided by its zero determinant; it now becomes the identity, as a `Matrix3d` does; upgrade |

## Related skills

- `melonjs-3d` — `Camera3d`, meshes, and where these vectors are used in 3D
- `melonjs-physics` — bodies, velocities and collision response
- `melonjs-performance` — pooling in general, and what release() is for
