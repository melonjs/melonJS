/**
 * A figure that changes in place, as a frame time does: right-aligned in a
 * room as wide as the widest it is expected to be, in digits of one width,
 * so that the words after it stay still while it changes.
 * @param props - the figure
 * @param props.text - the figure, written (see `fixed` and `count`)
 * @param props.chars - the room it has, in digits: `5` holds `12.34`
 */
export function Figure(props: { text: string; chars: number }) {
	return (
		<span
			className="mji-figure"
			style={{ minWidth: `${String(props.chars)}ch` }}
		>
			{props.text}
		</span>
	);
}
