import { afterAll, describe, expect, it } from "vitest";
import { loader } from "../src/index.js";
import { videoList } from "../src/loader/cache.js";
import { preloadVideo } from "../src/loader/parsers/video.js";

/**
 * Video preloading wiring, written failing-first against two bugs:
 *
 * - crossorigin: the parser unconditionally called
 *   setAttribute("crossorigin", settings.crossOrigin) — with the loader
 *   default (undefined) that stamps the string "undefined", and per the HTML
 *   spec an INVALID enumerated value maps to Anonymous (missing maps to
 *   no-CORS). Every video was therefore fetched with forced anonymous CORS,
 *   breaking cross-origin sources served without CORS headers.
 *
 * - completion event: the parser's own comment notes Safari/mobile never
 *   fires "canplay" when autoplay is disabled, but the guard routed only an
 *   EXPLICIT `autoplay: false` to loadedmetadata. The common manifest shape
 *   (autoplay omitted) still waited on canplay → preload hung forever on
 *   those browsers and the game never started.
 */

// self-contained inline source — no fixture file, no 404 fetch from the
// browser runner. Enough for the parser's MIME sniff + canPlayType gate
// (isDataUrl requires a non-empty base64 payload — this one is the WebM/EBML
// magic bytes); the payload never needs to fully decode because these tests
// assert WIRING, not playback — a no-op onerror swallows any media error.
const WEBM_DATA_URL = "data:video/webm;base64,GkXf";
const noop = () => {};

describe("video parser wiring", () => {
	afterAll(() => {
		for (const name of Object.keys(videoList)) {
			if (name.startsWith("vp-")) {
				videoList[name].removeAttribute("src");
				delete videoList[name];
			}
		}
	});

	it("does not set a crossorigin attribute when crossOrigin is not configured", () => {
		preloadVideo(
			{ name: "vp-default", type: "video", src: WEBM_DATA_URL },
			undefined,
			noop,
			{},
		);
		// the string "undefined" would map to Anonymous (forced CORS)
		expect(videoList["vp-default"].getAttribute("crossorigin")).toBe(null);
	});

	it("honors an explicitly configured crossOrigin, including the empty string", () => {
		preloadVideo(
			{ name: "vp-cors", type: "video", src: WEBM_DATA_URL },
			undefined,
			noop,
			{ crossOrigin: "anonymous" },
		);
		expect(videoList["vp-cors"].getAttribute("crossorigin")).toBe("anonymous");

		// "" is a VALID value (maps to anonymous) and must not be dropped
		preloadVideo(
			{ name: "vp-cors-empty", type: "video", src: WEBM_DATA_URL },
			undefined,
			noop,
			{ crossOrigin: "" },
		);
		expect(videoList["vp-cors-empty"].getAttribute("crossorigin")).toBe("");
	});

	it("completes on loadedmetadata when autoplay is omitted (Safari never fires canplay without autoplay)", () => {
		preloadVideo(
			{ name: "vp-noauto", type: "video", src: WEBM_DATA_URL },
			() => {},
			noop,
			{},
		);
		const el = videoList["vp-noauto"];
		expect(typeof el.onloadedmetadata).toBe("function");
		expect(el.oncanplay).toBe(null);
	});

	it("still waits for canplay when autoplay is explicitly requested", () => {
		preloadVideo(
			{
				name: "vp-auto",
				type: "video",
				src: WEBM_DATA_URL,
				autoplay: true,
			},
			() => {},
			noop,
			{},
		);
		const el = videoList["vp-auto"];
		expect(typeof el.oncanplay).toBe("function");
		expect(el.onloadedmetadata).toBe(null);
	});
});

describe("a video that fails to load", () => {
	it("is not kept, so that loading it again tries again", async () => {
		for (const src of [
			// a file that is not there
			"/data/video/missing.webm",
			// one that is not a video
			WEBM_DATA_URL,
			// a format no browser plays: refused before anything is fetched
			"/data/video/clip.xyz",
		]) {
			const asset = { name: "vf-asset", type: "video", src };
			for (let attempt = 0; attempt < 2; attempt++) {
				await expect(loader.load(asset), src).rejects.toBeDefined();
				expect(loader.getVideo("vf-asset"), src).toBe(null);
			}
		}
	});

	it("leaves its bundle not loaded, and loading the bundle again tries again", async () => {
		loader.setBundle("vf-bundle", [
			{ name: "vf-intro", type: "video", src: "/data/video/missing.webm" },
		]);
		for (let attempt = 0; attempt < 2; attempt++) {
			await expect(loader.load("vf-bundle")).rejects.toThrow(
				"Failed loading resource",
			);
			expect(loader.isLoaded("vf-bundle")).toBe(false);
		}
	});

	it("does not take away a video that loaded and breaks later", () => {
		for (const [name, autoplay, ready] of [
			["vp-later", false, "loadedmetadata"],
			["vp-later-auto", true, "canplay"],
		]) {
			let errors = 0;
			preloadVideo(
				{ name, type: "video", src: "/data/video/missing.webm", autoplay },
				noop,
				() => {
					errors++;
				},
				{},
			);
			const el = videoList[name];
			el.dispatchEvent(new Event(ready));
			el.dispatchEvent(new Event("error"));
			expect(errors).toBe(1);
			expect(videoList[name]).toBe(el);
			// nothing more to hear from the missing file
			el.onerror = null;
			delete videoList[name];
		}
	});
});
