import { emit, GPU_TEXTURE_CACHE_RESET } from "../../system/event.ts";
import { ArrayMultimap } from "../../utils/array-multimap.js";
import { getBasename } from "../../utils/file.ts";
import { TextureSlotTable } from "../gpu/textureslots.js";
import { createAtlas, TextureAtlas } from "./atlas.js";

// Canonical repeat values accepted by `CanvasRenderingContext2D.createPattern`
// (per WHATWG Canvas2D spec). Anything outside this set is silently clamped
// to `"no-repeat"` at the GL wrap-mode mapping; the cache normalizes here so
// a typo'd repeat string (e.g. `"repat-x"`) doesn't allocate its own unit
// indefinitely and leak texture-unit slots.
const VALID_REPEATS = new Set(["repeat", "repeat-x", "repeat-y", "no-repeat"]);
function normalizeRepeat(repeat) {
	return VALID_REPEATS.has(repeat) ? repeat : "no-repeat";
}

/**
 * a basic texture cache object
 * @ignore
 * @internal
 */
class TextureCache {
	/**
	 * @ignore
	 * @internal
	 */
	constructor(renderer, max_size = Infinity) {
		// reference to the renderer that owns this cache
		this.renderer = renderer;
		// cache uses an array to allow for duplicated key
		this.cache = new ArrayMultimap();
		this.tinted = new Map();
		// the content revision each source's tinted copies were made from
		this.tintedVersions = new WeakMap();
		// `units` keys each (source, repeat-mode) pair to a distinct GL
		// texture unit. Keying by source alone (pre-19.7.0) collided
		// when the same image was used as both a sprite/atlas AND a
		// pattern, or as multiple patterns with different repeat modes —
		// see https://github.com/melonjs/melonJS/issues/1448. The nested
		// `Map<source, Map<repeat, unit>>` discriminates by wrap mode
		// while keeping the outer key the source object so it lines up
		// with the rest of the cache's source-keyed API (`set` / `has` /
		// `get` / `delete` all take an image). Explicit eviction happens
		// via `delete(image)` (free all repeats) and `clear()` (wipe the
		// whole map); `Map` keys are strong references, so the entries
		// don't drop when the source goes out of scope user-side.
		this.units = new Map();
		// Slot assignment is the shared, backend-neutral policy (#1585): which
		// slot is free, what reservations are skipped, and what happens on
		// exhaustion. The WebGPU quad batcher runs the same table, so the two
		// backends cannot drift on when a texture set overflows. What stays
		// here is residency — the source-keyed index above, tinted variants,
		// the atlas cache — and the reservations below.
		this.slotTable = new TextureSlotTable({
			capacity: max_size,
			isReserved: (unit) => {
				return this.reservedUnits.has(unit);
			},
			onOverflow: () => {
				// draw what is pending with THEIR units before any reassignment
				// see https://github.com/melonjs/melonJS/issues/1280
				if (this.renderer.currentBatcher) {
					this.renderer.currentBatcher.flush();
				}
				// the source-keyed index is about to be invalidated wholesale
				this.units.clear();
				emit(GPU_TEXTURE_CACHE_RESET);
			},
		});
		// units held out of `allocateTextureUnit` for shader extra-samplers
		// (`ShaderEffect.setTexture`). Reference-counted (unit → count) so a
		// unit shared by several effects stays reserved until the last one
		// releases it. Not touched by `clear()` — reservations are owned by the
		// effects, and released on their destroy / context-loss.
		this.reservedUnits = new Map();
		this.clear();
	}

	/**
	 * Which texture units are currently taken. This is the slot table's own
	 * occupancy set, exposed under the name it has always had — seeding or
	 * clearing it drives the allocator directly.
	 * @returns {Set<number>} the occupied units
	 * @ignore
	 * @internal
	 */
	get usedUnits() {
		return this.slotTable.used;
	}

	/**
	 * How many texture units this cache may hand out. Backed by the slot
	 * table's capacity, so assigning it (tests narrow it to force exhaustion,
	 * and a context restore can resolve a different device limit) re-sizes the
	 * allocator rather than leaving the two disagreeing.
	 * @returns {number} the unit count
	 * @ignore
	 * @internal
	 */
	get max_size() {
		return this.slotTable.capacity;
	}

	set max_size(size) {
		this.slotTable.setCapacity(size);
	}

	/**
	 * @ignore
	 * @internal
	 */
	clear() {
		this.cache.clear();
		this.tinted.clear();
		this.units.clear();
		this.slotTable.reset();
	}

	/**
	 * @ignore
	 * @internal
	 */
	allocateTextureUnit() {
		// the policy — free-slot search skipping reservations, and flush +
		// evict-everything on exhaustion — lives in the shared table
		return this.slotTable.claim();
	}

	/**
	 * Reserve a texture unit so {@link allocateTextureUnit} never hands it to a
	 * color texture — used by `ShaderEffect.setTexture` to hold high units for
	 * its extra samplers. Reference-counted, so a unit shared by several effects
	 * stays reserved until the last one releases it.
	 * @param {number} unit - the texture unit to reserve
	 * @ignore
	 * @internal
	 */
	reserveUnit(unit) {
		this.reservedUnits.set(unit, (this.reservedUnits.get(unit) || 0) + 1);
	}

	/**
	 * Release a unit previously held by {@link reserveUnit}. The unit becomes
	 * allocatable again once its last holder releases it.
	 * @param {number} unit - the texture unit to release
	 * @ignore
	 * @internal
	 */
	releaseUnit(unit) {
		const count = this.reservedUnits.get(unit);
		if (count > 1) {
			this.reservedUnits.set(unit, count - 1);
		} else {
			this.reservedUnits.delete(unit);
		}
	}

	/**
	 * Reset all texture unit assignments without clearing the texture cache.
	 * Used by multi-texture batching when the shader's sampler range is exceeded.
	 * @ignore
	 * @internal
	 */
	resetUnitAssignments() {
		this.units.clear();
		this.slotTable.reset();
		emit(GPU_TEXTURE_CACHE_RESET);
	}

	/**
	 * @ignore
	 * @internal
	 *
	 * Frees the single `(source, repeat)` unit matching the texture's
	 * current `repeat` field — deliberately granular, so freeing one live
	 * consumer (e.g. one of two patterns with different repeats over the
	 * same image) never evicts the other's unit. When a SOURCE goes away
	 * entirely, use {@link freeAllUnits} instead — a source can hold units
	 * under several repeat modes (per-mesh `textureRepeat` overrides,
	 * #1503) that this granular free would leave pinned.
	 */
	freeTextureUnit(texture) {
		const source = texture.sources.get(texture.activeAtlas);
		const repeat = normalizeRepeat(texture.repeat);
		const perRepeat = this.units.get(source);
		const unit = perRepeat?.get(repeat);
		// was a texture unit allocated ?
		if (typeof unit !== "undefined") {
			this.usedUnits.delete(unit);
			perRepeat.delete(repeat);
			if (perRepeat.size === 0) {
				this.units.delete(source);
			}
		}
	}

	/**
	 * @ignore
	 * @internal
	 *
	 * Free every texture unit allocated for the texture's source, across
	 * ALL repeat modes. A single source can hold several `(source, repeat)`
	 * units — patterns with different repeats over one image, or meshes
	 * sampling one image with per-mesh `textureRepeat` overrides (#1503) —
	 * and the source going away invalidates all of them at once.
	 */
	freeAllUnits(texture) {
		const source = texture.sources.get(texture.activeAtlas);
		const perRepeat = this.units.get(source);
		if (typeof perRepeat !== "undefined") {
			for (const unit of perRepeat.values()) {
				this.usedUnits.delete(unit);
			}
			this.units.delete(source);
		}
	}

	/**
	 * @ignore
	 * @internal
	 * @param {string} [repeat] - overrides the texture's own `repeat` for the
	 * unit lookup — sampler state per use (a mesh's `textureRepeat`), so one
	 * source can be sampled with several wrap modes without mutating the
	 * shared atlas (#1503). Omit to use `texture.repeat`.
	 *
	 * Hot-path note: `getUnit` / `peekUnit` are called per-texture per-draw,
	 * so the `(source, repeat)` lookup is inlined here rather than going
	 * through a helper that allocates a `{source, repeat}` object per call.
	 */
	getUnit(texture, repeat) {
		const source = texture.sources.get(texture.activeAtlas);
		const wrap = normalizeRepeat(
			typeof repeat === "string" ? repeat : texture.repeat,
		);
		const unit = this.units.get(source)?.get(wrap);
		if (unit !== undefined) {
			return unit;
		}
		// Claim first, then file it: running out of units clears the whole
		// index, so an entry looked up before the claim could be dropped by
		// it, and the unit written to an entry no longer in the index.
		const claimed = this.allocateTextureUnit();
		let perRepeat = this.units.get(source);
		if (perRepeat === undefined) {
			perRepeat = new Map();
			this.units.set(source, perRepeat);
		}
		perRepeat.set(wrap, claimed);
		return claimed;
	}

	/**
	 * @ignore
	 * @internal
	 * return every texture unit allocated for the given texture's source,
	 * across ALL repeat modes — the unload-time counterpart of the per-use
	 * `getUnit(texture, repeat)` override (#1503): a single source can hold
	 * one unit per wrap mode it was sampled with, and per-repeat `peekUnit`
	 * lookups would only ever find the one matching the texture's current
	 * `repeat` field. Not a hot path (allocates the result array).
	 */
	peekAllUnits(texture) {
		const source = texture.sources.get(texture.activeAtlas);
		const perRepeat = this.units.get(source);
		return typeof perRepeat !== "undefined" ? [...perRepeat.values()] : [];
	}

	/**
	 * @ignore
	 * @internal
	 * return the texture unit for the given texture, or -1 if not allocated
	 * @param {string} [repeat] - same per-use wrap override as {@link getUnit}
	 */
	peekUnit(texture, repeat) {
		const source = texture.sources.get(texture.activeAtlas);
		const wrap = normalizeRepeat(
			typeof repeat === "string" ? repeat : texture.repeat,
		);
		const perRepeat = this.units.get(source);
		return perRepeat?.has(wrap) ? perRepeat.get(wrap) : -1;
	}

	/**
	 * @ignore
	 * @internal
	 * cache the textureAltas for the given image
	 */
	set(image, textureAtlas) {
		return this.cache.put(image, textureAtlas);
	}

	/**
	 * @ignore
	 * @internal
	 */
	has(image) {
		return this.cache.has(image);
	}

	/**
	 * @ignore
	 * @internal
	 * the image's pixels are being replaced, maybe at another size: every
	 * atlas drawn from it reads its size again on its next draw (see
	 * `TextureAtlas#_decideUVs`)
	 */
	sizeChanged(image) {
		for (const atlas of this.cache.get(image)) {
			atlas._sizeChanged?.();
		}
	}

	/**
	 * @ignore
	 * @internal
	 * return the textureAltas for the given image
	 */
	get(image, atlas) {
		// Always the FIRST atlas registered for this image. A framewidth/
		// frameheight-based refinement loop lived here for years but was
		// provably dead (#1489): it compared top-level `.width`/`.height`
		// on the parsed atlas dict — properties the parsers never set
		// (frames are keyed by name) — so it never selected anything else.
		// Whether multi-atlas selection should exist at all is a design
		// question deferred to the #1410 cache refactor; the single-result
		// contract is codified in texture.spec.js.
		let entry = this.cache.get(image)[0];

		if (typeof entry === "undefined") {
			if (!atlas) {
				atlas = createAtlas(
					image.width || image.videoWidth,
					image.height || image.videoHeight,
					image.src ? getBasename(image.src) : undefined,
				);
			}
			entry = new TextureAtlas(atlas, image, false);
			this.set(image, entry);
		}

		// "activate" the corresponding sources (in case of multi texture atlas)
		if (typeof entry.sources !== "undefined" && entry.sources.size > 1) {
			// manage cases where a specific atlas is specified
			for (const [key, value] of entry.sources.entries()) {
				// Check if the imageData matches the provided image
				if (value === image) {
					entry.activeAtlas = key;
				}
			}
		}

		return entry;
	}

	/**
	 * @ignore
	 * @internal
	 */
	delete(image) {
		if (this.cache.has(image)) {
			// Free every atlas registered under this image, not just the
			// first one. Post-#1448 (units keyed by (source, repeat))
			// multiple atlases can coexist for one image — freeing only
			// `cache.get(image)[0]` would leak the remaining repeats'
			// texture units after `this.cache.delete(image)` wipes the
			// entire multimap bucket. Deleting an image means the SOURCE
			// is going away, so sweep ALL repeat modes per atlas
			// (`freeAllUnits`) — one atlas can hold several per-repeat
			// units via per-mesh `textureRepeat` overrides (#1503), which
			// the granular `freeTextureUnit` (keyed on the atlas's current
			// `repeat` field) would leave pinned in `units`/`usedUnits`.
			for (const texture of this.cache.get(image)) {
				this.freeAllUnits(texture);
			}
			this.cache.delete(image);
		}
	}

	/**
	 * @ignore
	 * @internal
	 */
	tint(src, color) {
		let image_cache = this.tinted.get(src);

		// the copies of a source painted again since (its `version` moved) show
		// what it was
		const version = src.version ?? 0;
		if (image_cache === undefined || this.tintedVersions.get(src) !== version) {
			image_cache = new Map();
			this.tinted.set(src, image_cache);
			this.tintedVersions.set(src, version);
		}

		if (!image_cache.has(color)) {
			image_cache.set(color, this.renderer.tint(src, color, "multiply"));
		}

		return image_cache.get(color);
	}
}
export default TextureCache;
