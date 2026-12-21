import { type Application, BitmapText, ColorLayer, Stage } from "melonjs";

// the game itself: state.change(state.PLAY) shows it
export default class PlayScreen extends Stage {
	// called each time the screen is shown: build it here
	override onResetEvent(app: Application) {
		// a gray background
		app.world.addChild(new ColorLayer("background", "#202020"), 0);

		// a text, in the bitmap font loaded by manifest.ts
		app.world.addChild(
			new BitmapText(app.viewport.width / 2, app.viewport.height / 2, {
				font: "PressStart2P",
				size: 4.0,
				textBaseline: "middle",
				textAlign: "center",
				text: "Hello World!",
			}),
			1,
		);
	}
}
