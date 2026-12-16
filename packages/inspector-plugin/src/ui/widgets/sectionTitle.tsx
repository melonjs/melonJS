import type { ReactNode } from "react";
import { classes } from "./classes.ts";
import { twisty } from "./twisty.ts";

/** how the heading of a section is made */
export interface SectionTitleProps {
	/** the section's name, as it is shown */
	title: string;
	/** whether the section is closed */
	collapsed: boolean;
	/** what `data-section` holds, when it is not the name */
	name?: string;
	/** its classes, after `mji-group-title` */
	className?: string;
	/** true to keep it out of sight: a filter left nothing of its section */
	hidden?: boolean;
	/** a click on it: open the section, or close it */
	onToggle: () => void;
	/** what comes after the name: a count, a button */
	children?: ReactNode;
}

/**
 * The heading of a section that opens and closes: its mark, then its name.
 * @param props - what it says, and what a click does
 */
export function SectionTitle(props: SectionTitleProps) {
	return (
		<div
			className={classes("mji-group-title", props.className)}
			data-section={props.name ?? props.title}
			aria-expanded={!props.collapsed}
			hidden={props.hidden}
			onClick={props.onToggle}
		>
			<span className="mji-twisty">{twisty(!props.collapsed)}</span>
			<span>{props.title}</span>
			{props.children}
		</div>
	);
}
