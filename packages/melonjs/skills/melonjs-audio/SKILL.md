---
name: melonjs-audio
description: "Use this skill for sound and music in melonJS — loading audio, playing effects, background tracks, audio sprites, volume, music and effects sliders, muting, spatial audio, procedural tone/noise generation, and effects such as reverb or a compressor on the whole mix. Covers the mandatory audio.init format list, the directory-not-file src convention, playTrack versus play, the fixed listener and pixel-scale distances of positional sound, and browser autoplay unlocking. Triggers on: audio, sound, audio.init, audio.play, playTrack, stopTrack, audio.load, sfx, music, volume, mute, pauseAll, resumeAll, fade, rate, pitch, sprite audio, stereo, panner, position, listener, refDistance, reverb, echo, delay, compressor, distortion, filter, audio effect, audio.tone, audio.noise, sustain, release, alarm, pitchVariation, getAudioContext, getMasterGain, getBackend, hasAudio, hasFormat, autoplay, no sound, sound stopped working, context suspended, silent after idle, clips silent but tones play."
license: MIT
---

# Audio

## Two setup rules

```js
import { audio, loader } from "melonjs";

audio.init("mp3,ogg");                      // 1. BEFORE preloading any audio

await loader.preload([
    { name: "cling", type: "audio", src: "data/sfx/" },   // 2. a PREFIX, not a file
]);
```

1. **`audio.init(format)` must run before any audio asset is preloaded**, and
   lists the formats you actually ship. Preloading first fails the preload:
   `await loader.preload(...)` rejects with the loader's `Failed loading
   resource <src>`, which hides the real reason, `target audio extension(s)
   should be set through me.audio.init() before calling the preloader.`
   (thrown as it is by `audio.load()` called directly). It returns `false`
   when no audio backend is available, so it is worth checking. The format
   list defaults to `"mp3"`.
2. **`src` is a prefix, not a file.** The loader appends the asset `name` plus
   the first configured extension the browser says it plays — so
   `data/sfx/` + `cling` + `mp3` → `data/sfx/cling.mp3`. Passing a full filename
   gives you a 404. A `data:audio/...` URL is the one exception: it is used
   verbatim, prefix and extension skipped.

`audio.hasAudio()` says whether the browser can play audio at all, and
`audio.hasFormat("ogg")` whether it can play one codec — useful for choosing
the `init` list or hiding a sound toggle on a device with no audio.
`audio.getBackend()` says how the sounds are played: `"webaudio"` (an
`AudioContext`), `"html5"` (`<audio>` elements, the fallback where the browser
refuses a context: no `tone`, `noise`, effects or master gain there), or
`"none"`. It never creates the context, which `getAudioContext()` does.

Order matters — melonJS takes the first listed format the browser says it
plays, so put the preferred one first. Two formats (`"webm,mp3"` or
`"mp3,ogg"`) is the usual belt-and-braces for codec coverage. **It covers the
codec, not the file**: ship every clip in every format listed, since one that
is missing or does not decode fails, and the next format is not tried. An
`.m4a` is the usual surprise: it holds AAC, or Apple Lossless (ALAC), which
Chrome does not decode though `hasFormat("m4a")` is `true`. Export AAC. Accepted tokens: `mp3`, `mpeg`, `opus`,
`ogg`, `oga`, `wav`, `aac`, `caf`, `m4a`, `m4b`, `mp4`, `weba`, `webm`, `dolby`,
`flac`.

## Effects versus music

```js
audio.play("cling");                    // fire and forget
audio.play("cling", false, null, 0.5);  // loop, onend, volume
const id = audio.play("engine", true);  // looping; keep the id to stop it

audio.playTrack("theme");               // background music
audio.stopTrack();
```

For a sound that plays often and has several takes, use `playRandom`: it never
plays the same take twice in a row, and the others are equally likely.

```js
const STEPS = ["step0", "step1", "step2", "step3"];   // keep the array

audio.playRandom(STEPS, { volume: 0.3 });             // same options as play()
```

The last take is remembered for the array itself, so a list written in the call
(`playRandom(["a", "b"])`) can repeat. Give two characters that share the same
clips a copy each.

With one take only, `pitchVariation` (20.27) keeps it from sounding like a
machine: `audio.play("coin", { pitchVariation: 0.1 })` plays it up to 10%
higher or lower each time, around its `rate`. It works with `playRandom` too.

Use **`playTrack`** for music, not `play`. `playTrack(name, volume?)` (or
`playTrack(name, { volume, sprite })`, to loop one region of the clip) always
loops, and it records the name as the current track — which is what
`app.pauseOnBlur` / `resumeOnFocus` / `stopOnBlur` act on, via
`state.pause(true)` → `pauseTrack()`. `stopTrack()`, `pauseTrack()`,
`resumeTrack()` and `getCurrentTrack()` all read that same single slot, so there
is only ever one current *track name*.

`playTrack` on a track that is paused restarts it. `pauseTrack` and
`resumeTrack` act on the track alone, so effects played from the same file (an
audio sprite holding both) keep going, and `resumeTrack` on a track that is
playing does nothing.

**`playTrack` stops the track it replaces** (20.9.0 and later; before that it
only assigned the slot, and the previous bed kept looping underneath where
`stopTrack()` could no longer reach it). So a scene just states its own music
and nothing cancels anything:

```js
class PlayScreen extends Stage {
    onResetEvent() { audio.playTrack("battle", 0.6); }
}
```

Calling it with the track already playing **restarts** it, the same as `play()`
on any other clip. A scene that wants the bed to carry on across a screen
change should not call it again, rather than rely on it doing nothing.

`stopTrack()` is for where nothing follows: a scene whose successor has no
music of its own, or a game going quiet. `state.change` destroys the outgoing
stage **before** it resets the incoming one, so a `stopTrack()` in
`onDestroyEvent` and a `playTrack()` in the next `onResetEvent` are in that
order and never cancel each other.

To end a track on an event rather than on a screen change, say a run ending
while the player stays on the same screen, `audio.fade(name, from, 0, ms)`
takes it down gently. A fade to zero is silence, not a stop, so the voice is
still live until something stops it or replaces it.

Every per-clip function throws `audio clip <name> does not exist` if the clip was
never loaded, and `play` additionally throws when a named sprite region is
missing.

## Audio sprites

One file carrying many effects, with named regions in milliseconds:

```js
await loader.preload([{
    name: "sfx", type: "audio", src: "data/sfx/",
    sprite: { jump: [0, 450], hit: [2000, 250], music: [4000, 12000, true] },
}]);

audio.play("sfx", { sprite: "jump" });
```

### A loop with no gap

An MP3 encoder pads the end of its file. Chrome and Firefox trim the padding when
they decode it, Safari keeps it, so a looping MP3 has a short silence at every
loop there (27 ms on a 12 s clip at 22 kHz, measured). Declare a region of the
loop's exact length and loop on that: the voice never reaches the padding.

```js
await loader.preload([{
    name: "ambience", type: "audio", src: "data/sfx/",
    sprite: { loop: [0, 12000] },
}]);
audio.playTrack("ambience", { sprite: "loop", volume: 0.6 });
// or, as a plain clip: audio.play("ambience", { sprite: "loop", loop: true })
```

Ogg Vorbis carries no such padding.

The optional third element marks a region as looping: it loops unless `play()` is
told `loop: false` (before 20.11 it only looped when `loop: true` was passed as
well). `play()`'s second argument
takes either the original `loop` boolean or a `PlayOptions` object
(`sprite`, `loop`, `onend`, `volume`, `rate`, plus the spatial `follow`, `at` and
`stopWithTarget`) — both forms work. Object fields win over the positional
`onend` / `volume` arguments when both are supplied.

## Clip state

```js
audio.duration("theme");        // seconds — 0 while still loading
audio.duration("sfx", id);      // duration of the region THAT instance plays
audio.playing("theme");         // is anything playing?
audio.playing("theme", id);     // is that instance playing?
audio.state("theme");           // "unloaded" | "loading" | "loaded"
```

`stop()`, `pause()` and `resume()` take an optional instance `id` too; omit it
and the whole group is affected. `audio.stop()` with no arguments at all stops
every sound. `audio.seek(name)` reads the position, `audio.seek(name, s, id?)`
writes it; `audio.rate(name, r, id?)` changes speed and pitch together
(`0.5`..`4.0`, `1` is normal), `audio.volume(name, v, id?)` how loud it is
(`0`..`1`, 20.24), and `audio.fade(name, from, to, ms, id?)` ramps the volume
over milliseconds. An engine is one loop, driven by both every frame:

```js
const engine = audio.play("engine", { loop: true, volume: 0 });
// in update()
audio.volume("engine", speed / topSpeed, engine);
audio.rate("engine", 0.6 + speed / topSpeed, engine);
```

## Volume and muting

```js
audio.setVolume(0.5);           // global, 0..1
audio.getVolume();              // read it back
audio.mute("cling");            // one clip  — mute(name, id?, shouldMute = true)
audio.unmute("cling");
audio.muteAll();                // everything (audio.disable() is an alias)
audio.unmuteAll();              // (audio.enable() is an alias)
audio.muted();                  // global mute state
```

`setVolume` is a master level over everything; the `volume` given to a `play`
or `playTrack` is that sound's own level, 1 when left out, and what is heard is
the product of the two.

**An options screen has a slider for the music and one for the effects**
(20.27). Both are `setVolume` with a second argument, and the global volume
scales them on top:

```js
audio.setVolume(0.3, "music");      // what playTrack() plays
audio.setVolume(0.5, "effects");    // everything else, tone() and noise() included
audio.getVolume("music");           // 0.3
```

They apply to what is already playing, streamed music included. The music is
what `playTrack` plays and nothing else, so an ambience started with `play()`
follows the effects. The engine does not remember them from one visit to the
next: keep them with `save`, and set them when the game starts. Before 20.27,
a music slider set the track's own level (`audio.volume(name, v)`), and there
was none for the effects.

`audio.unload(name)` / `audio.unloadAll()` free the decoded buffers; `unload`
also clears the current-track pointer if it named that clip.

### Pausing the game's sounds

`state.pause()` stops the game, not its sounds: an engine hums on, and
`state.pause(true)` pauses the music track alone. `pauseAll()` (20.24) pauses
everything that is playing, and `resumeAll()` goes on with that, each voice
from where it was:

```js
state.pause();
audio.pauseAll();
// ...
audio.resumeAll();
state.resume();
```

What was paused before stays paused, and so does what is paused by name
meanwhile (`pause(name)`, or `pauseTrack()` from the menu's "music off"). What
is played afterwards is heard, so the menu keeps its clicks. A `tone` or a
`noise` already started plays to its end, and one with no end
(`duration: Infinity`) is paused and resumed with the rest. `muteAll()` is the other way: the sounds play on, unheard.

### Losing focus mutes everything

When the window loses focus the engine mutes all audio, and unmutes it on
focus. That covers sound effects, procedural `tone` / `noise` and the mixer
effects, not just the music track that `state.pause()` pauses. Set
`app.pauseOnBlur = false` (with `stopOnBlur` left at its `false` default) if a
clip has to keep playing in the background. It is a property of the
application, not a constructor setting: `new Application(w, h, { pauseOnBlur:
false })` does nothing.

## Spatial audio

```js
audio.position("engine", x, y, z);
audio.orientation("engine", x, y, z);
audio.stereo("engine", -1);     // -1 left … 1 right
audio.panner("engine", { coneInnerAngle: 90, /* … */ });
```

`position(name, x, y = 0, z = -0.5, id?)` and
`orientation(name, x, y, z, id?)` both default `id` to "the whole group".
Called with just the clip name, each of the four returns the current value —
`stereo` gives `0` and `position` gives `[0, 0, 0]` before they have ever been
set.

### Let the engine place the sound: `follow` and `at`

The shortest path to positional audio is a play option. Both take **world
pixels**, the same numbers as `pos.x` / `pos.y`, and the engine converts to
audio space for you:

```js
// tracks the renderable every frame, and stops when it is destroyed
audio.play("ufo", { follow: this, stopWithTarget: true });

// pinned to a fixed world point
audio.play("portal", { at: { x: 1200, y: 480 } });
```

`follow` and `at` are mutually exclusive: passing both throws, rather than
quietly picking one. `follow` re-reads the target's **absolute** position each
frame, so a renderable nested in a moving container is placed correctly. That
position is where its `anchorPoint` sits: the center of a `Renderable` or a
`Sprite`, but the **top-left corner** of an `Entity` or an object loaded from
Tiled, whose anchor is `(0, 0)`, so a large one (a boss) sounds from up and to
the left of where it looks to be. `stopWithTarget` is what you want for a sound
that belongs to an entity: without it a looping clip on a destroyed renderable
keeps playing from wherever it last was. It also counts a pooled renderable
going back to its pool, which can lend it out again before the next frame.
`audio.unfollow(id)` detaches a sound and leaves it playing where it is.

### Move the listener, don't do the subtraction yourself

```js
audio.setListener(player);                  // tracked every frame
audio.listener(x, y, z);                    // or place it by hand
audio.listener();                           // → [x, y, z] in world pixels
audio.listenerOrientation(fx, fy, fz, ux, uy, uz);
audio.setListener(null);                    // stop tracking
```

With a listener in the world, source positions are **absolute world
coordinates**, not offsets. The older idiom — passing `source.pos.x -
player.pos.x` every frame with the ear stuck at the origin — still works, but
only if you leave the listener at `(0, 0, 0)`; mixing the two double-counts the
player's position.

`setListener` places the ear at the target's absolute position after the world
updates. A plain renderable contributes position only, so a side-scroller keeps
the default "facing into the screen" and gets left-right panning plus distance
falloff from the one call. A `Camera2d` (`audio.setListener(app.viewport)` in a
2D game) is heard from the **center of its view**, its `worldView`, zoom and
offset included, not from its `pos`, the view's top-left corner (before 20.12
it was the corner, and everything panned right), and turns with its `roll`
(20.24), so left and right are those of the screen. Following stops on its own
when the target is destroyed, which a stage that owns its camera does on every
state change.

A `Camera3d` target also contributes its **orientation**, taken from its own
basis, so turning the camera swings the stereo image with it. That is the whole
of what a posed 3D scene needs:

```js
audio.setListener(app.viewport);                 // in a 3D scene this is a Camera3d
audio.play("drone", { follow: saucer });         // scene coordinates, directly
```

**Y is down.** Every one of these calls takes and returns melonJS world
coordinates, where y grows downward; the Y-up flip Web Audio wants happens
inside the engine. Pass `pos.y` as it is.

### The defaults are tuned for pixels

`audio.setSpatialDefaults()` / `getSpatialDefaults()` set the panner attributes
a sound placed through `follow` or `at` starts from, and the shipped values
assume a 2D game measured in pixels:

| attribute | default |
|---|---|
| `refDistance` | `240` |
| `maxDistance` | `10000` |
| `panningModel` | `"equalpower"` |
| `distanceModel` | `"inverse"` |

With those, a placed sound is at full volume out to 240 px and then halves
each time the distance doubles: about half at 480, a quarter at 960, roughly
an eighth at 2000. `maxDistance` is where it stops getting quieter.

**They apply to placed sounds only.** A plain `audio.play()` followed by a
bare `audio.position()` keeps WebAudio's own defaults, where `refDistance` is
`1` METRE and a source 100 px out is already near silent. That path is
unchanged, which is what keeps old code working.

Widen or tighten the field once, globally:

```js
audio.setSpatialDefaults({ refDistance: 400, maxDistance: 20000 });
```

`audio.panner(name, attrs, id?)` still overrides per clip or per voice, and it
merges over the current values rather than replacing them, so writing one field
no longer resets the rest. Called without an `id` it writes the **group**
defaults, which is what a clip-wide tuning call looks like.

For a 3D scene where front-to-back matters, `panningModel: "HRTF"` is worth the
cost; for a 2D one it mostly muddies the stereo image.

### `stereo` and `position`: last writer wins

Both drive the same per-instance panner node, and the engine swaps the node to
match whichever you called **last**: `stereo()` after `position()` gives you
plain left-right panning, and `position()` after `stereo()` gives you 3D
falloff. Neither silently does nothing any more, and the order you call them in
no longer matters.

Still pick one per voice and stay with it. A 2D game usually wants `stereo()`
alone; reach for `position()` (or `follow` / `at`) when distance falloff
matters.

**Spatial audio is WebAudio-only.** On a clip loaded with `stream: true` (or
`html5: true`, or `preload: false`) `stereo` / `position` / `orientation` return early and do
nothing — which is exactly the case for the long music tracks people reach for
first. `follow` and `at` are equally inert on a streamed clip.

## Procedural sound

For beeps, blips and noise without shipping files. Both take **one options
object**, and `duration` (in seconds) is required:

```js
audio.tone({ freq: 440, duration: 0.2, gain: 0.3, pan: -0.5 });
audio.tone({ freq: [440, 660, 880], duration: 0.4 });   // layered partials
audio.noise({ duration: 0.5, filter: { type: "lowpass", frequency: 800 } });
```

`tone` also takes `wave` (default `"sine"`) and `pitchSlide` (`1`). `noise` takes
`type` (`"white"` | `"pink"` | `"brown"`, default `"white"`). Both take `gain`
(`0.1`), `attack` (`0.005`), `pan`, `filter` and `filterSweep` (on `tone` since
20.27: a `"lowpass"` softens a `"square"` or a `"sawtooth"`), and
`pitchVariation` (20.27), which moves the pitch of a tone, or the `filter` of a
noise, by up to that much from one call to the next.

### Hold a sound, and stop it (20.27)

By default a sound fades from its attack to its end, as a bell does. `sustain`
holds it instead, at that part of `gain`: it gets there over `decay`, and fades
out over the `release` its `duration` ends with.

```js
// a note held at 60%
audio.tone({ freq: 440, duration: 0.5, sustain: 0.6, decay: 0.1, release: 0.15 });
```

`tone` and `noise` return the sound, with `stop()` and `playing`.
`duration: Infinity` holds it until it is stopped, for an alarm, a motor or the
wind. `stop()` fades it out over `release`, so there is no click:

```js
onActivateEvent() {
    this.rain = audio.noise({
        duration: Infinity, attack: 2, release: 2,
        filter: { type: "highpass", frequency: 2500 },
    });
}
onDeactivateEvent() {
    this.rain.stop();       // or it rains on in the next scene
}
```

A sound with no end belongs to nobody: stop it when what makes it leaves.
`audio.stop()` with no name stops them all. `pitchSlide` and `filterSweep` need
a `duration` to run over, so they do nothing on it.

### Sequencing: `delay`, not `setTimeout`

Both take `delay` — seconds before the sound starts, scheduled on the **audio
clock**. That is what builds a multi-part sound: a stinger's second note, an
explosion's double-tap.

```js
audio.tone({ freq: 392, duration: 0.12 });
audio.tone({ freq: 587, duration: 0.18, delay: 0.11 });
audio.tone({ freq: [784, 1176], duration: 0.75, delay: 0.23 });
```

Do not reach for `setTimeout` here. A timer fires on the main thread, so a busy
frame slips the note late and the sequence audibly loses time — the fault is
easy to blame on the sound design rather than the scheduling. `delay` is
sample-accurate because the whole envelope is scheduled up front.

Both are **silent no-ops** when there is no WebAudio context — they bail on
`getAudioContext() === null` rather than throwing. Neither needs the clip to be
loaded; neither goes through the file-playback path at all.

`audio.getAudioContext()` and `audio.getMasterGain()` are the escape hatches for
custom Web Audio work; both return `null` when audio is unavailable, so guard.
Connect a custom graph to the master gain rather than `ctx.destination` if you
want it to respect `setVolume` / `muteAll`.

## Effects on all game audio: reverb, echo, compressor

There is no built-in reverb, delay, distortion or compressor, and no per-clip
filter on file playback. There does not need to be one for the common case:
every buffered clip and every `tone` / `noise` passes through the master gain
on its way to the speakers, so an effect inserted **after** it applies to the
whole mix.

```js
const ctx = audio.getAudioContext();   // creates the context if needed
const master = audio.getMasterGain();
if (ctx && master) {                   // null when audio is unavailable
    const comp = ctx.createDynamicsCompressor();
    master.disconnect();               // master -> speakers becomes
    master.connect(comp);              // master -> compressor -> speakers
    comp.connect(ctx.destination);
}
```

Any Web Audio node or chain works the same way: a `ConvolverNode` with an
impulse response for reverb, a `DelayNode` with a feedback gain for echo, a
`BiquadFilterNode` for an underwater low-pass, a `WaveShaperNode` for
distortion. Do it once, at startup; the master gain lives as long as the
context.

- **`setVolume` / `muteAll` still work**, because they act on the master gain,
  which is now upstream of the effect.
- **Streamed clips are not affected.** A `stream: true` (`html5: true`) clip
  plays through an `<audio>` element and never reaches the master gain — which
  is usually the music. Preload the music buffered if it must go through the
  effect.
- **It is all or nothing.** The per-instance nodes are not public, so an effect
  on one clip only (muffling one sound behind a wall) is not possible through
  this route; `noise` has its own `filter` for generated sounds.
- To remove it, reverse the wiring: `master.disconnect(); master.connect(ctx.destination);`.

## Autoplay: sound is silent until the first gesture

Browsers create the audio context in the `suspended` state and keep it there
until a user interaction. Nothing errors — audio simply does not play, which
reads as a bug. melonJS installs one-shot `touchstart` / `touchend` / `click` /
`keydown` unlock listeners on `document`, so the first real gesture anywhere
unlocks it and fires the clip's `on.unlock` callback. Design for it: start music
on the first click or key press, not on load. The usual way to guarantee one is
a gate screen — a splash, a "press any key", or a health/photosensitivity notice
— whose dismissal *is* the gesture, so the menu behind it can start its music
unconditionally. Note the unlock listens for `keydown` too, so a keyboard-only
player is covered.

A streamed clip (`stream: true`, `preload: false`) waits the same way, although
the browser refuses its `<audio>` element rather than holding a context:
played before the first gesture, it starts on it. A `stopTrack()` or `pause()`
before that gesture is kept, so it does not start then. Before 20.21 the
refused start was dropped, and the music stayed silent after the click.

Where there is no DOM (nx.js on the Nintendo Switch, see `melonjs-platforms`)
there is no page to gesture at and no autoplay policy: audio unlocks as soon as
the engine has its context, and music can start on load. nx.js's Web Audio has
buffer sources, gain and stereo panning, but not the `PannerNode`,
`OscillatorNode` and `BiquadFilterNode` behind 3D `position()` / `panner()` and
`tone()` / `noise()`, nor the reverb, echo and compressor nodes: those throw
"Method not implemented" there.

### The context can stop again, long after it was unlocked

Unlocking is only the first half. A context that has been running can be
stopped later: melonJS suspends it itself after thirty idle seconds to save
power, and browsers stop it for their own reasons, a backgrounded tab among
them. Recovery is automatic and you do not have to write it: a user gesture
or the tab coming back to the front revives it, and a deliberate idle
suspension is left alone so the power saving still works.

**The symptom worth memorising**, because it points straight at the cause:
if `tone` and `noise` are audible while loaded clips are silent, the context
is healthy and the engine's playback state is wrong. The generators only need
a live context, where a clip goes through the engine's state machine and can
be parked waiting for a resume. It is never "the context died".

Both routes ask the same owner to resume, so hearing a tone tells you the
hardware is back; it tells you nothing about whether the clips waiting on the
engine's state have been let go.

That asymmetry was a real Safari-only bug: thirty idle seconds before the
first click left the engine waiting on a suspend the browser never confirmed,
so every clip queued for the life of the page while generated sound played
normally. Fixed in 20.9, and the lesson generalises: a clip that will not play
is a state question, not a hardware one.

A streamed clip can also be paused by the system itself: iOS does it when a
video with sound starts, and a media key does too. The clip is then paused like
any other: its `on.pause` runs, `playing()` is `false`, and `resume()` or
`resumeTrack()` goes on from there (as the engine's own does when the page gets
the focus back). When the system starts it again itself, after a call or with
the same key, its `on.play` runs. Otherwise it waits for the game: show a "play
music" button, or call `resumeTrack()` after the video.

Playback also starts **asynchronously**: `play()` returns an id while the
instance is still starting, so `playing()` can legitimately be `false` on the
very next line.

## Load-time options

```js
{ name: "sfx", type: "audio", src: "data/sfx/",
  sprite: { jump: [0, 450] },
  pool: 5,            // finished instances kept for reuse — NOT a concurrency cap
  rate: 1.0,          // initial playback rate, 0.5..4.0
  mute: false,
  loop: false,
  autoplay: false,
  preload: true,      // false: fetched on first play, then streamed; or "metadata"
  format: "mp3",      // explicit hint when the URL has no usable extension
  stream: true,       // long music: stream rather than decode into memory
  on: { play() {}, end() {}, stop() {}, unlock() {} },
}
```

`pool` (default `5`) is a **reuse cap on finished voices**, not a limit on
simultaneous playback: when the number of ended voices exceeds it, the surplus
are disconnected and dropped. Raise it for a clip triggered in rapid bursts, not
to allow more overlap.

Use `stream: true` for long music tracks — it plays through an HTML5 `<audio>`
element instead of decoding the whole file into memory. (`html5: true` is the
same switch under its backend name.) `on` accepts the full lifecycle set:
`play`, `pause`, `stop`, `end`, `fade`, `seek`, `rate`, `volume`, `mute`,
`unlock`.

**`preload: false` keeps a clip out of the preload.** Nothing is downloaded for
it until it is first played (`audio.play`, `audio.playTrack`, or `autoplay`).
That play fetches it and streams it, as `stream: true` does, so the sound starts
as soon as enough of the file has arrived, not once all of it has; a clip never
played is never downloaded. Use it for music a player may never reach (a boss
theme, the ending) to shorten the wait before the game starts.

- The loader reports such a clip done at once: `audio.state(name)` is
  `"unloaded"` until its first play, then `"loading"`, then `"loaded"`.
- It starts with the short delay of a stream on its first play. Keep a sound
  effect that must sound the instant it is triggered preloaded.
- Being streamed, it has the limits of `stream: true`: positional sound does
  not apply to it, and it ignores `withCredentials` (see below).
- Before 20.12.0 such a clip was never fetched at all, and stayed silent.

`stream: true` alone still fetches the clip during the preload; combine it with
`preload: false` to defer that too. `preload: "metadata"` only matters for a
streamed clip: the preload fetches just enough to know its duration.

Outside a preload, `audio.load(asset, onload?, onerror?)` takes the same
descriptor and loads one clip at runtime — for a level's sounds fetched when
the level starts. The loader calls the same function, so the same rules apply.

Re-preloading a manifest that already contains a loaded clip is a no-op —
`audio.unload(name)` first if you genuinely want to reload it.

**Credentials work as for every other asset type.** Buffered audio on the
game's own origin carries its cookies and HTTP auth with no option; a clip on
another origin behind a login needs `loader.setOptions({ withCredentials: true })`,
not an audio-specific option, and that server must allow credentials. Buffered
audio fetches through the shared loader path, so it behaves exactly as an image
or a JSON file does. A streamed clip (`stream: true`, or
`preload: false`) does not: it plays
through an `<audio>` element, which needs a `crossorigin` attribute rather than
fetch credentials. Preload a clip buffered if it sits behind a login.

**Failing clips and `setStopOnAudioError(false)`.** The default is to fail the
preload when a clip cannot be loaded after its retries: the error reaches the
loader, so `await loader.preload(...)` rejects and your `catch` runs, and the
reason is logged (`failed loading <name>: <reason>`). A file that is not audio,
or a format no codec here plays, is not retried: it would fail the same way.
A game that catches the error can go on: playing that clip is silent, and
loading it again (`loader.load(asset)`, or its bundle) fetches it again.
Turn the flag off and the engine mutes audio, warns
(`failed loading <name>: <reason>, disabling audio`) and lets the load *continue* — the
preload finishes and the game reaches the next scene without sound.

Before 20.4 both halves were broken: with the flag off it disabled audio and
failed the preload anyway, and a clip whose bytes arrived but would not decode
(a missing file served as HTML by an SPA rewrite, say) reported nothing at all
either way — blank screen, empty console.

## Symptom → cause

| symptom | cause |
|---|---|
| audio assets 404 | `src` given as a full filename instead of a directory prefix |
| `preload()` rejects with `Failed loading resource data/sfx/` (or `audio.load()` throws `target audio extension(s) should be set...`) | `audio.init()` not called before preloading |
| `audio clip X does not exist` | the clip was never preloaded, or the name is mis-cased — every per-clip call throws this |
| "Method not implemented" from `position()`, `panner()`, `tone()`, `noise()` or an effect, on nx.js | nx.js's Web Audio lacks the node it needs (panner, oscillator, filter, convolver...): use `stereo()` and recorded sounds there |
| looping sounds (an engine, rain) play on while the game is paused | `state.pause()` leaves sounds alone, and `state.pause(true)` pauses the music only: `audio.pauseAll()` / `audio.resumeAll()` (20.24) |
| `playRandom` plays the same take twice in a row | the list is written in the call, so it is a new array each time: keep it in a constant |
| nothing plays until the user clicks | browser autoplay policy — expected, design around it |
| streamed music started before the first click stays silent after it (before 20.21) | the refused start was dropped instead of waiting for the click: update |
| a streamed clip paused or stopped right after `play()` plays on anyway (before 20.21) | the call was queued behind the pending start and never run: update |
| `failed loading <name>: <reason>` | the reason says which: `No codec support` (its format is not in the `audio.init()` list, or the browser has no codec for it), `Decoding audio data failed` (the file is not audio, often a missing file served as an HTML page), `MediaError` (a streamed file could not be fetched) |
| `audio clip "<name>" could not play` in the console | the browser refused to start it for a reason other than autoplay, named in the message: `NotSupportedError` is a file or format it cannot play |
| `playing()` is false right after `play()` | playback starts asynchronously |
| music keeps playing after leaving a scene | used `play` instead of `playTrack`, or no `stopTrack` in teardown |
| two music tracks playing at once, and `stopTrack()` only silences one | melonJS before 20.9.0: `playTrack` did not stop the previous track, so the scene that started it had to `stopTrack()` on the way out |
| the music restarts when returning to a screen | `playTrack` with the track already playing restarts it; don't call it again if the bed should carry on |
| `stereo` / `position` do nothing | the clip was loaded with `stream: true` or `preload: false` — spatial is WebAudio-only |
| a `preload: false` clip never plays, and `audio.state()` stays `"unloaded"` | melonJS before 20.12.0 never fetched such a clip; preload it, or update |
| one format works, another does not | that codec is not in the `audio.init()` list |
| some `.m4a` clips fail with `Decoding audio data failed`, others play | they hold Apple Lossless (ALAC), not AAC: export them again as AAC |
| a missing or broken `.webm` fails the preload though the `.mp3` is there | the format is chosen by what the browser plays, not by what loads: ship each clip in every listed format |
| audio on another origin behind a login fails, or the preload hangs | `loader.setOptions({ withCredentials: true })` — the same switch every asset type uses. Audio on the game's own origin needs nothing (before 20.13 it needed it too) |
| a streamed clip ignores `withCredentials` | `stream: true` plays through an `<audio>` element; preload it buffered instead |
| `audio.tone(440, {...})` does nothing / errors | `tone` takes a single options object with a required `duration` |
| a `tone` or `noise` with `duration: Infinity` plays on in the next scene | nothing stops it but `stop()` on what it returned (in `onDeactivateEvent`), or `audio.stop()` |
| `decay` changes nothing on a `tone` or a `noise` | it goes down to the `sustain` level, so it needs `sustain` |
| the music does not follow the `"music"` volume | it was started with `play()`: use `playTrack()` |
| `tone` / `noise` are silent with no error | no WebAudio context — `getAudioContext()` returned `null` |
| a positioned sound is silent, or only audible right next to the player | placed by hand with `audio.position()`, which keeps WebAudio's metre defaults (`refDistance: 1`) — use `follow` / `at`, or set `refDistance` in pixels with `audio.panner()` |
| a positioned sound does not follow the player | nothing is placing it — `audio.play(name, { follow: entity })`, and `audio.setListener(player)` once |
| a followed sound pans to the wrong side as the player moves | the listener was moved **and** positions are still relative to the player — with a listener in the world, pass absolute world coordinates |
| with `audio.setListener(app.viewport)`, a sound in the middle of the screen is heard off to the right (before 20.12) | the ear was at the camera's top-left corner: update, it is at the center of the view |
| a followed `Entity` (or Tiled object) sounds offset up and to the left | `follow` uses the anchor point, which is the top-left corner under their `(0, 0)` anchor |
| a looping sound outlives the entity that owns it | `follow` without `stopWithTarget: true`; with it, before 20.14 a pooled entity going back to its pool did not count either |
| new sounds are quieter than the volume slider says, or the music stays silent after the volume went to 0 and back (before 20.14) | the global volume was applied twice: update |
| "Retry" from a pause menu restarts the level with no music (before 20.14) | `playTrack` on a paused track stopped it: update |
| a clip's load-time `on: { end }` stops firing after `audio.stop(name)` (before 20.14) | `stop(name)` removed it: update |
| a voice panned with `stereo()` loses its 3D placement, or the reverse | one panner node per voice and last writer wins — pick one per voice and stay with it |
| a reverb / compressor on the master gain does not affect the music | the music is `stream: true`, which bypasses the master gain — preload it buffered |
| the position of a loop (`audio.seek()`), its `onend`, or where it resumes after a pause is behind what is heard, further at each loop (before 20.25) | the position started over at each loop from a timer, which is always late: update |
| a looping MP3 drops out for a moment at every loop, in Safari only | Safari keeps the encoder's padding at the end of the file: loop a sprite region of the clip's exact length (see "A loop with no gap") |
| sound effects keep playing after the window loses focus | `pauseOnBlur` and `stopOnBlur` are both off, so the engine is deliberately leaving the game running in the background |
| the game still pauses and goes quiet on blur although `pauseOnBlur: false` was passed to `new Application()` | it is not a setting: assign `app.pauseOnBlur = false` |

## Related skills

- `melonjs-getting-started` — preloading and asset ordering
