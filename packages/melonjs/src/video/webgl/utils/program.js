/**
 * Start compiling and linking a program, without asking how it went: the
 * question is what waits for the compiler.
 * @ignore
 * @internal
 */
export function startProgram(gl, vertex, fragment, attributes) {
	const program = gl.createProgram();
	const shaders = [
		[gl.VERTEX_SHADER, vertex],
		[gl.FRAGMENT_SHADER, fragment],
	].map(([type, source]) => {
		const shader = gl.createShader(type);
		gl.shaderSource(shader, source);
		gl.compileShader(shader);
		gl.attachShader(program, shader);
		return shader;
	});

	// force vertex attributes to use location 0 as starting location to prevent
	// browser to do complicated emulation when running on desktop OpenGL (e.g. on macOS)
	for (const location in attributes) {
		gl.bindAttribLocation(program, attributes[location], location);
	}

	gl.linkProgram(program);

	return { program, shaders };
}

/**
 * Check what {@link startProgram} started, waiting for the compiler if it has
 * not finished, and leave the program bound.
 * @ignore
 * @internal
 */
export function finishProgram(gl, { program, shaders }) {
	if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
		// a shader that did not compile says more than the link does
		for (const shader of shaders) {
			if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
				const log = gl.getShaderInfoLog(shader);
				gl.deleteProgram(program);
				throw new Error(log);
			}
		}
		const error_msg =
			"Error initializing Shader " +
			this +
			"\n" +
			"gl.VALIDATE_STATUS: " +
			gl.getProgramParameter(program, gl.VALIDATE_STATUS) +
			"\n" +
			"gl.getError()" +
			gl.getError() +
			"\n" +
			"gl.getProgramInfoLog()" +
			gl.getProgramInfoLog(program);
		// house cleaning
		gl.deleteProgram(program);
		// throw the exception
		throw new Error(error_msg);
	}

	gl.useProgram(program);
	// linking leaves the new program bound — keep the shared record honest
	// (see GLShader#bind)
	gl.__meCurrentProgram = program;

	// clean-up
	for (const shader of shaders) {
		gl.deleteShader(shader);
	}

	return program;
}

/**
 * Compile GLSL into a shader object
 * @ignore
 * @internal
 */
export function compileProgram(gl, vertex, fragment, attributes) {
	return finishProgram(gl, startProgram(gl, vertex, fragment, attributes));
}
