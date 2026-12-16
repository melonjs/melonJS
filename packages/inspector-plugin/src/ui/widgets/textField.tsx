import { type RefObject, useLayoutEffect, useRef } from "react";
import { classes } from "./classes.ts";

/** how a field of a form is made */
export interface TextFieldProps {
	/** what it is called, and what it says while empty */
	label: string;
	/** what it holds to begin with; what is typed after is the field's own */
	initial?: string;
	/** several lines, in a fixed-width face: for code */
	multiline?: boolean;
	/** its classes, after `mji-field` */
	className?: string;
	/** where the field itself is given, to read what it holds */
	field: RefObject<HTMLInputElement | HTMLTextAreaElement | null>;
	/** called with what it holds, when that changes */
	onInput?: (text: string) => void;
}

/**
 * A field of a form of the inspector: a line, or several for code. What is
 * typed there stays there, as in a filter: the engine hears keys on the
 * window, so each is stopped at the field. Escape gives the keyboard back,
 * and so does Enter in a field of one line.
 *
 * It keeps what is typed itself; whoever made it reads the field when the
 * form is sent.
 * @param props - what it is called, and where to read it
 */
export function TextField(props: TextFieldProps) {
	const { field, multiline } = props;
	const onInput = useRef(props.onInput);
	onInput.current = props.onInput;

	useLayoutEffect(() => {
		const input = field.current;
		if (input === null) {
			return undefined;
		}
		const typed = (): void => {
			onInput.current?.(input.value);
		};
		const down = (event: KeyboardEvent): void => {
			event.stopPropagation();
			if (
				event.key === "Escape" ||
				(event.key === "Enter" && multiline !== true)
			) {
				input.blur();
			}
		};
		const up = (event: KeyboardEvent): void => {
			event.stopPropagation();
		};
		input.addEventListener("input", typed);
		input.addEventListener("keydown", down as EventListener);
		input.addEventListener("keyup", up as EventListener);
		return () => {
			input.removeEventListener("input", typed);
			input.removeEventListener("keydown", down as EventListener);
			input.removeEventListener("keyup", up as EventListener);
		};
	}, [field, multiline]);

	const shared = {
		className: classes(
			"mji-field",
			multiline === true && "mji-field-code",
			props.className,
		),
		placeholder: props.label,
		"aria-label": props.label,
		defaultValue: props.initial ?? "",
		spellCheck: false,
		autoComplete: "off",
	};
	return multiline === true ? (
		<textarea
			ref={field as RefObject<HTMLTextAreaElement | null>}
			rows={6}
			{...shared}
		/>
	) : (
		<input
			ref={field as RefObject<HTMLInputElement | null>}
			type="text"
			{...shared}
		/>
	);
}
