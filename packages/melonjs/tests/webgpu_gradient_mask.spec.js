import "./helpers/webgpu-globals.js";
import { describe, expect, it } from "vitest";
import { WebGPURenderer } from "../src/index.js";
import WebGPUAdvancedBlend from "../src/video/webgpu/advancedblend.js";

/**
 * The gradientMask state machine, the same as with WebGL, exercised through the real prototype over a recording stub, so the
 * phase ordering (mark → test → unmark → restore), the stencil
 * references, and when each of the two is drawn are pinned without
 * a GPU device.
 */
function createStub({ maskLevel = 0 } = {}) {
	const log = [];
	const stub = {
		log,
		maskLevel,
		stencilMode: maskLevel > 0 ? "test" : "none",
		renderPass: maskLevel > 0 ? { end() {} } : null,
		currentBatcher: {
			flush() {
				log.push("flush");
			},
		},
		endPass: WebGPURenderer.prototype.endPass,
		drawPending: WebGPURenderer.prototype.drawPending,
		_clearStencil: WebGPURenderer.prototype._clearStencil,
		_writeStencil: WebGPURenderer.prototype._writeStencil,
		_testStencil: WebGPURenderer.prototype._testStencil,
		beginPass(options) {
			log.push(`beginPass:${options?.stencilLoadOp ?? "load"}`);
			this.renderPass = this.passObject;
		},
		passObject: {
			setStencilReference(ref) {
				log.push(`ref:${ref}`);
			},
		},
		ensurePass() {
			log.push(`mode:${this.stencilMode}`);
			return this.passObject;
		},
	};
	// the pass "end" used when breaking for the stencil clear
	if (stub.renderPass) {
		stub.renderPass = {
			...stub.passObject,
			end() {
				log.push("endPass");
			},
		};
	}
	stub._advancedBlend = new WebGPUAdvancedBlend(stub);
	return stub;
}

const gradientMask = WebGPURenderer.prototype.gradientMask;

/** draws what shows through the shape */
const inside = (stub) => {
	return () => {
		stub.log.push(`inside:${stub.stencilMode}`);
	};
};

describe("WebGPURenderer.gradientMask (state machine)", () => {
	it("outside a mask: clears the stencil, marks the shape, clips the gradient, restores none", () => {
		const stub = createStub();
		const shape = () => {
			stub.log.push(`shape:${stub.stencilMode}`);
		};

		gradientMask.call(stub, shape, inside(stub));

		expect(stub.log).toEqual([
			"flush",
			// stencil clear = pass break, which draws what waits itself
			"flush",
			"beginPass:clear",
			"mode:mark",
			"ref:128",
			"shape:mark",
			"flush",
			// gradient rect clipped to the marked pixels
			"ref:128",
			"inside:test",
			"flush",
			// restore: stencil ignored again, reference back to the mask's
			"ref:0",
		]);
		expect(stub.stencilMode).toBe("none");
	});

	it("inside a mask: marks visible pixels with the high bit, clips, strips the marker, re-installs the mask test", () => {
		const stub = createStub({ maskLevel: 2 });
		const shape = () => {
			stub.log.push(`shape:${stub.stencilMode}`);
		};

		gradientMask.call(stub, shape, inside(stub));

		const markRef = 0x80 | 2;
		expect(stub.log).toEqual([
			"flush",
			// tag only pixels visible under the active mask (no stencil
			// clear — the mask levels must survive)
			"mode:mark",
			`ref:${markRef}`,
			"shape:mark",
			"flush",
			// gradient clipped to the marker
			`ref:${markRef}`,
			"inside:test",
			"flush",
			// strip the marker back to the visible value
			"mode:mark",
			"ref:2",
			"shape:mark",
			"flush",
			// the exact render test setMask had established
			"ref:2",
		]);
		expect(stub.stencilMode).toBe("test");
		expect(stub.maskLevel).toBe(2);
	});

	it("never breaks the pass when a mask is active (mask levels live in the stencil)", () => {
		const stub = createStub({ maskLevel: 1 });
		gradientMask.call(stub, () => {}, inside(stub));
		expect(stub.log).not.toContain("beginPass:clear");
		expect(stub.log).not.toContain("endPass");
	});
});
