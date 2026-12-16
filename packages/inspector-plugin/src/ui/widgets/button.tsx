import type { ButtonHTMLAttributes, ReactNode } from "react";
import { classes } from "./classes.ts";

/** how a button is made */
export interface ButtonProps {
	/** its classes, after `mji-button` */
	className?: string | undefined;
	/** what it says when the pointer rests on it */
	title?: string | undefined;
	/**
	 * What it is called for someone who cannot see it: for a button of one
	 * sign (`✕`, `+`), whose text says nothing read aloud.
	 */
	label?: string | undefined;
	/** for one that turns something on and off: whether that is on */
	pressed?: boolean | undefined;
	disabled?: boolean | undefined;
	/** for one that opens a menu: that it does, and whether the menu is open */
	menu?: boolean | undefined;
	onClick: () => void;
	/** what is written on it */
	children?: ReactNode;
}

/**
 * A button of the inspector. Once clicked it gives the keyboard back: the
 * keys that follow are the game's and the view's, not the button's.
 * @param props - what it shows and does
 */
export function Button(props: ButtonProps) {
	const menu: ButtonHTMLAttributes<HTMLButtonElement> =
		props.menu === undefined
			? {}
			: { "aria-haspopup": "true", "aria-expanded": props.menu };
	return (
		<button
			type="button"
			className={classes("mji-button", props.className)}
			title={props.title}
			aria-label={props.label}
			aria-pressed={props.pressed}
			disabled={props.disabled}
			{...menu}
			onClick={(event) => {
				// the button first: what the click does may take it off the page
				const node = event.currentTarget;
				props.onClick();
				node.blur();
			}}
		>
			{props.children}
		</button>
	);
}
