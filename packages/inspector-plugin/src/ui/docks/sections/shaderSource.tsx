import { Fragment } from "react";
import { useStore } from "../../widgets/hooks.ts";
import { twisty } from "../../widgets/twisty.ts";
import { highlightShader } from "./shaderHighlight.ts";
import {
	SHADER_LANGUAGES,
	type ShaderModel,
	tidyShader,
} from "./shaderModel.ts";

/**
 * The source of the selection's shader effects, in the Inspector dock: one
 * line an effect and a language, opened to read the code. What the effect is
 * given to the renderer, as its author wrote it.
 * @param props - what it draws
 * @param props.model - the effects, and which sources are open
 * @param props.hidden - true while the dock's filter leaves the section out
 */
export function ShaderSource(props: { model: ShaderModel; hidden: boolean }) {
	const model = useStore(props.model);
	return (
		<div className="mji-shader" hidden={props.hidden}>
			{model.effects.map((effect, index) =>
				SHADER_LANGUAGES.map(([language, label]) => {
					const source = effect.sources[language];
					if (source === undefined) {
						return null;
					}
					const text = tidyShader(source);
					const key = `${String(index)}:${language}`;
					const opened = model.isOpen(key);
					const running = effect.running === language;
					return (
						<Fragment key={key}>
							<button
								type="button"
								className="mji-shader-head"
								data-source={key}
								aria-expanded={opened}
								title={
									running
										? `The ${label} source of ${effect.name}, which this renderer runs`
										: `The ${label} source of ${effect.name}: this renderer runs ${effect.running === null ? "no shader" : effect.running.toUpperCase()}`
								}
								onClick={() => {
									model.toggle(key);
								}}
							>
								<span className="mji-twisty">{twisty(opened)}</span>
								<span className="mji-shader-name">{effect.name}</span>
								<span className="mji-shader-language">{label}</span>
								<span className="mji-shader-lines">
									{`${String(text.split("\n").length)} lines${running ? "" : " · not the one running"}`}
								</span>
							</button>
							{opened && (
								<pre className="mji-shader-code">
									{highlightShader(text, language).map((token, at) =>
										token.kind === null ? (
											token.text
										) : (
											// biome-ignore lint/suspicious/noArrayIndexKey: a word of the code has no name but its place
											<span key={at} className={`mji-code-${token.kind}`}>
												{token.text}
											</span>
										),
									)}
								</pre>
							)}
						</Fragment>
					);
				}),
			)}
		</div>
	);
}
