import { type CodeLanguage, highlightCode } from "./codeHighlight.ts";

/**
 * Code in its colors, for a `pre` or a `code` to hold: each colored word a
 * span of class `mji-code-` and its kind, the rest plain text.
 * @param props - the code
 * @param props.source - the code
 * @param props.language - the language it is written in
 */
export function CodeText(props: { source: string; language: CodeLanguage }) {
	return (
		<>
			{highlightCode(props.source, props.language).map((token, at) =>
				token.kind === null ? (
					token.text
				) : (
					// biome-ignore lint/suspicious/noArrayIndexKey: a word of the code has no name but its place
					<span key={at} className={`mji-code-${token.kind}`}>
						{token.text}
					</span>
				),
			)}
		</>
	);
}
