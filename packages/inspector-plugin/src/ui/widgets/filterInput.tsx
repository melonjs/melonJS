import { useLayoutEffect, useRef } from "react";
import { classes } from "./classes.ts";

/** how a filter box is made */
export interface FilterInputProps {
	/** what it says while empty, and what it is called */
	placeholder: string;
	/**
	 * What it holds, when that is set from elsewhere (a click that filters).
	 * What is typed is the box's own: it is not written back at each key.
	 */
	value?: string;
	/** its classes, after `mji-filter` */
	className?: string;
	title?: string;
	/** called with what it holds, when that changes */
	onInput: (text: string) => void;
}

/**
 * A box to type a filter in. What is typed there stays there: a key pressed
 * in it is not a key of the game, nor one of the inspector's own. Enter and
 * Escape give the keyboard back.
 *
 * It listens to the box itself rather than through React. The engine hears
 * keys on the window, so a key has to be stopped at the box, before it gets
 * anywhere; and React's own `onChange` passes over a value a script wrote,
 * which is how a filter is set from code.
 * @param props - what it says, and who hears what is typed
 */
export function FilterInput(props: FilterInputProps) {
	const ref = useRef<HTMLInputElement>(null);
	const onInput = useRef(props.onInput);
	onInput.current = props.onInput;

	useLayoutEffect(() => {
		const input = ref.current;
		if (input === null) {
			return undefined;
		}
		const typed = (): void => {
			onInput.current(input.value);
		};
		const down = (event: KeyboardEvent): void => {
			event.stopPropagation();
			// done typing: the keys that follow are the game's and the view's
			if (event.key === "Enter" || event.key === "Escape") {
				input.blur();
			}
		};
		const up = (event: KeyboardEvent): void => {
			event.stopPropagation();
		};
		input.addEventListener("input", typed);
		input.addEventListener("keydown", down);
		input.addEventListener("keyup", up);
		return () => {
			input.removeEventListener("input", typed);
			input.removeEventListener("keydown", down);
			input.removeEventListener("keyup", up);
		};
	}, []);

	const value = props.value;
	useLayoutEffect(() => {
		const input = ref.current;
		if (input !== null && value !== undefined && input.value !== value) {
			input.value = value;
		}
	}, [value]);

	return (
		<input
			ref={ref}
			type="search"
			className={classes("mji-filter", props.className)}
			placeholder={props.placeholder}
			aria-label={props.placeholder}
			title={props.title}
		/>
	);
}
