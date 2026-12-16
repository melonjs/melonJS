import { createElement } from "react";
import { AnimationModel } from "./animationModel.ts";
import { AnimationPreview } from "./animationPreview.tsx";
import type { DockSection } from "./dockSection.ts";
import { ShaderModel } from "./shaderModel.ts";
import { ShaderSource } from "./shaderSource.tsx";

/**
 * The preview of a sprite's animations, as a section of the Inspector
 * dock: after Display, for a selection that has animations.
 */
export function animationSection(): DockSection {
	const model = new AnimationModel();
	return {
		title: "Animation",
		after: "Display",
		Body: ({ hidden }) => createElement(AnimationPreview, { model, hidden }),
		show: (target) => model.show(target),
		refresh: () => {
			model.refresh();
		},
		destroy: () => {
			model.destroy();
		},
	};
}

/**
 * The source of the selection's shader effects, as a section of the
 * Inspector dock: after Effects, for a selection whose effects have one.
 */
export function shaderSection(): DockSection {
	const model = new ShaderModel();
	return {
		title: "Shader source",
		after: "Effects",
		Body: ({ hidden }) => createElement(ShaderSource, { model, hidden }),
		show: (target) => model.show(target),
		refresh: () => {
			model.refresh();
		},
		destroy: () => {
			model.destroy();
		},
	};
}
