/**
 * Create an element with a class and, optionally, a text.
 * @param tag - the element's tag
 * @param className - its class
 * @param text - its text
 */
export function el<K extends keyof HTMLElementTagNameMap>(
	tag: K,
	className: string,
	text?: string,
): HTMLElementTagNameMap[K] {
	const node = document.createElement(tag);
	node.className = className;
	if (text !== undefined) {
		node.textContent = text;
	}
	return node;
}
