/**
 * Loads one example's component and mounts it: the example page renders this
 * as a React island, with the example's folder, module and export name.
 */
import { type ComponentType, lazy, Suspense, useMemo } from "react";

// one chunk per example, loaded on its own page only
const modules = import.meta.glob<Record<string, ComponentType>>(
	"../examples/*/Example*.{ts,tsx}",
);

interface Props {
	folder: string;
	module: string;
	component: string;
}

export default function ExampleRunner({ folder, module, component }: Props) {
	const Example = useMemo(
		() =>
			lazy(async () => {
				const load = modules[`../examples/${folder}/${module}`];
				if (!load) {
					throw new Error(`No example at ${folder}/${module}`);
				}
				const exports = await load();
				const found = exports[component];
				if (!found) {
					throw new Error(`${folder}/${module} exports no ${component}`);
				}
				return { default: found };
			}),
		[folder, module, component],
	);
	return (
		<Suspense>
			<Example />
		</Suspense>
	);
}
