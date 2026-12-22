# Engine test bench

A real-time simulator of a combustion engine that runs in the browser. The sound, the numbers and the dial all come from one physics state: gas moves through every cylinder, pipe and muffler 48 000 times a second, and what leaves the exhaust is what you hear. There are no recordings in it.

The full specification is in [docs/ENGINE_SIM_SPEC.md](docs/ENGINE_SIM_SPEC.md), the reference kernel in [reference/engine_ref.c](reference/engine_ref.c).

## Run it

Needs Node 22 or newer. The compiled core (`sim/core.wasm`) is in the repository, so no C compiler is needed.

```bash
npm install
```

```bash
npm run dev
```

Open the address it prints and press **Start engine**. Keyboard: E starts and stops, Space is full throttle, up and down arrows move the pedal.

If you host the built app elsewhere, send these two headers. Without them it still runs, with 60 ms of sound kept ready instead of 40.

```
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

## Change the physics

After a change in `core/`, rebuild the core with `npm run wasm`. This needs clang and lld with the wasm32 target. `npm test` needs clang as well.

| Folder | What is in it |
|---|---|
| `core/` | Physics and sound sources in C |
| `presets/` | The engines as JSON, SI units |
| `sim/` | WASM loading and the physics thread |
| `audio/` | Ring buffer, mixer, audio thread |
| `ui/` | The page |
| `tools/` | Tests, spectrum tools, WAV rendering |

## Test

| Command | What it checks | Spec tests |
|---|---|---|
| `npm run test:core` | Physics against theory and the reference, mass balance, idle, stop | 1 to 8 |
| `npm run test:sound` | Engine orders, aliasing, limiter, clicks | 11, 12, 13 |
| `npm run build && node tools/browser-check.ts 600` | Ten minutes in Chromium without sound gaps. Needs Playwright | 14 |

Write an engine to a sound file:

```bash
node tools/render.ts v8_cross_ls3 v8.wav behind street
```

Places to listen from: behind, front, side, bay, cabin. Surroundings: open, street, garage.

## Tune the sound

The page has a panel with one slider per sound source. 100 % is the constant in the table at the top of `core/sound.c`, and each engine keeps its own settings in the browser. **Copy my settings** gives the values as text. The list of sliders is in `audio/tuning.ts`.

## Status

Milestones 1 to 4 of 12 are built. Not there yet:

- The turbo. Until milestone 8 the 2JZ and the diesel get their boost from a simple ramp and make no turbo sound.
- Knock, wear and faults, the 3D view, gearbox and car.
- Quality settings that adapt to phones. If a device cannot keep up, the app only switches to coarser pipe cells.

Known limits:

- The ten minute test without sound gaps has not passed yet. On the shared cloud machine used for development the processor sometimes runs the physics up to three times slower for about a second, and then the V8 falls behind. It still has to be run on a normal laptop.
- Residual gas at idle is high on the V8 (55 to 69 %). The reference kernel behaves the same way, so it was left alone.
- All sound constants at the top of `core/sound.c` are starting points. They still need tuning by ear.
