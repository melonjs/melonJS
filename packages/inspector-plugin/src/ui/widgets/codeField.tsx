import { type RefObject, useLayoutEffect, useRef, useState } from "react";
import type { CodeLanguage } from "./codeHighlight.ts";
import { CodeText } from "./codeText.tsx";

/** how a field of code is made */
export interface CodeFieldProps {
	/** what it is called, and what it says while empty */
	label: string;
	/** what it holds to begin with; what is typed after is the field's own */
	initial?: string;
	/** the language the code is written in, which colors it */
	language: CodeLanguage;
	/** where the field itself is given, to read what it holds */
	field: RefObject<HTMLTextAreaElement | null>;
}

// the leading spaces and tabs of the line the caret is on
function indentAt(text: string, at: number): string {
	const start = text.lastIndexOf("\n", at - 1) + 1;
	return /^[ \t]*/.exec(text.slice(start, at))?.[0] ?? "";
}

// type into a field as the keyboard would: the browser's own undo keeps it
function insert(input: HTMLTextAreaElement, text: string): void {
	// `insertText` is what keeps the undo history, and nothing newer does it
	// for a field; a field without it takes the text all the same, without undo
	// eslint-disable-next-line @typescript-eslint/no-deprecated
	if (!document.execCommand("insertText", false, text)) {
		input.setRangeText(text, input.selectionStart, input.selectionEnd, "end");
		input.dispatchEvent(new Event("input", { bubbles: true }));
	}
}

/**
 * A field of code, in its colors: the code is drawn under a field whose own
 * text is clear, so what is typed, selected and undone is the field's, and
 * what is seen is the same text, colored. Tab indents and Enter keeps the
 * line's indent, as in an editor; Escape gives the keyboard back, the way
 * out of a field Tab no longer leaves. Keys are stopped at the field: the
 * engine hears them on the window.
 *
 * It keeps what is typed itself; whoever made it reads the field when the
 * form is sent.
 * @param props - what it is called, its language, and where to read it
 */
export function CodeField(props: CodeFieldProps) {
	const { field } = props;
	const [code, setCode] = useState(props.initial ?? "");
	const shown = useRef<HTMLPreElement>(null);

	useLayoutEffect(() => {
		const input = field.current;
		if (input === null) {
			return undefined;
		}
		// the colored code scrolls with the field
		const scrolled = (): void => {
			if (shown.current !== null) {
				shown.current.scrollTop = input.scrollTop;
			}
		};
		const typed = (): void => {
			setCode(input.value);
			scrolled();
		};
		const down = (event: KeyboardEvent): void => {
			event.stopPropagation();
			if (event.key === "Escape") {
				input.blur();
			} else if (
				event.key === "Tab" &&
				!event.shiftKey &&
				!event.metaKey &&
				!event.ctrlKey &&
				!event.altKey
			) {
				event.preventDefault();
				insert(input, "\t");
			} else if (
				event.key === "Enter" &&
				!event.shiftKey &&
				!event.metaKey &&
				!event.ctrlKey &&
				!event.altKey &&
				!event.isComposing
			) {
				event.preventDefault();
				insert(input, `\n${indentAt(input.value, input.selectionStart)}`);
			}
		};
		const up = (event: KeyboardEvent): void => {
			event.stopPropagation();
		};
		input.addEventListener("input", typed);
		input.addEventListener("scroll", scrolled);
		input.addEventListener("keydown", down as EventListener);
		input.addEventListener("keyup", up as EventListener);
		return () => {
			input.removeEventListener("input", typed);
			input.removeEventListener("scroll", scrolled);
			input.removeEventListener("keydown", down as EventListener);
			input.removeEventListener("keyup", up as EventListener);
		};
	}, [field]);

	return (
		<div className="mji-code-field">
			<pre ref={shown} className="mji-code-field-shown" aria-hidden="true">
				<CodeText source={code} language={props.language} />
				{/* a last line break is drawn as an empty line, as the field has it */}
				{"\n"}
			</pre>
			<textarea
				ref={field}
				className="mji-code-field-input"
				rows={6}
				placeholder={props.label}
				aria-label={props.label}
				defaultValue={props.initial ?? ""}
				spellCheck={false}
				autoComplete="off"
				autoCapitalize="off"
			/>
		</div>
	);
}
