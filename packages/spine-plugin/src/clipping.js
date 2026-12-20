/******************************************************************************
 * Spine Runtimes License Agreement
 * Last updated April 5, 2025. Replaces all prior versions.
 *
 * Copyright (c) 2013-2025, Esoteric Software LLC
 *
 * Integration of the Spine Runtimes into software or otherwise creating
 * derivative works of the Spine Runtimes is permitted under the terms and
 * conditions of Section 2 of the Spine Editor License Agreement:
 * http://esotericsoftware.com/spine-editor-license
 *
 * Otherwise, it is permitted to integrate the Spine Runtimes into software
 * or otherwise create derivative works of the Spine Runtimes (collectively,
 * "Products"), provided that each user of the Products must obtain their own
 * Spine Editor license and redistribution of the Products in any form must
 * include this license and copyright notice.
 *
 * THE SPINE RUNTIMES ARE PROVIDED BY ESOTERIC SOFTWARE LLC "AS IS" AND ANY
 * EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
 * WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
 * DISCLAIMED. IN NO EVENT SHALL ESOTERIC SOFTWARE LLC BE LIABLE FOR ANY
 * DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
 * (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES,
 * BUSINESS INTERRUPTION, OR LOSS OF USE, DATA, OR PROFITS) HOWEVER CAUSED AND
 * ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
 * (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF
 * THE SPINE RUNTIMES, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 *****************************************************************************/

// The two functions below are `SkeletonClipping.makeClockwise()` and
// `SkeletonClipping.makeConvex()` of the Spine runtime (spine-ts, spine-core
// 4.3.14), which keeps them private, as plain functions: types removed, and
// the class's scratch array made the module's. They are under the license
// above, as the Spine runtimes this plugin bundles are. Keep them as the
// runtime has them: clippingPolygons() exists so that Canvas clips to the
// same polygons as the runtime does on WebGL and WebGPU.

import { Triangulator } from "@esotericsoftware/spine-core";

const scratch = [];
let triangulator = null;

/**
 * Turn a polygon clockwise, in place.
 * @param {number[]} polygon - x, y pairs
 * @returns {boolean} whether the polygon is convex
 * @ignore
 */
function makeClockwise(polygon) {
	const v = polygon;
	const n = polygon.length;
	let flips = 0,
		noCW = true,
		noCCW = true;
	let x = v[n - 2],
		y = v[n - 1],
		dx = x - v[n - 4],
		dy = y - v[n - 3],
		dir = dx !== 0 ? dx : dy,
		area = 0;
	for (let i = 0; i < n; i += 2) {
		const nx = v[i],
			ny = v[i + 1],
			ndx = nx - x,
			ndy = ny - y,
			ndir = ndx !== 0 ? ndx : ndy;
		area += x * ny - nx * y;
		const cross = dx * ndy - dy * ndx;
		noCCW = noCCW && cross <= 0;
		noCW = noCW && cross >= 0;
		if (dir * ndir <= 0) {
			flips++;
		}
		x = nx;
		y = ny;
		dx = ndx;
		dy = ndy;
		dir = ndir;
	}
	if (area >= 0) {
		for (let i = 0, lastX = n - 2, half = n >> 1; i < half; i += 2) {
			const tx = v[i],
				ty = v[i + 1];
			const other = lastX - i;
			v[i] = v[other];
			v[i + 1] = v[other + 1];
			v[other] = tx;
			v[other + 1] = ty;
		}
		return noCW && flips <= 2;
	}
	return noCCW && flips <= 2;
}

/**
 * Replace a polygon by its convex hull, in place.
 * @param {number[]} polygon - x, y pairs
 * @ignore
 */
function makeConvex(polygon) {
	const n = polygon.length;
	const v = polygon;
	scratch.length = n;
	const sorted = scratch;
	sorted[0] = v[0];
	sorted[1] = v[1];
	for (let i = 2; i < n; i += 2) {
		const x = v[i],
			y = v[i + 1];
		let p = i - 2;
		for (
			;
			p >= 0 && (sorted[p] > x || (sorted[p] === x && sorted[p + 1] > y));
			p -= 2
		) {
			sorted[p + 2] = sorted[p];
			sorted[p + 3] = sorted[p + 1];
		}
		sorted[p + 2] = x;
		sorted[p + 3] = y;
	}
	v[0] = sorted[0];
	v[1] = sorted[1];
	v[2] = sorted[2];
	v[3] = sorted[3];
	let s = 4;
	for (let i = 4; i < n; i += 2, s += 2) {
		const x = sorted[i],
			y = sorted[i + 1];
		while (
			(v[s - 2] - v[s - 4]) * (y - v[s - 3]) -
				(v[s - 1] - v[s - 3]) * (x - v[s - 4]) >=
			0
		) {
			s -= 2;
			if (s === 2) {
				break;
			}
		}
		v[s] = x;
		v[s + 1] = y;
	}
	v[s] = sorted[n - 4];
	v[s + 1] = sorted[n - 3];
	const t = s;
	s += 2;
	for (let i = n - 6; i >= 0; i -= 2, s += 2) {
		const x = sorted[i],
			y = sorted[i + 1];
		while (
			(v[s - 2] - v[s - 4]) * (y - v[s - 3]) -
				(v[s - 1] - v[s - 3]) * (x - v[s - 4]) >=
			0
		) {
			s -= 2;
			if (s === t) {
				break;
			}
		}
		v[s] = x;
		v[s + 1] = y;
	}
	polygon.length = s - 2;
}

/**
 * The polygons a clipping attachment clips to, as the Spine runtime's
 * `SkeletonClipping.clipStart()` makes them: the polygon itself when it is
 * convex, its convex hull when it is not but is marked convex or is inverse,
 * and otherwise the convex pieces the runtime's triangulator cuts it into.
 * @param {number[]} polygon - the attachment's world vertices, as x, y pairs; changed in place
 * @param {ClippingAttachment} attachment - the clipping attachment
 * @returns {number[][]} convex polygons, as x, y pairs, the first repeated at the end; good until the next call
 * @ignore
 */
export function clippingPolygons(polygon, attachment) {
	const convex = makeClockwise(polygon);
	if (convex || attachment.inverse || attachment.convex) {
		if (!convex) {
			makeConvex(polygon);
		}
		polygon.push(polygon[0], polygon[1]);
		return [polygon];
	}
	if (triangulator === null) {
		triangulator = new Triangulator();
	}
	return triangulator.decompose(polygon, triangulator.triangulate(polygon));
}
