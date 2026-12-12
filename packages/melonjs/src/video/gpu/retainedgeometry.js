import { geometryKey, retainedScratch } from "./meshvertex.ts";

/**
 * The retained-geometry policy both mesh batchers follow: one GPU copy of a
 * mesh's model-space geometry, uploaded once and redrawn by every frame.
 *
 * A mesh whose geometry was never edited (`_geometryVersion` 0) shares its
 * copy with every other such mesh holding the same data: two hundred crates
 * of one model hold one vertex buffer and one index buffer between them,
 * where each held its own. The data is matched by content
 * ({@link geometryKey}), not by the arrays a mesh was built from, so nothing
 * about how a game builds its meshes changes what is shared, and every mesh
 * keeps its own CPU arrays: editing one never reaches another.
 *
 * A mesh whose geometry is edited (`needsUpdate`, `setVertexColor`, an
 * animated `Sprite3d` frame) leaves the shared copy for a copy of its own,
 * and keeps it, as every mesh did before: re-uploaded when its version moves
 * on, and never hashed.
 *
 * The batcher provides `retained` (mesh → geometry), `sharedGeometry`
 * (content key → geometry), `vertexSize`, `buildRetainedVertexData()` and
 * `createRetainedGeometry()`.
 * @param {object} batcher - the mesh batcher
 * @param {object} mesh - the mesh whose geometry is wanted
 * @returns {object} up-to-date geometry for the mesh
 * @ignore
 * @internal
 */
export function retainedGeometryFor(batcher, mesh) {
	const version = mesh._geometryVersion ?? 0;
	let geometry = batcher.retained.get(mesh);
	if (geometry !== undefined && geometry.uploadedVersion === version) {
		return geometry;
	}
	const indices = mesh._indicesOriginal;
	const scratch = retainedScratch(mesh.vertexCount * batcher.vertexSize);
	const floats = batcher.buildRetainedVertexData(mesh, scratch);

	if (version === 0 && geometry === undefined) {
		const key = geometryKey(scratch, floats, indices);
		geometry = batcher.sharedGeometry.get(key);
		if (geometry === undefined) {
			geometry = batcher.createRetainedGeometry();
			geometry.upload(scratch, floats, indices, version);
			geometry.shareKey = key;
			geometry.users = 0;
			batcher.sharedGeometry.set(key, geometry);
		}
		geometry.users++;
		batcher.retained.set(mesh, geometry);
		return geometry;
	}

	// edited: off the shared copy, onto one of its own
	if (geometry !== undefined && geometry.shareKey !== undefined) {
		if (geometry.users === 1) {
			// its only user takes the copy over instead of making another, so
			// an edit costs what it always did: re-uploaded in place across
			// frames, onto fresh buffers only within the frame that drew it
			batcher.sharedGeometry.delete(geometry.shareKey);
			geometry.shareKey = undefined;
			geometry.users = 0;
		} else {
			dropShared(batcher, geometry);
			geometry = undefined;
		}
	}
	if (geometry === undefined) {
		geometry = batcher.createRetainedGeometry();
		batcher.retained.set(mesh, geometry);
	}
	geometry.upload(scratch, floats, indices, version);
	return geometry;
}

/**
 * Release the geometry held for one mesh: its own copy is destroyed, a
 * shared one only once its last user has gone.
 * @param {object} batcher - the mesh batcher
 * @param {object} mesh - the mesh whose geometry should be freed
 * @ignore
 * @internal
 */
export function releaseRetainedGeometry(batcher, mesh) {
	const geometry = batcher.retained.get(mesh);
	if (geometry === undefined) {
		return;
	}
	batcher.retained.delete(mesh);
	if (geometry.shareKey !== undefined) {
		dropShared(batcher, geometry);
	} else {
		batcher.forgetGeometry?.(geometry);
		geometry.destroy();
	}
}

/**
 * Release every geometry the batcher holds, each once.
 * @param {object} batcher - the mesh batcher
 * @ignore
 * @internal
 */
export function releaseAllRetainedGeometry(batcher) {
	batcher.retained.forEach((geometry) => {
		if (geometry.shareKey === undefined) {
			geometry.destroy();
		}
	});
	batcher.retained.clear();
	batcher.sharedGeometry?.forEach((geometry) => {
		geometry.destroy();
	});
	batcher.sharedGeometry?.clear();
}

/**
 * one user fewer for a shared geometry, destroyed with its last
 * @param {object} batcher - the mesh batcher
 * @param {object} geometry - the shared geometry
 */
function dropShared(batcher, geometry) {
	geometry.users--;
	if (geometry.users <= 0) {
		batcher.forgetGeometry?.(geometry);
		geometry.destroy();
		batcher.sharedGeometry.delete(geometry.shareKey);
	}
}
