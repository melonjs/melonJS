import {
	Color,
	event,
	input,
	Matrix3d,
	plugin,
	pool,
	timer,
	utils,
	Vector2d,
} from "melonjs";
import { homepage, name, peerDependencies, version } from "../package.json";
import Counters from "./counters.js";
import { drawFrameGraph, drawMemGraph } from "./graphs.js";
import { applyPatches } from "./patches.js";
import { GRAPH_HEIGHT, GRAPH_SAMPLES, registerStyles } from "./styles.js";

/**
 * The lowest melonJS version this plugin supports, derived from the package's
 * `peerDependencies` range so there is a single source of truth.
 *
 * Only the leading comparator is stripped (`>=19.8.0` / `^19.8.0` -> `19.8.0`),
 * which is all the ranges this package has ever declared; anything more exotic
 * falls back to the bare string and `checkVersion` treats a non-numeric part as
 * 0, i.e. it errs toward permitting rather than blocking a valid engine.
 * @ignore
 */
function minimumEngineVersion() {
	const range = peerDependencies?.melonjs ?? "";
	const match = range.match(/(\d+\.\d+\.\d+)/);
	return match ? match[1] : range;
}

/**
 * How many frames the displayed update/draw times are averaged over.
 *
 * `performance.now()` is deliberately coarse: browsers clamp it to 100µs in a
 * page that isn't cross-origin isolated (5µs when it is), as a side-channel
 * mitigation. A single frame's timing therefore quantizes to multiples of the
 * tick, so a sub-millisecond draw phase reads as an alternating `0.00` / `0.10`
 * rather than as its real value — and the two decimals this panel prints would
 * be claiming precision the clock never provided.
 *
 * Averaging over N frames pushes the effective resolution well under the tick
 * (the quantization error is what averages out) and steadies the digits. The
 * sparkline still plots the raw per-frame values, so spikes stay visible.
 * @ignore
 */
const TIME_SAMPLES = 30;

/**
 * The canvas's own projection, that the broadphase overlay draws with, and
 * the one it puts back once done.
 * @ignore
 */
const _screenProjection = new Matrix3d();
const _savedProjection = new Matrix3d();

/**
 * Two corners of a box, where the camera draws them.
 * @ignore
 */
const _min = new Vector2d();
const _max = new Vector2d();

/**
 * The overlay's colours, made once rather than parsed for every box: green
 * for a box that holds objects, yellow for one above it, and the quadtree's
 * green to red by how full a cell is.
 * @ignore
 */
const _leafColor = new Color(0, 128, 0);
const _nodeColor = new Color(255, 200, 0, 0.6);
const _densityColor = new Color();

/**
 * The tree's nodes still to draw, kept from one frame to the next.
 * @ignore
 */
const _stack = [];

/**
 * a simple debug panel plugin <br>
 * <img src="images/debugPanel.png"/> <br>
 * <b>usage : </b><br>
 * &bull; upon loading the debug panel, it will be automatically registered under me.plugins.debugPanel <br>
 * &bull; you can then press the default "s" key to show or hide the panel, or use me.plugins.debugPanel.show() and me.plugins.debugPanel.hide(), or add #debug as a parameter to your URL e.g. http://myURL/index.html#debug <br>
 * &bull; default key can be configured using the following parameters in the url : e.g. http://myURL/index.html#debugToggleKey=d <br>
 * <b>the debug panel provides the following information : </b><br>
 * &bull; amount of total objects currently active in the current stage <br>
 * &bull; amount of the world's direct children drawn this frame <br>
 * &bull; amount of body shape (for collision) <br>
 * &bull; amount of bounding box <br>
 * &bull; amount of sprites objects <br>
 * &bull; amount of objects currently inactive in the the object pool <br>
 * &bull; memory usage (Heap Memory information is only available under Chrome) <br>
 * &bull; frame update time (in ms, averaged over the last 30 frames) <br>
 * &bull; frame draw time (in ms, averaged over the last 30 frames) <br>
 * &bull; current fps rate vs target fps <br>
 * additionally, using the checkbox in the panel it is also possible to display : <br>
 * &bull; the hitbox or bounding box for all objects <br>
 * &bull; current velocity vector <br>
 * &bull; the boxes of the world's broadphase <br>
 * @augments plugin.BasePlugin
 * @category Plugins
 * @document ../README.md
 */
export class DebugPanelPlugin extends plugin.BasePlugin {
	/**
	 * @param {number} [debugToggle=input.KEY.S] - a default key to toggle the debug panel visibility state
	 * @see input.KEY for default key options
	 */
	constructor(debugToggle = input.KEY.S, app = undefined) {
		// Forward the owning application to BasePlugin, which stores it as
		// `this.app` (and falls back to the default instance when omitted).
		// Every reading below goes through it rather than the `game` singleton:
		// `game` is whichever Application was constructed last, while the frame
		// events are broadcast by all of them, so on a multi-application page a
		// panel bound to one app would report another's numbers.
		//
		// `plugin.register(cls, name, ...args)` forwards its extra arguments to
		// the constructor, so this is additive:
		//   plugin.register(DebugPanelPlugin, "debugPanel", input.KEY.S, myApp);
		super(app);

		// Minimum melonJS version, taken from the package's own peer range so
		// the two can't drift — they already had, the gate sitting at 19.5
		// while the peer range said 19.8, because raising one didn't raise the
		// other. This is the gate that actually enforces it: `plugin.register`
		// throws when the running engine is older, whereas the peer range only
		// warns at install time and not at all for CDN or pre-bundled use.
		this.version = minimumEngineVersion();

		console.log(`${name} ${version} | ${homepage}`);

		this.debugToggle = debugToggle;

		this.counters = new Counters([
			"shapes",
			"sprites",
			"velocity",
			"bounds",
			"children",
			"draws",
		]);

		this.visible = false;

		// checkbox state
		const hash = utils.getUriFragment();
		this.options = {
			hitbox: hash.hitbox || false,
			velocity: hash.velocity || false,
			quadtree: hash.quadtree || false,
		};

		// frame time history for the sparkline graphs
		this.updateHistory = new Float32Array(GRAPH_SAMPLES);
		this.drawHistory = new Float32Array(GRAPH_SAMPLES);
		this.memHistory = new Float32Array(GRAPH_SAMPLES);
		this.historyIndex = 0;

		// register the web font / CSS and build the HTML overlay
		registerStyles();
		this.panel = null;
		this.panelWrap = null;
		this.stats = {};
		this._buildPanel();

		// frame timing
		this.frameDrawStartTime = 0;
		this.frameUpdateTime = 0;
		this.frameDrawTime = 0;
		// rolling per-frame samples behind the averaged readouts
		this._updateSamples = new Float32Array(TIME_SAMPLES);
		this._drawSamples = new Float32Array(TIME_SAMPLES);
		this._timeSampleIndex = 0;
		this._timeSampleCount = 0;

		// event listener references for cleanup
		this._onResize = () => {
			this._syncPosition();
		};
		this._onAfterUpdate = () => {
			// Read the engine's own measurement rather than timing this ourselves.
			// `GAME_BEFORE_UPDATE` carries the frame timestamp but
			// `GAME_AFTER_UPDATE` carries `lastUpdate`, which is only assigned
			// inside the fixed-step loop — on a frame that runs no update step it
			// still holds a value from an earlier frame, so differencing the two
			// yields a negative or otherwise meaningless duration. The engine
			// already computes the real elapsed time of a logic step (it needs it
			// to smooth its own timestep) and exposes it here.
			// `lastUpdateDelta` is the 20.0.0 name; melonJS 19.x (which this
			// plugin still supports) only has `updateAverageDelta`, so prefer the
			// new one and fall back
			// `??` rather than a `typeof` check so a null/undefined from either
			// name degrades to 0 instead of poisoning the sample ring: a single
			// undefined written into a Float32Array is NaN, and the mean then
			// reads "NaNms" for the next 30 frames
			this.frameUpdateTime =
				this.app.lastUpdateDelta ?? this.app.updateAverageDelta ?? 0;
		};
		this._onBeforeDraw = (time) => {
			this.frameDrawStartTime = time;
			this.counters.reset();
		};
		this._onAfterDraw = (time) => {
			this.frameDrawTime = time - this.frameDrawStartTime;
			// collected here rather than in `_updatePanel` so the average is
			// already warm when the panel is first opened
			this._updateSamples[this._timeSampleIndex] = this.frameUpdateTime;
			this._drawSamples[this._timeSampleIndex] = this.frameDrawTime;
			this._timeSampleIndex = (this._timeSampleIndex + 1) % TIME_SAMPLES;
			if (this._timeSampleCount < TIME_SAMPLES) {
				this._timeSampleCount++;
			}
			// `_updatePanel()` writes into the HTML overlay — only useful
			// while the panel is open. `_drawBroadphase()` is a world-space
			// debug overlay and gates itself on `options.quadtree`, so it
			// keeps rendering even when the panel itself is hidden. Same
			// behavior the in-world patches (hitbox / velocity) now use.
			if (this.visible) {
				this._updatePanel();
			}
			this._drawBroadphase();
		};
		this._onKeyDown = (_action, keyCode) => {
			if (keyCode === this.debugToggle) {
				this.toggle();
			}
		};

		event.on(event.CANVAS_ONRESIZE, this._onResize);
		event.on(event.GAME_AFTER_UPDATE, this._onAfterUpdate);
		event.on(event.GAME_BEFORE_DRAW, this._onBeforeDraw);
		event.on(event.GAME_AFTER_DRAW, this._onAfterDraw);
		event.on(event.KEYDOWN, this._onKeyDown);

		applyPatches(this);

		// if "#debug" is present in the URL
		if (utils.getUriFragment().debug === true) {
			this.show();
		}
	}

	/** @private */
	_buildPanel() {
		this.panelWrap = document.createElement("div");
		this.panelWrap.className = "dbg-wrap";

		this.panel = document.createElement("div");
		this.panel.className = "dbg";
		this.panelWrap.appendChild(this.panel);
		this.panelWrap.style.display = "none";

		// helper to create a stat as two grid cells: label | value
		const stat = (id, label) => {
			const dimEl = document.createElement("span");
			dimEl.className = "dim";
			dimEl.textContent = label;
			const valEl = document.createElement("span");
			valEl.className = "val";
			valEl.textContent = "0";
			this.stats[id] = valEl;
			return [dimEl, valEl];
		};

		// helper to create a checkbox label
		const checkbox = (key, label) => {
			const el = document.createElement("label");
			const cb = document.createElement("input");
			cb.type = "checkbox";
			cb.checked = this.options[key];
			cb.addEventListener("change", () => {
				this.options[key] = cb.checked;
				this.app.repaint();
			});
			el.appendChild(cb);
			el.appendChild(document.createTextNode(label));
			return el;
		};

		const toggleKey =
			Object.keys(input.KEY).find((k) => {
				return input.KEY[k] === this.debugToggle;
			}) ?? "?";

		// helper to append a stat (two grid cells) or a single element spanning 2 columns
		const addStat = (id, label) => {
			const [dimEl, valEl] = stat(id, label);
			this.panel.appendChild(dimEl);
			this.panel.appendChild(valEl);
		};
		const addSpan2 = (el) => {
			el.style.gridColumn = "span 2";
			this.panel.appendChild(el);
		};

		// row 1
		addStat("objects", "#objects");
		addSpan2(checkbox("hitbox", "hitbox"));
		addSpan2(checkbox("quadtree", "broadphase"));
		addStat("update", "Update");
		addStat("heap", "Heap");
		const fpsEl = document.createElement("span");
		fpsEl.className = "fps-val";
		this.stats.fps = fpsEl;
		addSpan2(fpsEl);

		// row 2
		addStat("draws", "#draws");
		addSpan2(checkbox("velocity", "velocity"));
		addSpan2(document.createElement("span"));
		addStat("draw", "Draw");
		addStat("pool", "Pool");
		addSpan2(document.createElement("span"));

		// row 3
		addStat("shapes", "Shapes");
		addStat("sprites", "Sprites");
		addStat("velocity_count", "Velocity");
		addStat("bounds", "Bounds");
		addStat("children", "Children");
		const helpEl = document.createElement("span");
		helpEl.className = "help";
		helpEl.textContent = `[${toggleKey}] show/hide`;
		addSpan2(helpEl);

		// row 4: frame time graph (full width)
		const frameRow = document.createElement("div");
		frameRow.className = "graph-row";

		this.graphCanvas = document.createElement("canvas");
		this.graphCanvas.height = GRAPH_HEIGHT;
		frameRow.appendChild(this.graphCanvas);

		const frameLegend = document.createElement("div");
		frameLegend.className = "graph-label";
		const peakEl = document.createElement("span");
		this.stats.peak = peakEl;
		frameLegend.innerHTML = `<span class="update-color">&#9644; update</span><span class="draw-color">&#9644; draw</span>`;
		frameLegend.appendChild(peakEl);
		frameRow.appendChild(frameLegend);
		this.panel.appendChild(frameRow);

		// row 5: memory graph (full width, Chrome only)
		if (window.performance?.memory) {
			const memRow = document.createElement("div");
			memRow.className = "graph-row";

			this.memCanvas = document.createElement("canvas");
			this.memCanvas.height = GRAPH_HEIGHT;
			memRow.appendChild(this.memCanvas);

			const memLegend = document.createElement("div");
			memLegend.className = "graph-label";
			const memPeakEl = document.createElement("span");
			this.stats.memPeak = memPeakEl;
			memLegend.innerHTML = `<span class="mem-color">&#9644; heap</span>`;
			memLegend.appendChild(memPeakEl);
			memRow.appendChild(memLegend);
			this.panel.appendChild(memRow);
		}

		// append to <html> element to avoid triggering melonJS's MutationObserver
		// (which watches document.body / canvas parent for DOM changes and triggers resize)
		document.documentElement.appendChild(this.panelWrap);
		this._syncPosition();
	}

	/** @private */
	_syncPosition() {
		const rect = this.app.renderer.getCanvas().getBoundingClientRect();
		const s = this.panelWrap.style;
		s.top = `${rect.top}px`;
		s.left = `${rect.left}px`;
		s.width = `${rect.width}px`;
	}

	/**
	 * Mean of the collected per-frame samples, which is what the panel shows
	 * instead of the latest frame — see {@link TIME_SAMPLES} for why a single
	 * frame's reading can't be trusted at this magnitude. Summed fresh each
	 * call (30 additions) rather than kept as a running total, so no floating
	 * point drift accumulates over a long session.
	 * @param {Float32Array} samples - `_updateSamples` or `_drawSamples`
	 * @returns {number} mean frame time in milliseconds
	 * @private
	 */
	_meanTime(samples) {
		const count = this._timeSampleCount;
		if (count === 0) {
			return 0;
		}
		let sum = 0;
		for (let i = 0; i < count; i++) {
			sum += samples[i];
		}
		return sum / count;
	}

	/** @private */
	_updatePanel() {
		this.stats.objects.textContent = this.app.world.children.length;
		this.stats.draws.textContent = this.counters.get("draws");
		this.stats.update.textContent = `${this._meanTime(this._updateSamples).toFixed(2)}ms`;
		this.stats.draw.textContent = `${this._meanTime(this._drawSamples).toFixed(2)}ms`;
		this.stats.fps.textContent = `${timer.fps}/${timer.maxfps} fps`;
		this.stats.shapes.textContent = this.counters.get("shapes");
		this.stats.sprites.textContent = this.counters.get("sprites");
		this.stats.velocity_count.textContent = this.counters.get("velocity");
		this.stats.bounds.textContent = this.counters.get("bounds");
		this.stats.children.textContent = this.counters.get("children");
		this.stats.pool.textContent = pool.getInstanceCount();

		if (window.performance?.memory) {
			// Keep the `.toFixed(1)` string as-is — wrapping in `Number(...)`
			// strips trailing zeros so 40.0 MB would render as "40/90.1MB"
			// while 39.7 MB rendered as "39.7/90.1MB", producing the
			// inconsistent decimal width that made the panel jitter.
			const used = (window.performance.memory.usedJSHeapSize / 1048576).toFixed(
				1,
			);
			const total = (
				window.performance.memory.totalJSHeapSize / 1048576
			).toFixed(1);
			this.stats.heap.textContent = `${used}/${total}MB`;
		} else {
			this.stats.heap.textContent = "n/a";
		}

		// record frame times and memory
		this.updateHistory[this.historyIndex] = this.frameUpdateTime;
		this.drawHistory[this.historyIndex] = this.frameDrawTime;
		if (window.performance?.memory) {
			this.memHistory[this.historyIndex] =
				window.performance.memory.usedJSHeapSize / 1048576;
		}
		this.historyIndex = (this.historyIndex + 1) % GRAPH_SAMPLES;

		drawFrameGraph(
			this.graphCanvas,
			this.updateHistory,
			this.drawHistory,
			this.historyIndex,
			this.stats.peak,
		);
		if (this.memCanvas) {
			drawMemGraph(
				this.memCanvas,
				this.memHistory,
				this.historyIndex,
				this.stats.memPeak,
			);
		}
	}

	/**
	 * show the debug panel
	 */
	show() {
		if (!this.visible) {
			this.panelWrap.style.display = "";
			this.visible = true;
			this._syncPosition();
			this.app.repaint();
		}
	}

	/**
	 * hide the debug panel
	 */
	hide() {
		if (this.visible) {
			this.panelWrap.style.display = "none";
			this.visible = false;
			this.app.repaint();
		}
	}

	/**
	 * toggle the debug panel visibility state
	 */
	toggle() {
		if (this.visible) {
			this.hide();
		} else {
			this.show();
		}
	}

	/** @private */
	_drawBroadphase() {
		if (!this.options.quadtree) {
			return;
		}
		const renderer = this.app.renderer;
		const camera = this.app.viewport;
		// Drawn after the frame, outside any camera, so nothing the frame left
		// can be relied on: once the canvas is resized, the projection an
		// effect chain puts back is the one of its old size, which stretched
		// the boxes. Drawn in the canvas's own pixels instead, each box where
		// the camera draws what it holds (its place, offset, zoom and spot on
		// the screen).
		_screenProjection.ortho(0, renderer.width, renderer.height, 0, -1, 1);
		_savedProjection.copy(renderer.projectionMatrix);
		renderer.save();
		renderer.setProjection(_screenProjection);
		renderer.resetTransform();
		const broadphase = this.app.world.broadphase;
		if (broadphase?.tree?.boxes) {
			// melonJS 20.21 and later: a tree of boxes
			this._drawBroadphaseTree(renderer, broadphase.tree, camera);
		} else if (broadphase?.nodes) {
			// before: a quadtree, or an octree under a Camera3d
			this._drawQuadTreeNode(renderer, broadphase, camera);
		}
		// (the projection first: the Canvas renderer sets its transform from
		// it, and `restore()` then puts the transform back)
		renderer.setProjection(_savedProjection);
		renderer.restore();
		// flush is needed because this runs after GAME_AFTER_DRAW,
		// which is emitted after the main renderer.flush()
		renderer.flush();
	}

	/**
	 * The boxes of the world's broadphase (melonJS 20.21 and later, a
	 * bounding volume hierarchy): in green, the box each object is filed
	 * with, a little larger than it; in yellow, those above, each around the
	 * two below it.
	 * @param {object} renderer - the renderer
	 * @param {object} tree - the broadphase's tree
	 * @param {object} camera - the camera the boxes are drawn as seen by
	 * @private
	 */
	_drawBroadphaseTree(renderer, tree, camera) {
		if (tree.root === -1) {
			return;
		}
		const boxes = tree.boxes;
		const child1 = tree.child1;
		const child2 = tree.child2;
		const stack = _stack;
		stack.length = 0;
		stack.push(tree.root);
		while (stack.length > 0) {
			const node = stack.pop();
			const o = node * 6;
			const leaf = child1[node] === -1;
			renderer.setColor(leaf ? _leafColor : _nodeColor);
			this._strokeWorldBox(
				renderer,
				camera,
				boxes[o],
				boxes[o + 1],
				boxes[o + 3],
				boxes[o + 4],
			);
			if (!leaf) {
				stack.push(child1[node], child2[node]);
			}
		}
	}

	/**
	 * Outline a box of the world where the camera draws it.
	 * @param {object} renderer - the renderer, in the canvas's pixels
	 * @param {object} camera - the camera
	 * @param {number} left - the box's least x, in the world
	 * @param {number} top - its least y
	 * @param {number} right - its greatest x
	 * @param {number} bottom - its greatest y
	 * @private
	 */
	_strokeWorldBox(renderer, camera, left, top, right, bottom) {
		camera.worldToLocal(left, top, _min);
		camera.worldToLocal(right, bottom, _max);
		renderer.strokeRect(_min.x, _min.y, _max.x - _min.x, _max.y - _min.y);
	}

	/**
	 * @param {object} renderer - the renderer, in the canvas's pixels
	 * @param {object} node - a node of the quadtree
	 * @param {object} camera - the camera the cells are drawn as seen by
	 * @private
	 */
	_drawQuadTreeNode(renderer, node, camera) {
		const bounds = node.bounds;

		// wireframe outline — color based on density
		if (node.objects.length > 0) {
			const ratio = Math.min(node.objects.length / node.max_objects, 1);
			// green (few) → yellow → red (full)
			const r = Math.round(ratio < 0.5 ? ratio * 2 * 255 : 255);
			const g = Math.round(ratio < 0.5 ? 255 : 255 * (1 - (ratio - 0.5) * 2));
			renderer.setColor(_densityColor.setColor(r, g, 0));
		} else {
			renderer.setColor(_leafColor);
		}
		this._strokeWorldBox(
			renderer,
			camera,
			bounds.left,
			bounds.top,
			bounds.left + bounds.width,
			bounds.top + bounds.height,
		);

		// recurse into subnodes
		for (let i = 0; i < node.nodes.length; i++) {
			this._drawQuadTreeNode(renderer, node.nodes[i], camera);
		}
	}

	/**
	 * destroy the debug plugin
	 */
	destroy() {
		this.hide();
		// remove the HTML overlay
		if (this.panelWrap?.parentElement) {
			this.panelWrap.parentElement.removeChild(this.panelWrap);
		}
		event.off(event.CANVAS_ONRESIZE, this._onResize);
		event.off(event.GAME_AFTER_UPDATE, this._onAfterUpdate);
		event.off(event.GAME_BEFORE_DRAW, this._onBeforeDraw);
		event.off(event.GAME_AFTER_DRAW, this._onAfterDraw);
		event.off(event.KEYDOWN, this._onKeyDown);
	}
}
