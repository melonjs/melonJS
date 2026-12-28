/**
 * @ignore
 * @internal
 */
function compileShader(gl, type, source, deferred) {
	const shader = gl.createShader(type);
	gl.shaderSource(shader, source);
	gl.compileShader(shader);

	// asking waits for the compiler; a failed compile also fails the link
	if (!deferred && !gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
		throw new Error(gl.getShaderInfoLog(shader));
	}

	return shader;
}

/**
 * Compile GLSL into a shader object
 * @param {boolean} [deferred=false] - leave the check and the binding of
 * the program to the caller
 * @ignore
 * @internal
 */
export function compileProgram(gl, vertex, fragment, attributes, deferred) {
	const vertShader = compileShader(gl, gl.VERTEX_SHADER, vertex, deferred);
	const fragShader = compileShader(gl, gl.FRAGMENT_SHADER, fragment, deferred);

	const program = gl.createProgram();

	gl.attachShader(program, vertShader);
	gl.attachShader(program, fragShader);

	// force vertex attributes to use location 0 as starting location to prevent
	// browser to do complicated emulation when running on desktop OpenGL (e.g. on macOS)
	for (const location in attributes) {
		gl.bindAttribLocation(program, attributes[location], location);
	}

	gl.linkProgram(program);

	if (deferred) {
		// flagged for deletion, and deleted with the program
		gl.deleteShader(vertShader);
		gl.deleteShader(fragShader);
		return program;
	}

	if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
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
	gl.deleteShader(vertShader);
	gl.deleteShader(fragShader);

	return program;
}
