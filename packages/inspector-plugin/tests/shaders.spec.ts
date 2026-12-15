import {
	Application,
	Camera2d,
	Renderable,
	ShaderEffect,
	Stage,
	state,
	VignetteEffect,
	video,
} from "melonjs";
import {
	afterAll,
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
} from "vitest";
import { page } from "vitest/browser";
import { InspectorPlugin } from "../src/index.ts";

/**
 * The shader effects of a selection: which are on, what they were given, and
 * their source.
 */

// the value the Inspector dock shows beside a label
function shown(label: string): string | undefined {
	for (const row of document.querySelectorAll(".mji-prop")) {
		if (row.querySelector(".mji-prop-label")?.textContent === label) {
			return row.querySelector(".mji-prop-value")?.textContent ?? "";
		}
	}
	return undefined;
}

// the titles of the sections the Inspector dock shows
function sections(): string[] {
	return Array.from(
		document.querySelectorAll(".mji-inspector .mji-group-title"),
	).map((node) => node.textContent.replace(/[▾▸]/, "").trim());
}

// the lines of the Shader source section
function sources(): string[] {
	return Array.from(document.querySelectorAll(".mji-shader-head")).map((head) =>
		Array.from(head.children)
			.slice(1)
			.map((cell) => cell.textContent)
			.join(" | "),
	);
}

const DARKEN = `
	uniform float uStrength;
	uniform vec3 uColor;
	vec4 apply(vec4 color, vec2 uv) {
		return vec4(color.rgb * uColor * uStrength, color.a);
	}
`;

describe.each([
	["WebGL", video.WEBGL, 51],
	["Canvas", video.CANVAS, 52],
] as const)("shader effects (%s)", (name, renderer, scene) => {
	let app: Application;
	let inspector: InspectorPlugin;
	let box: Renderable;
	let darken: ShaderEffect;
	const gpu = name === "WebGL";

	beforeAll(async () => {
		await page.viewport(1280, 800);
		app = new Application(320, 200, {
			parent: document.body,
			renderer,
			antiAlias: false,
			failIfMajorPerformanceCaveat: false,
		});
		await app.init();
		state.set(state.USER + scene, new Stage({ cameraClass: Camera2d }));
		state.change(state.USER + scene, true);
		state.stop();
	});
	afterAll(() => {
		app.destroy();
	});
	beforeEach(() => {
		box = new Renderable(40, 40, 30, 30);
		box.name = "box";
		box.addPostEffect(new VignetteEffect(app.renderer));
		darken = new ShaderEffect(app.renderer, DARKEN);
		darken.setUniform("uStrength", 0.5);
		darken.setUniform("uColor", new Float32Array([1, 0.25, 0]));
		box.addPostEffect(darken);
		app.world.addChild(box, 3);
		app.world.sortNow(true);
		inspector = new InspectorPlugin({}, app);
	});
	afterEach(() => {
		inspector.destroy();
		app.world.removeChildNow(box);
		localStorage.removeItem("melonjs-inspector-layout");
		sessionStorage.removeItem("melonjs-inspector-session");
		if (state.isPaused()) {
			state.resume();
		}
	});

	it("lists the effects in the order they are applied, with whether each is on", () => {
		inspector.open();
		inspector.select(box);
		expect(sections()).toContain("Effects");
		if (gpu) {
			expect(shown("1 VignetteEffect")).toBe("on");
			expect(shown("2 ShaderEffect")).toBe("on");
			// turned off by the game, as the engine asks, rather than removed
			darken.enabled = false;
			inspector.select(null);
			inspector.select(box);
			expect(shown("2 ShaderEffect")).toBe("off");
			expect(shown("1 VignetteEffect")).toBe("on");
		} else {
			// nothing runs a shader here, and the inspector says why
			expect(shown("1 VignetteEffect")).toBe(
				"off: this renderer runs no shader (Canvas)",
			);
			expect(shown("2 ShaderEffect")).toBe(
				"off: this renderer runs no shader (Canvas)",
			);
		}
	});

	it.runIf(gpu)("shows the values an effect was given, as they change", () => {
		inspector.open();
		inspector.select(box);
		expect(shown("↳ 2 uStrength")).toBe("0.5");
		expect(shown("↳ 2 uColor")).toBe("1, 0.25, 0");
		// a built-in one, with its own
		expect(shown("↳ 1 uStrength")).toBeDefined();
		darken.setUniform("uStrength", 0.8);
		inspector.select(null);
		inspector.select(box);
		expect(shown("↳ 2 uStrength")).toBe("0.8");
	});

	it("shows an effect's source, in each language it is written in", () => {
		inspector.open();
		inspector.select(box);
		expect(sections()).toContain("Shader source");
		const listed = sources();
		const running = gpu ? "" : " · not the one running";
		// the built-in one is written twice, the game's own in GLSL only
		expect(listed).toEqual([
			expect.stringMatching(
				new RegExp(`^VignetteEffect \\| GLSL \\| \\d+ lines${running}$`),
			),
			expect.stringMatching(
				/^VignetteEffect \| WGSL \| \d+ lines · not the one running$/,
			),
			`ShaderEffect | GLSL | 5 lines${running}`,
		]);
		// closed until asked for
		expect(document.querySelector(".mji-shader-code")).toBeNull();
		const heads = document.querySelectorAll<HTMLElement>(".mji-shader-head");
		heads[2].click();
		const code = document.querySelector(".mji-shader-code")?.textContent ?? "";
		expect(code).toContain("vec4 apply(vec4 color, vec2 uv) {");
		// colored by what each word is, and still the same text
		const colored = (kind: string): string[] =>
			Array.from(
				document.querySelectorAll(`.mji-shader-code .mji-code-${kind}`),
			).map((node) => node.textContent);
		expect(colored("keyword")).toEqual(["uniform", "uniform", "return"]);
		expect(colored("type")).toEqual(
			expect.arrayContaining(["float", "vec3", "vec4", "vec2"]),
		);
		// `apply` is the engine's, `vec4(...)` a type: no other call here
		expect(colored("engine")).toEqual(["apply"]);
		expect(colored("function")).toEqual([]);
		expect(code).toBe(
			[
				"uniform float uStrength;",
				"uniform vec3 uColor;",
				"vec4 apply(vec4 color, vec2 uv) {",
				"  return vec4(color.rgb * uColor * uStrength, color.a);",
				"}",
			].join("\n"),
		);
		// without the indentation of the game's code around it
		expect(code.startsWith("uniform float uStrength;")).toBe(true);
		document.querySelectorAll<HTMLElement>(".mji-shader-head")[2].click();
		expect(document.querySelector(".mji-shader-code")).toBeNull();
	});

	it("colors comments, numbers and calls, in WGSL too", () => {
		inspector.open();
		inspector.select(box);
		// the built-in vignette, in both languages
		const heads = document.querySelectorAll<HTMLElement>(".mji-shader-head");
		heads[0].click();
		document.querySelectorAll<HTMLElement>(".mji-shader-head")[1].click();
		const [glsl, wgsl] = Array.from(
			document.querySelectorAll<HTMLElement>(".mji-shader-code"),
		);
		expect(glsl.querySelectorAll(".mji-code-number").length).toBeGreaterThan(0);
		expect(glsl.querySelectorAll(".mji-code-function").length).toBeGreaterThan(
			0,
		);
		const keywords = Array.from(wgsl.querySelectorAll(".mji-code-keyword")).map(
			(node) => node.textContent,
		);
		expect(keywords).toEqual(expect.arrayContaining(["fn", "return"]));
		expect(wgsl.querySelectorAll(".mji-code-directive").length).toBeGreaterThan(
			0,
		);
		// nothing is lost or added by the coloring
		expect(wgsl.textContent).toContain("fn apply(");
		expect(wgsl.querySelector("script, [onclick]")).toBeNull();
	});

	it("shows a camera's effects, and nothing for what has none", () => {
		const grade = new VignetteEffect(app.renderer);
		app.viewport.addPostEffect(grade);
		inspector.open();
		inspector.select(app.viewport);
		expect(sections()).toContain("Effects");
		expect(shown("VignetteEffect")).toBe(
			gpu ? "on" : "off: this renderer runs no shader (Canvas)",
		);
		grade.enabled = false;
		app.viewport.postEffects.length = 0;
		const plain = new Renderable(0, 0, 10, 10);
		app.world.addChild(plain, 4);
		inspector.select(plain);
		expect(sections()).not.toContain("Effects");
		expect(sections()).not.toContain("Shader source");
		app.world.removeChildNow(plain);
	});
});
