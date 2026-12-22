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
| `render/` | The 3D engine |
| `ui/` | The page |
| `tools/` | Tests, spectrum tools, WAV rendering |

## Test

| Command | What it checks | Spec tests |
|---|---|---|
| `npm run test:core` | Physics against theory and the reference, mass balance, idle, stop | 1 to 8 |
| `npm run test:sound` | Engine orders, aliasing, limiter, clicks, moving parts, published torque and power of every engine | 11, 12, 13, 16, 17, 18 |
| `npm run build && TABLE=1 node tools/browser-check.ts` | The page in Chromium, picture against sound, and the table of spec 11.1 measured through the page | 6, 19 |
| `npm run build && node tools/browser-check.ts 600` | Ten minutes in Chromium without sound gaps. Needs Playwright | 14 |

Write an engine to a sound file:

```bash
node tools/render.ts v8_cross_ls3 v8.wav behind street
```

Places to listen from: behind, front, side, bay, cabin. Surroundings: open, street, garage.

## Tune the sound

The page has a panel with one slider per sound source. 100 % is the constant in the table at the top of `core/sound.c`, and each engine keeps its own settings in the browser. **Copy my settings** gives the values as text. The list of sliders is in `audio/tuning.ts`.

## What the page shows

- **The engine in 3D**, built from the same numbers as the physics. Real time, slow motion or one frozen cycle. In real time the picture follows the sound you are hearing, not the calculation that runs a little ahead of it.
- **Measurements** averaged over whole engine cycles, and where the energy of the fuel goes.
- **Graphs of one cycle**: pressure over crank angle and over volume, valve lift, gas flow through the valves.
- **Power curve**: a full throttle sweep in its own threads. Up to four engines stay on the chart, next to the published figures.

## Engines

19 engines, listed in `presets/index.ts`. Five come from the specification. The other 14 are described in `presets/specs.ts` with their published figures and where these come from:

```bash
node tools/make-presets.ts i4_b48_30i
```

This writes `presets/i4_b48_30i.json`. It starts from usual values for an engine of that size and then fits what makers do not publish: the boost of turbo engines, or cam timing, runner size, header size and friction of the others. Published torque and power are met within 4%. So the figures at these points are fitted, not predicted. What the engine does away from them is the model's own result.

`[K]` in a source means a typical value from general knowledge, without a source.

The table in section 6 of the specification has the odd cylinders of the GM-type V6 and V8 on the wrong side: cylinders 1 and 8 of the V8 would sit on one crank pin at opposite ends of the engine. `presets/layouts.ts` swaps the sides and says so.

## Status

Milestones 1 to 7 of 12 are built. Not there yet:

- The turbo itself. Until milestone 8 the turbo engines follow a set boost curve with a fixed delay and make no turbo sound.
- Knock, coolant and oil temperature, and the detailed engine control unit (milestone 9).
- Rotary, two-stroke and a truck diesel (milestone 10), and building your own engine (milestone 11).
- Quality settings that adapt to phones. If a device cannot keep up, the app only switches to coarser pipe cells.

Known limits:

- Heat to the coolant is only what passes through the cylinder walls. The exhaust ports are left out, so its share reads low (about 10%, real engines are usually above 20%) and the exhaust gas reads hot.
- Variable valve timing has two positions, one for idle and one for the rest. Valvetronic and twin-scroll turbines are not modelled.
- The ten minute test without sound gaps has not passed yet. On the shared cloud machine used for development the processor sometimes runs the physics up to three times slower for about a second, and then the V8 falls behind. It still has to be run on a normal laptop.
- Residual gas at idle is high on the V8 (55 to 69 %). The reference kernel behaves the same way, so it was left alone.
- All sound constants at the top of `core/sound.c` are starting points. They still need tuning by ear.
