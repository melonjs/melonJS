/** the part of a `Response` that the loader reads, whichever way it came */
type FetchedResponse = Pick<
	Response,
	"ok" | "status" | "statusText" | "json" | "text" | "blob" | "arrayBuffer"
>;

/** the loader settings a request depends on */
interface FetchSettings {
	nocache?: string;
	withCredentials?: boolean;
	crossOrigin?: string;
}

/**
 * Whether `url` must be loaded over the `file:` scheme — either an absolute
 * `file://` URL, or a relative URL resolved against a `file:` document (the
 * case for a Cordova/Capacitor build packaged into an APK, where the app runs
 * from `file://`). `fetch()` cannot load such URLs in several WebView contexts
 * (it rejects with an opaque network error), whereas `XMLHttpRequest` can. The
 * document `protocol` is injectable so the relative-URL branch is unit-testable
 * (`location` is non-configurable in a real browser).
 * @param url - the URL to load
 * @param [protocol] - the hosting document's protocol
 * @returns `true` for a `file:` URL
 * @ignore
 * @internal
 */
export function isFileProtocol(
	url: string,
	protocol: string = globalThis.location?.protocol,
): boolean {
	return url.startsWith("file://") || protocol === "file:";
}

/**
 * `file:`-scheme transport via `XMLHttpRequest` — the fallback for contexts
 * where `fetch()` refuses local files (Cordova/Capacitor APK on Android). It
 * resolves with a minimal `fetch`-`Response`-shaped object (`ok` / `status` /
 * `statusText` + `json()` / `text()` / `blob()` / `arrayBuffer()`) so
 * {@link fetchData} handles the response identically to the `fetch` path. A
 * successful local read reports `status === 0` (there is no HTTP status).
 * @param url - the URL to load
 * @param responseType - 'json' | 'text' | 'blob' | 'arrayBuffer'
 * @param settings - the loader settings
 * @returns resolves with a `Response`-like object
 * @ignore
 * @internal
 */
function fetchDataXHR(
	url: string,
	responseType: string,
	settings: FetchSettings,
): Promise<FetchedResponse> {
	return new Promise((resolve, reject) => {
		const xhr = new XMLHttpRequest();
		xhr.open("GET", url, true);
		xhr.withCredentials = settings.withCredentials === true;
		// `json` is parsed from the response text (matches `fetch`'s throw-on-
		// invalid-JSON); blob/arrayBuffer use the native XHR response types.
		xhr.responseType =
			responseType === "blob"
				? "blob"
				: responseType === "arrayBuffer"
					? "arraybuffer"
					: "text";

		xhr.onload = () => {
			// status 0 = a successful `file:` read (no HTTP status); an http(s)
			// server, if this path is ever hit there, reports the usual 2xx range
			resolve({
				ok: xhr.status === 0 || (xhr.status >= 200 && xhr.status < 300),
				status: xhr.status,
				statusText: xhr.statusText,
				json: () => {
					return Promise.resolve().then(() => {
						return JSON.parse(xhr.responseText);
					});
				},
				text: () => {
					return Promise.resolve(xhr.responseText);
				},
				blob: () => {
					return Promise.resolve(xhr.response);
				},
				arrayBuffer: () => {
					return Promise.resolve(xhr.response);
				},
			});
		};
		xhr.onerror = () => {
			reject(new Error(`fetchData: XHR error loading ${url}`));
		};
		xhr.send();
	});
}

/**
 * The bytes of a percent-encoded string, as the URL standard decodes a
 * `data:` URI's payload: each `%XX` is that byte, anything else its UTF-8
 * bytes. Unlike `decodeURIComponent`, any byte can be spelled this way, not
 * only those of valid UTF-8 text.
 * @param str - the payload
 * @returns its bytes
 * @ignore
 * @internal
 */
function percentDecodeBytes(str: string): Uint8Array<ArrayBuffer> {
	const input = new TextEncoder().encode(str);
	const out = new Uint8Array(input.length);
	const hex = (c: number) => {
		return (
			(c >= 48 && c <= 57) || (c >= 65 && c <= 70) || (c >= 97 && c <= 102)
		);
	};
	let n = 0;
	for (let i = 0; i < input.length; i++) {
		if (input[i] === 37 && hex(input[i + 1]) && hex(input[i + 2])) {
			out[n++] = parseInt(String.fromCharCode(input[i + 1], input[i + 2]), 16);
			i += 2;
		} else {
			out[n++] = input[i];
		}
	}
	return out.slice(0, n);
}

/**
 * Decode a `data:` URI in place, with no network request. `fetch()` of a
 * `data:` URL is governed by the CSP `connect-src` directive, which hardened
 * pages (sandboxed embeds, hosted artifacts, ...) often restrict to `'self'`,
 * so the browser refuses it, e.g. for the engine's inlined loading-screen logo.
 * Resolves with the same minimal `Response`-shaped object as the XHR path.
 * @param url - a `data:[<mediatype>][;base64],<data>` URI
 * @returns resolves with a `Response`-like object
 * @ignore
 * @internal
 */
export function decodeDataURI(url: string): Promise<FetchedResponse> {
	return Promise.resolve().then(() => {
		const comma = url.indexOf(",");
		if (comma < 0) {
			throw new Error("fetchData: malformed data URI");
		}
		const meta = url.substring(5, comma).split(";");
		const isBase64 = meta[meta.length - 1].toLowerCase() === "base64";
		if (isBase64) {
			meta.pop();
		}
		// no media type is text/plain, whether parameters follow or not
		let type = meta.join(";");
		if (type === "") {
			type = "text/plain;charset=US-ASCII";
		} else if (type.startsWith(";")) {
			type = `text/plain${type}`;
		}
		const payload = url.substring(comma + 1);

		let bytes: Uint8Array<ArrayBuffer>;
		if (isBase64) {
			const binary = atob(decodeURIComponent(payload));
			bytes = new Uint8Array(binary.length);
			for (let i = 0; i < binary.length; i++) {
				bytes[i] = binary.charCodeAt(i);
			}
		} else {
			bytes = percentDecodeBytes(payload);
		}

		const text = () => {
			return new TextDecoder().decode(bytes);
		};
		return {
			ok: true,
			status: 200,
			statusText: "OK",
			json: () => {
				return Promise.resolve().then(() => {
					return JSON.parse(text());
				});
			},
			text: () => {
				return Promise.resolve(text());
			},
			blob: () => {
				return Promise.resolve(new Blob([bytes], { type }));
			},
			arrayBuffer: () => {
				// copy, so the caller owns an exact-length buffer
				return Promise.resolve(bytes.slice().buffer);
			},
		};
	});
}

/**
 * Fetches data from the specified URL.
 * @param url - The URL to fetch the data from.
 * @param responseType - The type of response expected ('json', 'text', 'blob', 'arrayBuffer').
 * @param [settings] - custom settings to apply to the request (@link https://developer.mozilla.org/en-US/docs/Web/API/fetch#options)
 * @returns A promise that resolves with the fetched data or rejects with an error.
 * @ignore
 * @internal
 * @example
 * fetchData('https://api.example.com/data', 'json')
 *     .then(data => {
 *         // Handle the fetched JSON data
 *     })
 *     .catch(error => {
 *         // Handle the error
 *     });
 */
export function fetchData(
	url: string,
	responseType: string,
	settings: FetchSettings = {},
): Promise<any> {
	// `fetch()` can't load `file:` URLs in several WebView contexts — notably a
	// Cordova/Capacitor APK on Android, where the app is served from `file://`
	// and `fetch()` rejects with a network error. Route those through XHR, which
	// supports the `file:` scheme and returns a `Response`-shaped object so the
	// response handling below is shared verbatim between both transports.
	// `data:` URIs are decoded locally: no request, so no CSP `connect-src`
	// check. Checked first, as a `file:` document would otherwise route them
	// to XHR.
	const request: Promise<FetchedResponse> = url.startsWith("data:")
		? decodeDataURI(url)
		: isFileProtocol(url)
			? fetchDataXHR(url, responseType, settings)
			: fetch(url, {
					method: "GET",
					// internally nocache is a string with a generated random number
					cache: settings.nocache === "" ? "no-cache" : "reload",
					// the page's own origin gets its cookies and HTTP auth, as
					// every browser request does by default; `withCredentials`
					// (or `crossOrigin: "use-credentials"`, as on an <img>)
					// sends them to other origins too
					credentials:
						settings.withCredentials === true ||
						settings.crossOrigin === "use-credentials"
							? "include"
							: "same-origin",
					// Always CORS, whatever `crossOrigin` says: the loader reads
					// every response, and only a CORS response can be read. A
					// "no-cors" request to another origin came back opaque (status
					// 0, an empty body) and was taken for a success, so the asset
					// broke later, as an empty image or a JSON parse error. Now it
					// loads when its server allows it, and fails here when not.
					// Same-origin requests are the same in either mode.
					mode: "cors",
				}).catch((error: unknown) => {
					// fetch only says "Failed to fetch": say what and why
					throw new Error(
						`Failed to load "${url}" (${(error as Error).message}). An asset on another origin loads only if its server allows it, with an Access-Control-Allow-Origin header, and Access-Control-Allow-Credentials when credentials are sent (withCredentials)`,
						{ cause: error },
					);
				});

	return request.then((response) => {
		// the `file:` and `data:` transports set `ok` themselves (a `file:`
		// read reports status 0); a fetch is never opaque, being made in CORS
		// mode, so any other status 0 is not a success either
		if (!response.ok) {
			throw new Error(
				`Network response was not ok: ${response.status} ${response.statusText}`,
			);
		}

		switch (responseType) {
			case "json":
				return response.json();
			case "text":
				return response.text();
			case "blob":
				return response.blob();
			case "arrayBuffer":
				return response.arrayBuffer();
			default:
				throw new Error(`Invalid response type: ${responseType}`);
		}
	});
}
