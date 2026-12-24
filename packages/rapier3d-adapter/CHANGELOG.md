# Changelog

## 1.2.0 - _2026-12-24_

### Added
- `addVehicle(renderable, { wheels })` puts a body on wheels: suspension, `engineForce`, `brake` and `steering` in the adapter's units, a `centerOfMass`, and tyre grip per wheel. A wheel names the `node` it is in the car's own `GLTFModel` (melonJS 20.24), which gives its place and size, or has a `renderable` of its own; either way it is placed, steered and rolled each frame
- `getVehicle(renderable)` gives the vehicle a body carries, such as the car just hit
- `response.impulse` in `onCollisionStart`: how hard the hit was, in the unit of `applyImpulse`, for a louder crash or more damage (the type needs melonJS 20.24)
- `wheel.skidInfo` tells how well a tyre holds, from 1 down to 0 when it skids: when to show smoke and play a squeal

### Fixed
- `TriangleMesh3d`: a body sliding or rolling over it no longer catches on the edges between its triangles, which stopped a box on a flat floor

## 1.1.0 - _2026-12-07_

### Added
- `raycast3d(from, to, options)` takes what the ray may meet, as on the built-in physics from melonJS 20.19: `collisionMask` for the collision types, `exclude` for renderables to leave out

### Changed
- `isGrounded()` counts a slope as ground up to 45°, down from about 84°, as the built-in physics does from melonJS 20.19. For steeper ground, check the contact's normal in a collision handler

## 1.0.1 - _2026-11-17_

### Fixed
- `setPosition()` with a coordinate that is not a finite number (`NaN`, `Infinity`) leaves the body and its renderable where they are, as `setAngle()` and the velocity, force and turn setters already do. The body and its renderable, `depth` included, were put at `NaN` and stayed there until the next valid position

## 1.0.0 - _2026-11-17_

### Added
- A melonJS physics adapter for Rapier 3D, compiled to WebAssembly: bodies that move and turn in three dimensions, written back onto a `Mesh`, `Sprite3d` or `GLTFModel` ([#1846](https://github.com/melonjs/melonJS/issues/1846))
- `Box3d`, `Sphere`, `Capsule3d`, `ConvexHull3d` and `TriangleMesh3d` colliders; a 2D shape is refused with the reason
- The 3D form of the adapter API: `Vector3d` velocities, forces, impulses and positions, `getRotation` / `setRotation`, `getVelocity3d`, `getAngularVelocity3d`, exact `raycast3d` and `querySphere`
- Joints through `world.addJoint()`, with 3D anchors and axes, joining the bodies as they stand however each is turned; Rapier's own features through `adapter.rapier` and `adapter.world`
- `isSleeping()`: whether Rapier has put a body to rest, to tell when a shot or a stack has settled
- `updateShape()` replaces a body's colliders and keeps the body: its pose, velocities, joints, what was set on it at run time and the handle on `renderable.body`
