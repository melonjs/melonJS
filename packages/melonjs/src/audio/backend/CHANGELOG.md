# Audio backend changelog

The audio backend is vendored, not a dependency. It tracks its own version here,
separate from the engine's, so its history stays legible.

## Attribution

A customized derivative of howler.js, not the upstream library — renamed,
restructured, corrected and extended as recorded below. Upstream's last release
was 2.2.4 in September 2023.

The original is used under the MIT license; see `LICENSE` in this directory for
the full notice.

## [3.1.0] - _unreleased_

### Fixed
- An HTML5 voice whose element was paused from outside (iOS giving way to a
  video, a media key) was not told: `playing()` stayed true, `play()` could not
  resume it, and its end timer later reported an `end`. The element's `pause`
  event now pauses the voice, and sends `pause`. Only when the element is still
  paused and short of its end: it sends the same event at its natural end, and
  a moment after a `pause()` of ours, when the voice may already play again.
  Paused while its start is pending, it is paused and not a failed start.
  Started again from outside, the voice plays again, with its end timer and its
  loop, and sends `play`; one already stopped or over is silenced. Upstream
  goldfire/howler.js#1750
- Each `play()` of an HTML5 voice added an `ended` listener that a `pause()`
  did not remove: a voice sent one `end` per resume, and an element given back
  to the pool still ended the unloaded voice. `_clearTimer` removes it
- The end timer's second look, 100 ms later when it ran before the element was
  done, could not be cancelled: a voice paused meanwhile ended
- An HTML5 start is deferred a tick (goldfire/howler.js#1761): a `pause()`,
  `stop()` or `seek()` made in between was lost, a second `play()` took the same
  voice, and an unloaded voice still started. The first two and `unload()` now
  cancel it
- The position of a Web Audio loop started over from 0 each time its end timer
  ran, which is always a little late, while the buffer looped on time: `seek()`,
  the `end` events and where a `pause()` resumes fell behind what was heard,
  further at each pass, and by up to a whole pass after a busy page. The timer
  now takes the position from the audio clock, which it leaves alone when it
  runs before the clock is there or while the clock is stopped. Upstream
  goldfire/howler.js#1787 (which corrects a late timer only)
- `rate(0)` ended a sound at once: its end timer was given an infinite delay,
  which a browser takes for none
- `resumeerror` had no listener list, so sending it threw a `TypeError` from
  inside the handler of the refusal, and `on("resumeerror")` threw too
- The answer to a `resume()` or a `suspend()` asked of a context `unload()` has
  since replaced was taken for the new one's. Closing a context refuses every
  resume waiting on it: the new one was marked suspended, with a warning for
  each
- An HTML5 start refused by the autoplay policy was marked ended and never
  tried again, while a Web Audio voice played at the same moment waited for its
  context and started on the first gesture. It now waits, paused, for the
  player's next gesture and starts inside it (`AudioEngine#_onNextGesture`,
  whose listeners stay after the unlock's are gone). A `stop()`, `pause()`,
  new `play()` of that voice, or `unload()` before the gesture cancels the
  wait, so a voice stopped before it does not start on it. Upstream
  goldfire/howler.js#1781
- `playerror` fired twice for one refused HTML5 start, for the same voice: once
  from the promise's rejection and again from the element still paused right
  after the call. The rejection reports it, once; the paused element only
  reports for a `play()` that returns no promise. Upstream
  goldfire/howler.js#1782
- A failed HTML5 start kept the end timer set when the element first said it
  was playing, which later reported an `end` for a voice that never played
- A call queued while an HTML5 start was pending (`pause()`, `stop()`, any call
  made right after `play()`) was never run: the `play` event only takes a
  queued play off the queue, so a voice paused at once played on. The
  confirmed start now runs the queue, as the Web Audio path does
- `off(event, undefined, id)` removed only the FIRST listener registered for
  that id and left the rest attached. It is how a stopped voice clears its own
  callbacks, and ids are reused by the next voice to take the slot, so every
  extra listener outlived its sound and then fired against an unrelated one. A
  named function still removes exactly one registration, and listeners
  registered without an id are untouched. Upstream goldfire/howler.js#1780
- Plugin hooks collided: the sound-level and voice-level create hooks shared one
  name, and the spatial plugin registered that key twice in the same object, so
  the second silently replaced the first and one of the two never ran. Split into
  `onSoundCreate` and `onVoiceCreate`
- `pos()`, `orientation()` and `stereo()` lost their group-level read path in the
  3.0 rewrite: called with no arguments they returned the sound itself rather than
  the value, and a set with no instance id never recorded the value on the group,
  so a set could not be read back. Restored to match 2.2.4
- The audio context was never created before a spatial call, so `pos()` on a sound
  that had not played yet returned early and silently discarded the value. 2.2.4
  created the context during init
- `loop(loop, id)` was unreachable through the types: the implementation read an
  instance id but the overloads only declared `loop(loop)`
- Unregistering the spatial plugin threw before it cleaned anything up — the
  per-voice loop declared `const sound = sound._sounds[j]`, shadowing the variable
  it read from
- `pannerAttr(id)` with a single numeric argument reads that instance's attributes
  in 2.2.4; the declaration only admitted an options object
- The spatial getters are typed to admit `null`. `_pos` and `_stereo` are null
  until first set, which callers must handle

### Fixed — carried from unmerged upstream pull requests

Upstream's last release was 2.2.4 in September 2023; these sat open against it.

- Panner attributes were shared by reference between a group and its instances,
  so changing one sound's settings rewrote the group's and leaked into every
  sound created afterwards ([#1758](https://github.com/goldfire/howler.js/pull/1758))
- iOS: `play()` issued immediately after `pause()` raced the audio node, which
  paused again right after starting ([#1761](https://github.com/goldfire/howler.js/pull/1761))
- The audio context's `resume()` can reject — a disconnected or busy output
  raises `InvalidStateError`. Unhandled, the engine stayed wedged in "suspended"
  ([#1764](https://github.com/goldfire/howler.js/pull/1764))
- A looping sound reported a position past its loop end when the JavaScript end
  timer fired after the buffer had already restarted
  ([#1776](https://github.com/goldfire/howler.js/pull/1776))
- iOS reports the context as "suspended" rather than "interrupted" after an
  output device change, so unplugging headphones left playback dead
  ([#1551](https://github.com/goldfire/howler.js/pull/1551))
- Low-end iOS devices could be left with a null context by the mobile unload
  path, and creating the scratch buffer immediately after threw
  ([#1363](https://github.com/goldfire/howler.js/pull/1363))
- A `stop()` queued while the sound was still loading dropped its `internal`
  flag, so the replay emitted events the caller had suppressed
  ([#1648](https://github.com/goldfire/howler.js/pull/1648))
- A backgrounded tab could leave the context stopped with no further user
  gesture coming to restart it
  ([#1770](https://github.com/goldfire/howler.js/pull/1770)). Reworked
  rather than carried as written: the upstream watch was registered inside
  the scratch source's `onended`, which a context that is not running never
  fires, so it only existed once the context had already proved it could run;
  it was bound to whichever context existed at unlock time, while the
  sample-rate path replaces the boot context; it resumed on every non-running
  `statechange`, cancelling the engine's own 30-second idle suspension in the
  same tick; and it called `ctx.resume()` directly, which restarts the
  hardware but leaves `state` behind and sends no "resume" to the voices
  waiting under `_playLock`. The watch is now attached when a context is
  created, follows the live context, acts only when the engine believes it is
  running, and goes through `_autoResume`. The tab becoming visible and the
  next gesture retry it
- The unlock completed only from the scratch source's `onended`. A one-sample
  buffer in a context that stays suspended never ends, so a refused gesture
  left the engine half-unlocked for good: listeners attached, no "unlock"
  event ever sent. A resolved `resume()` now completes it too
- An idle suspension the browser never acknowledged wedged the engine. The
  thirty-second idle timer moves the engine to "suspending" and waits for
  `ctx.suspend()` to settle before anything can resume; a resume asked for
  meanwhile only raised a flag for that settlement to act on. WebKit parks a
  suspend requested outside a user gesture, on a context the page was never
  allowed to start, until the context next actually suspends, and an engine
  waiting on that promise never asks for one again. Thirty idle seconds on a
  freshly loaded page, then the first click: the unlock's scratch resume
  started the hardware, so a generated tone was heard, while every loaded
  clip parked under `_playLock` for the life of the page. A resume requested
  while "suspending" is issued at once; the context orders it after the
  suspend, and the bookkeeping follows the resume's own answer

### Changed
- `loaderror`, `playerror` and `resumeerror` carry the browser's error as a
  third argument: the element's `MediaError`, the rejection of `play()` or
  `resume()`, the decode's `EncodingError`, or a `NotSupportedError` for no
  codec or no audio. `failureOf()` in `errors.ts` reads it (blocked,
  interrupted, unsupported, decode, network), so a listener decides from the
  cause rather than a message. An element's `loaderror` message describes its
  error instead of giving its bare code
- The engine no longer owns the audio context's lifetime. Creating it, watching
  it and deciding when a stop should be reverted moved OUT of the fork, to
  melonJS's own `../context.ts`, which both this engine and the procedural
  generators now go through; the engine keeps only what needs its own
  bookkeeping, `_autoResume` and `_autoSuspend`, and answers two questions for
  the owner. Worth knowing before applying anything upstream that touches
  `ctx`, since upstream has no such split

### Removed
- The plugin registry. Upstream shipped spatial audio as an opt-in plugin behind
  a `PluginManager`, hook interfaces and a module-level singleton registry — for
  exactly one plugin that is always installed. Spatial is now installed directly
  by the engine, sound and voice constructors. This also removes a whole class of
  bug: the duplicate-hook-key defect fixed above was only possible because two
  hooks were registered into one object literal, and the registry's global state
  had to be worked around in tests
- CocoonJS support. `NavigatorWithCocoonJS` was an empty interface extending
  `Navigator`; the product was discontinued around 2017
- The bundled user-agent parser. It duplicated melonJS's own `system/platform`
  module, less well — its iOS check missed iPadOS 13+, which reports the desktop
  Mac user agent, while `platform.iOS` feature-detects that case. Only one of its
  eight exports was still reachable after the iOS 8 removal above; the Apple
  vendor check it provided now lives in `system/platform` as `appleVendor`, with
  an `isAppleVendorNav` test seam matching the existing `isIPadOnMacUA` pattern
- The iOS 8-and-below fallback that disabled Web Audio. iOS 9 shipped in 2015 and
  melonJS 20 requires WebGL 2 or WebGPU, which no such device provides

### Changed
- Audio context creation is idempotent and belongs to the engine. It was a free
  function under `helpers/` that reached back into the singleton and had no
  internal guard, so calling it with a context already live built a second one
  and leaked the first — six call sites each carried their own `if (!ctx)` check
  to prevent that. It is now `AudioEngine.ensureContext()`, which returns the
  existing context, and the duplicated guards are gone
- Flattened the `helpers/` directory. Its barrel had no consumers at all, the
  context helper moved onto the engine, and the remaining loader is a module in
  its own right rather than a helper — it now sits beside the rest as
  `loader.ts`
- Dropped `index.ts`. It was the package entry point of a library that is no
  longer a package: the engine imports the two symbols it needs straight from
  `core.ts`, and half of what the barrel re-exported was reachable from nowhere.
  The MIT notice it carried now lives in `LICENSE`, where a refactor cannot
  quietly delete it
- Audio is fetched through the engine's shared transport, so it picks up the
  `file:` fallback — `fetch()` cannot read that scheme in a Cordova or Capacitor
  WebView — along with the cache, credentials and cross-origin handling every
  other asset type already had. `setAudioFetcher` overrides it for a custom
  transport or a test, but the default is a working implementation rather than a
  stub that must be installed: a rejection here is not reported as an error, it
  switches the clip to a streaming HTML5 element, so a missed wiring would have
  degraded every network clip silently instead of failing loudly
- The transport helper moved out of `loader/parsers/` to `utils/`. It is engine
  transport, not loader policy, and its placement was the only reason the audio
  module had to import the loader at all
- The switch to streaming on a failed fetch is a named function rather than an
  inline `catch` body, so it reads as the policy response it is — distinct from
  a decode failure, which reports `loaderror`
- Renamed `loader.ts` to `buffer.ts`. It sat next to the engine's own `loader/`
  under a name that described neither what it did nor which layer it belonged to
- Uses `globalThis` rather than `window`, matching the rest of the engine. Several
  of these were unguarded — `window.AudioContext` raises a `ReferenceError` where
  `window` does not exist rather than evaluating to undefined, so the backend
  would have thrown in Node the moment audio was touched
- Renamed to melonJS conventions: `Howl` → `Sound`, the per-instance `Sound` →
  `Voice`, `HowlerGlobal` → `AudioEngine`, `SpatialHowl` → `SpatialSound`
- The spatial plugin is registered on construction and the singleton is typed
  `SpatialAudioEngine`. Upstream ships spatial as opt-in; melonJS exposes
  `audio.position()` / `orientation()` / `stereo()` as public API, so callers
  never register it or cast for it
- `arguments` replaced with rest parameters, preserving the arity dispatch both
  depend on
- Typed the engine augmentation's read paths, which the 3.0 baseline declared as
  returning only the engine while the implementation also returned the value

## [3.0.0] - _2025-11-23_

The TypeScript and ESM rewrite of howler.js 2.2.4, by @eatsjobs
([goldfire/howler.js#1769](https://github.com/goldfire/howler.js/pull/1769)),
unmerged upstream. Vendored as the starting point for this backend.
