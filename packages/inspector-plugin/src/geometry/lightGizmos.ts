import {
	type Camera2d,
	Camera3d,
	type Container,
	Light2d,
	Light3d,
	type Renderable,
} from "melonjs";
import { parentOf } from "../scene/nodeKind.ts";
import {
	leaves,
	type Projector,
	projector,
	type ScreenLine,
} from "./sceneOverlays.ts";
import type { ScreenPoint } from "./screenBounds.ts";

/**
 * The lights of a scene as a 3D editor shows them: an icon
 * where each light stands, in its colour, a spot's pointing where it
 * shines; for the selected one, how far it reaches (a sphere for a point
 * light, a cone for a spot, the radius of a 2D light). A directional light
 * stands nowhere: the orientation gizmo shows where it shines from.
 */

/** a light's icon on the screen */
export interface LightIcon {
	/** the light */
	light: Renderable;
	/** where it stands, in renderer pixels */
	at: ScreenPoint;
	/** its colour, as CSS */
	color: string;
	/** for a spot, the end of a short tick along where it shines */
	aim: ScreenPoint | null;
}

/** a directional light, as the orientation gizmo shows it */
export interface Sun {
	/** where its light travels, in the world (y down), of length 1 */
	x: number;
	y: number;
	z: number;
	/** its colour, as CSS */
	color: string;
	/** its name, or what it is */
	name: string;
	/** whether it is the selection */
	selected: boolean;
}

/** no more lights than this are drawn */
const MAX_LIGHTS = 256;
/** a spot's tick, in screen pixels */
const AIM = 22;
/** how near its icon a click selects a light, in screen pixels */
const ICON_HIT = 12;
/** how many sides a cone's end is drawn with */
const CONE_SEGMENTS = 28;

/**
 * Whether a renderable is a light the inspector draws a gizmo for.
 * @param target - the renderable
 * @returns true for a `Light3d` or a `Light2d`
 */
export function isLight(
	target: Renderable | null,
): target is Light2d | Light3d {
	return target instanceof Light3d || target instanceof Light2d;
}

// where a light stands in the world, or `null` for one that stands nowhere
// (a directional or an ambient light) or is not drawn by this camera (a 2D
// light under a 3D camera, a 3D one under a 2D camera)
function standing(
	light: Light2d | Light3d,
	camera: Camera2d,
): [number, number, number] | null {
	const in3d = camera instanceof Camera3d;
	if (light instanceof Light3d) {
		if (!in3d || (light.type !== "point" && light.type !== "spot")) {
			return null;
		}
		return [light.position.x, light.position.y, light.position.z];
	}
	if (in3d || light.isFloating) {
		return null;
	}
	// a 2D light is centred on its bounds
	const bounds = light.getBounds();
	return [bounds.centerX, bounds.centerY, 0];
}

/**
 * The icon of a light, where the camera shows it.
 * @param light - the light
 * @param camera - the camera it is seen through
 * @param world - the root container
 * @returns the icon, or `null` for a light that stands nowhere, or behind
 * the camera
 */
export function lightIcon(
	light: Light2d | Light3d,
	camera: Camera2d,
	world: Container,
): LightIcon | null {
	return iconOf(light, camera, projector(camera, world));
}

// a light's icon, through a projector made once for all of them
function iconOf(
	light: Light2d | Light3d,
	camera: Camera2d,
	project: Projector,
): LightIcon | null {
	const at = standing(light, camera);
	if (at === null) {
		return null;
	}
	const point = project(at[0], at[1], at[2]);
	if (point === null) {
		return null;
	}
	let aim: ScreenPoint | null = null;
	if (light instanceof Light3d && light.type === "spot") {
		const d = light.direction;
		const length = Math.hypot(d.x, d.y, d.z);
		if (length > 0) {
			// a step along the light, turned into a tick of a set length
			const step = Math.max(light.range, 1) * 0.05;
			const ahead = project(
				at[0] + (d.x / length) * step,
				at[1] + (d.y / length) * step,
				at[2] + (d.z / length) * step,
			);
			if (ahead !== null) {
				const dx = ahead.x - point.x;
				const dy = ahead.y - point.y;
				const across = Math.hypot(dx, dy);
				// pointing straight at or away from the viewer: no tick
				if (across > 0.01) {
					aim = {
						x: point.x + (dx / across) * AIM,
						y: point.y + (dy / across) * AIM,
					};
				}
			}
		}
	}
	return { light, at: point, color: light.color.toHex(), aim };
}

/**
 * The lights of a scene. Finding them goes through all of it: what draws
 * their icons at each frame keeps them from one reading to the next.
 * @param world - the root container
 * @returns the lights
 */
export function findLights(world: Container): (Light2d | Light3d)[] {
	const lights: (Light2d | Light3d)[] = [];
	leaves(
		world,
		(light) => {
			lights.push(light);
		},
		isLight,
		MAX_LIGHTS,
	);
	return lights;
}

/**
 * The icons of the lights a camera shows.
 * @param world - the root container
 * @param camera - the camera they are seen through
 * @param lights - the lights: those of the scene, unless they were found
 * before. One that left the scene since has no icon.
 * @returns the icons, in renderer pixels
 */
export function allLightIcons(
	world: Container,
	camera: Camera2d,
	lights = findLights(world),
): LightIcon[] {
	const icons: LightIcon[] = [];
	const project = projector(camera, world);
	for (const light of lights) {
		const icon =
			parentOf(light) === undefined ? null : iconOf(light, camera, project);
		if (icon !== null) {
			icons.push(icon);
		}
	}
	return icons;
}

/**
 * The lights whose icon is under a point of the screen, the nearest icon
 * first.
 * @param world - the root container
 * @param camera - the camera they are seen through
 * @param screenX - x, in renderer pixels
 * @param screenY - y, in renderer pixels
 * @param scale - how many screen pixels a renderer pixel is drawn as, so an
 * icon is as easy to hit at any size of the canvas
 * @returns the lights
 */
export function lightsAt(
	world: Container,
	camera: Camera2d,
	screenX: number,
	screenY: number,
	scale = 1,
): Renderable[] {
	const reach = ICON_HIT / Math.max(scale, 0.01);
	return allLightIcons(world, camera)
		.map((icon) => ({
			light: icon.light,
			distance: Math.hypot(icon.at.x - screenX, icon.at.y - screenY),
		}))
		.filter((hit) => hit.distance <= reach)
		.sort((a, b) => a.distance - b.distance)
		.map((hit) => hit.light);
}

/**
 * A line through points of the world, as the runs of it in front of the
 * camera: the camera is often inside a light's reach, and a sphere or a
 * cone dropped whole for a point behind it would not show at all.
 * @param project - the camera's projector
 * @param points - the points
 * @param closed - whether it closes back on itself
 * @returns the runs of it the camera sees
 */
function visibleRuns(
	project: Projector,
	points: [number, number, number][],
	closed: boolean,
): ScreenLine[] {
	const projected = points.map(([x, y, z]) => project(x, y, z));
	if (projected.every((point) => point !== null)) {
		return [{ points: projected, closed }];
	}
	// start the walk just after a point behind, so a closed line's run
	// across its end is not cut in two
	const start = closed
		? projected.findIndex(
				(point, i) =>
					point !== null &&
					projected[(i + projected.length - 1) % projected.length] === null,
			)
		: 0;
	const lines: ScreenLine[] = [];
	let run: ScreenPoint[] = [];
	const count = projected.length;
	for (let k = 0; k < count; k++) {
		const point = projected[(Math.max(start, 0) + k) % count];
		if (point === null) {
			if (run.length > 1) {
				lines.push({ points: run, closed: false });
			}
			run = [];
		} else {
			run.push(point);
		}
	}
	if (run.length > 1) {
		lines.push({ points: run, closed: false });
	}
	return lines;
}

// a circle of the world about a centre, in the plane of two directions
function circle(
	project: Projector,
	centre: [number, number, number],
	a: [number, number, number],
	b: [number, number, number],
	radiusA: number,
	radiusB: number,
): ScreenLine[] {
	const points: [number, number, number][] = [];
	for (let i = 0; i < CONE_SEGMENTS; i++) {
		const angle = (i / CONE_SEGMENTS) * Math.PI * 2;
		const c = Math.cos(angle) * radiusA;
		const s = Math.sin(angle) * radiusB;
		points.push([
			centre[0] + a[0] * c + b[0] * s,
			centre[1] + a[1] * c + b[1] * s,
			centre[2] + a[2] * c + b[2] * s,
		]);
	}
	return visibleRuns(project, points, true);
}

// a spot's cone: its end, as far as it reaches, and four lines from the
// light to it; its inner cone too, where it is full strength
function cone(project: Projector, light: Light3d): ScreenLine[] {
	const p = light.position;
	const d = light.direction;
	const length = Math.hypot(d.x, d.y, d.z);
	if (length === 0 || light.range <= 0) {
		return [];
	}
	const dx = d.x / length;
	const dy = d.y / length;
	const dz = d.z / length;
	// two directions across the light: any vector not along it, crossed
	const [hx, hy, hz] = Math.abs(dy) < 0.9 ? [0, 1, 0] : [1, 0, 0];
	let ux = dy * hz - dz * hy;
	let uy = dz * hx - dx * hz;
	let uz = dx * hy - dy * hx;
	const ul = Math.hypot(ux, uy, uz);
	ux /= ul;
	uy /= ul;
	uz /= ul;
	const vx = dy * uz - dz * uy;
	const vy = dz * ux - dx * uz;
	const vz = dx * uy - dy * ux;
	const end: [number, number, number] = [
		p.x + dx * light.range,
		p.y + dy * light.range,
		p.z + dz * light.range,
	];
	const u: [number, number, number] = [ux, uy, uz];
	const v: [number, number, number] = [vx, vy, vz];
	// past a right angle there is no cone to draw an end for
	const radius = (angle: number): number =>
		light.range * Math.tan(Math.min(angle, 1.45));
	const outer = radius(light.outerConeAngle);
	const lines = circle(project, end, u, v, outer, outer);
	// four lines from the light to its end, each in a few steps, so the
	// part in front of the camera shows when the rest is behind it
	for (const [c, s] of [
		[1, 0],
		[0, 1],
		[-1, 0],
		[0, -1],
	]) {
		const points: [number, number, number][] = [];
		for (let i = 0; i <= 8; i++) {
			const t = i / 8;
			points.push([
				p.x + (end[0] - p.x + (ux * c + vx * s) * outer) * t,
				p.y + (end[1] - p.y + (uy * c + vy * s) * outer) * t,
				p.z + (end[2] - p.z + (uz * c + vz * s) * outer) * t,
			]);
		}
		lines.push(...visibleRuns(project, points, false));
	}
	if (light.innerConeAngle > 0 && light.innerConeAngle < light.outerConeAngle) {
		const inner = radius(light.innerConeAngle);
		lines.push(...circle(project, end, u, v, inner, inner));
	}
	return lines;
}

/**
 * How far a light reaches, as lines on the screen: a sphere of its range
 * for a point light, its cone for a spot, its radius for a 2D light, and
 * nothing for a light that stands nowhere.
 * @param light - the light
 * @param camera - the camera it is seen through
 * @param world - the root container
 * @returns the lines, in renderer pixels
 */
export function lightReach(
	light: Light2d | Light3d,
	camera: Camera2d,
	world: Container,
): ScreenLine[] {
	const at = standing(light, camera);
	if (at === null) {
		return [];
	}
	const project = projector(camera, world);
	if (light instanceof Light2d) {
		return circle(
			project,
			at,
			[1, 0, 0],
			[0, 1, 0],
			light.radiusX,
			light.radiusY,
		);
	}
	if (light.type === "spot") {
		return cone(project, light);
	}
	const r = light.range;
	return [
		...circle(project, at, [1, 0, 0], [0, 1, 0], r, r),
		...circle(project, at, [1, 0, 0], [0, 0, 1], r, r),
		...circle(project, at, [0, 1, 0], [0, 0, 1], r, r),
	];
}

/**
 * The directional lights of a scene, for the orientation gizmo.
 * @param world - the root container
 * @param selected - what is selected, which the gizmo marks
 * @returns the lights' directions and colours
 */
export function allSuns(world: Container, selected: Renderable | null): Sun[] {
	const suns: Sun[] = [];
	leaves(
		world,
		(light) => {
			if (!(light instanceof Light3d) || light.type !== "directional") {
				return;
			}
			const d = light.direction;
			const length = Math.hypot(d.x, d.y, d.z);
			if (length === 0) {
				return;
			}
			suns.push({
				x: d.x / length,
				y: d.y / length,
				z: d.z / length,
				color: light.color.toHex(),
				name: light.name || "Directional light",
				selected: light === selected,
			});
		},
		isLight,
		MAX_LIGHTS,
	);
	return suns;
}
