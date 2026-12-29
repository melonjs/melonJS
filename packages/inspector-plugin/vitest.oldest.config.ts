import { mergeConfig } from "vitest/config";
import workspace from "../melonjs/package.json" with { type: "json" };
import packageJson from "./package.json" with { type: "json" };
import config from "./vitest.config.ts";

// The same browser tests, on the oldest melonJS the plugin says it works with
// (its peer dependency) in place of the workspace's. A failure here is a call
// that engine does not have, or a bug it still had: work around it, or raise
// the peer dependency and `melonjs-oldest` together.
const minimum = packageJson.peerDependencies.melonjs.replace(">=", "");
const oldest = packageJson.devDependencies["melonjs-oldest"].split("@")[1];

// an engine that is not on npm yet is the workspace's own
const unreleased = minimum === workspace.version;

if (!unreleased && oldest !== minimum) {
	throw new Error(
		`the plugin accepts melonJS ${minimum}, but its tests have ${oldest}: set \`melonjs-oldest\` to the same version in package.json`,
	);
}

export default mergeConfig(config, {
	resolve: {
		alias: unreleased
			? []
			: [{ find: /^melonjs$/, replacement: "melonjs-oldest" }],
	},
});
