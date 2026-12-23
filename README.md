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

Open the address it prints and press **Start engine**. Keyboard: E starts and stops, Space is full throttle, up and down arrows move the pedal. On the road, left and right arrows change gear and B brakes.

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
| `npm run test:sound` | Engine orders, aliasing, limiter, clicks, turbo sounds, knock, moving parts, published torque and power of every engine | 11, 12, 13, 16, 17, 18 |
| the same, files `builder*` and `export` | Built engines: every layout and kind of charging, 20 random engines, files, the search for torque and power, WAV files | |
| the same, files `car*`, `driveby`, `parts` | The car: 0 to 100 km/h of 22 cars, gear changes, hills. Pitch and level of a car driving past. The extra parts of the exhaust | |
| the same, files `light`, `pace`, `effort`, `lighten`, `device` | Light detail stays the same engine, the picture finds its quality, the load forecast, the simplified 3D parts, the device test | |
| `npm run build && TABLE=1 node tools/browser-check.ts` | The page in Chromium, picture against sound, and the table of spec 11.1 measured through the page | 6, 19 |
| `npm run build && node tools/browser-check.ts 600` | Ten minutes in Chromium without sound gaps. Needs Playwright | 14 |

Write an engine to a sound file:

```bash
node tools/render.ts v8_cross_ls3 v8.wav behind street
```

Places to listen from: behind, front, side, bay, cabin, roadside. For the last one use the run `past`, in which the car drives past. Surroundings: open, street, garage.

## Tune the sound

The page has a panel with one slider per sound source. 100 % is the constant in the table at the top of `core/sound.c`, and each engine keeps its own settings in the browser. **Copy my settings** gives the values as text. The list of sliders is in `audio/tuning.ts`.

## What the page shows

- **The engine in 3D**, built from the same numbers as the physics. Real time, slow motion or one frozen cycle. In real time the picture follows the sound you are hearing, not the calculation that runs a little ahead of it.
- **Measurements** averaged over whole engine cycles, and where the energy of the fuel goes.
- **Graphs of one cycle**: pressure over crank angle and over volume, valve lift, gas flow through the valves.
- **Power curve**: a full throttle sweep in its own threads. Up to four engines stay on the chart, next to the published figures. The sweep uses the fuel and ignition chosen on the page, so one engine can be compared with itself on another fuel.
- **Boost over time** for turbo and supercharged engines: the pressure against what the engine control wants, and the speed of the shaft. **Measure the lag** closes the throttle, opens it fully and reads the time to 90% of the boost.
- **Fuel, ignition and temperatures** (for diesels the pilot injection): what is in the tank, how early the spark comes, and how warm the engine is. **Make it knock** sets poor fuel and early ignition without protection.

## Build your own engine

Pick the engine closest to the one you want and press **Build from this engine**. The copy is yours, the original stays as it was.

- **Cylinders, air and fuel** change the engine as a whole: from a single to a V12, no turbo, one or two turbos, three kinds of supercharger, petrol or diesel. New parts get the size that is usual for such an engine (`presets/structure.ts`).
- **Sizes** are in tabs: block, valves, cam timing, intake, turbo, exhaust, speed and weight, fuel and ignition. A running engine keeps running while you change them. The list is in `presets/knobs.ts`.
- **Find the sizes** is for a car of which you only know torque and power. Enter both with their engine speeds, and the page tries turbine sizes, boost, cams and friction until the engine gives these figures on the dyno. It takes up to a minute and says so if they cannot be reached.
- The page warns about sizes that do not fit, for example valves that touch each other or a rod that is too short. If the calculation still breaks down, the last engine that ran well comes back.

Your engines are kept in the browser. **Save as a file** writes one as JSON, **Open an engine file** reads it back. The file holds a preset in the same form as the ones in `presets/`, plus the name of the engine it came from. Every value is checked when it is read.

## Save the sound

**Record what you hear** writes the sound of the page into a WAV file, up to ten minutes. **Compute this run** calculates a finished run without playing it: a start with idle, blips and full throttle, a pull to the redline, or a cold start. It uses your listening place and sound settings. The same runs work from the command line, also with an engine file from the page:

```bash
node tools/render.ts my-engine.json sound.wav behind street pull
```

## On the road

**On the road** puts the engine into the car it belongs to (`core/vehicle.c`, sizes in `presets/cars.ts`). The engine then has to move the mass of the car against air, tyres and hills.

- **Clutch and drive shafts** are a spring with a damper that can carry only so much torque. That gives the slip when moving off, the jolt after a gear change and the wind-up of the shafts.
- **Gears** change by themselves or by hand. A manual box needs about 0.15 s, an automatic hands over without a gap. When it changes down, the engine control gives gas to match the speed. A gear that would turn the engine too fast is refused until the car is slow enough.
- **Traction** is limited by a grip figure per car, and a simple traction control takes back the throttle before the tyres spin.

For 22 cars there is a published time from 0 to 100 km/h. The model is within 16% of all of them and within 13% of most. The gear ratios of the BMW 330i, the Honda S2000 and the Corvette were looked up, the other car figures are typical values from general knowledge and marked so in the file.

**At the roadside, the car drives past** is a listening place 5 m beside the road. Every sound source of the car has its own distance, so the sound arrives later the further away it is. The change in pitch follows from that by itself, there is no pitch effect. A second path over the road surface arrives a little later and makes the tone colour change while the car passes.

## Parts of the exhaust

In the builder, tab Exhaust, there are four extra parts for every engine with mufflers. The engines in the list are built without them.

- **Side resonator**: a closed can on a short neck. The gas in the neck swings on the gas in the can, and at one note the two swallow the sound. Set to the main note of a four-cylinder engine at 3000 rpm, it takes about 7 dB off that note.
- **Closed side pipe**: its echo cancels a note whose wave is four times as long as the pipe. In the same test it takes 15 dB off.
- **Damping wool** takes high notes out and leaves low ones.
- **Exhaust valve**: opens a way around the last muffler above a set speed or at more than 70% throttle. Next to the volume you can hold it open or shut. On a V8 at 6500 rpm it makes 11 dB of difference.

The first two only work where the note has much pressure in the pipe, so their place matters as much as their size.

## Phones and slow computers

The sound always goes first, then the picture. Both adapt by themselves:

- **Physics.** Three detail levels: high (96 kHz, 25 mm cells), normal (48 kHz, 50 mm) and light (24 kHz, 85 mm). Light needs about a third of the computing time of normal. The page measures how fast the device is and estimates the load of an engine from its number of pipe cells before the engine starts (`sim/effort.ts`). If more than 70% of a processor core is expected, it starts one level lower. When there is room again, it goes back up.
- **Picture.** `render/pace.ts` aims at 60 pictures per second: fewer blur samples first, then fewer pixels. The quality comes back when there is time. A screen that runs at 30 pictures per second anyway keeps its quality.
- **Small screens.** Start, speed and throttle sit in a bar at the bottom, so you can see the engine while you drive it. The place of the thumb on the throttle button sets how far it opens.

**Does it run well here?** on the page runs three engines for a minute and reports pictures per second, sound gaps and load.

The pipes are calculated four cells at a time (`core/simd.h`), and so are the pipe ends (`pipe_volumes` in `core/pipe.c`).

## Turbos and superchargers

`core/turbo.c` computes the shaft of every turbo from the energy the exhaust gas gives the turbine and the compressor takes, so the lag comes out of the physics and is not a set delay. Three things follow from the same equations:

- **The wastegate** (or the moving vanes of the diesel) holds the boost the engine control asks for.
- **Flutter** when you let go of the throttle without a relief valve: the compressor cannot push against the closed throttle, and the air turns back about 10 to 20 times a second. You can choose where the air goes: back into the intake, into the open, or nowhere.
- **Superchargers** (Roots, screw, centrifugal) hang on the crank. The power they take is subtracted there and shown.

The five engines of the specification were measured there with a set boost pressure. Their comparison with the reference kernel still uses that, and the real turbos only run in the app and in the tests of this milestone.

The 3D picture turns turbo wheels 1000 times slower than they really spin, otherwise you would see only a blur. The wheels, rotors and housings have the size the physics uses. Where they sit on the engine and how the pipes run is a drawing, not a copy of the real car.

## Knock, temperatures and engine control

- **Knock** (`core/knock.h`): the part of the mixture that the flame has not reached yet gets hotter as the pressure rises. A formula by Douaud and Eyzat says how long it lasts before it ignites by itself, depending on octane number, pressure and temperature. When it does, the rest burns at once and the cylinder rings at the tone that fits its bore, about 6500 Hz for 86 mm. The knock control then ignites 2 degrees later and slowly comes back.
- **Temperatures** (`core/heat.c`): coolant with a thermostat, oil, and the metal of the exhaust. Cold oil makes friction up to twice as high. Exhaust metal above 500 °C glows in the picture. The warm-up can run 10 or 40 times faster.
- **Unburned fuel** is followed through the pipes. Where it meets air and is hot enough, it burns there. That is all the pops, the bangs of the spark limiter and the anti-lag are: late ignition and extra fuel or air. There is no bang sound added. When such gas leaves the tailpipe hotter than 850 K, the picture shows a flame.
- **Engine control** (`core/ecu.c`): cold start, lambda control at part load, fuel film on the walls of the intake ports, launch control, and limiters that cut fuel, cut the spark or drop single cylinders.
- **Exhaust figures** (`sim/emissions.ts`) are a rough estimate from mixture and temperature. They show the direction, not a measured value.

What is fitted here and not predicted: with the plain formula every petrol engine in the list would knock at full throttle on the fuel it was made for. The formula comes from old research engines. So each engine has a factor `holdOut` between 1.8 and 6, set so that it stays just below knock on its recommended fuel, and some ignite later at low speed (`later`). `node tools/fit-knock.ts` computes both. How an engine reacts to other fuel, timing, heat and boost then follows from the formula.

## Diesel, rotary and two-stroke

- **Diesel** (`core/cylinder.h`): fuel is injected at a fixed rate and waits until the hot air ignites it. What has mixed until then burns at once, which is the diesel knock. The rest burns as fast as it mixes. A pilot injection shortens the wait. Switch it off on the page and the pressure rises about four times as steeply.
- **Rotary** (`core/rotary.c`): each of the three chambers around a rotor counts as a cylinder whose cycle lasts three turns of the shaft. Ports in the side walls replace the valves, and some gas slips past the seals at the rotor tips. `render/rotor.ts` has the shape of rotor and housing in closed form. The picture pulls the rotors apart along the shaft, everything else has its real size.
- **Two-stroke** (`core/twostroke.c`): the underside of the piston pumps the mixture through the crankcase, a reed valve lets it in, and ports in the cylinder wall let it over and out. The expansion chamber is an ordinary pipe made of cones. That its pressure wave pushes escaping mixture back into the cylinder comes out of the pipe model. With a plain tube instead, the kart engine loses a fifth of its torque at 9000 rpm.

`node tools/fit-special.ts id` fits the sizes nobody publishes of the rotary and the two-stroke within limits, then run `tools/fit-knock.ts`.

## Engines

26 engines, listed in `presets/index.ts`. Five come from the specification. The rotary and the two-stroke are in `presets/special.ts`. The other 19 are described in `presets/specs.ts` with their published figures and where these come from:

```bash
node tools/make-presets.ts i4_b48_30i
```

This writes `presets/i4_b48_30i.json`. It starts from usual values for an engine of that size and then fits what makers do not publish: the turbine size and boost of turbo engines, or cam timing, runner size, header size and friction of the others. Published torque and power are met within 4%. So the figures at these points are fitted, not predicted. What the engine does away from them is the model's own result.

`[K]` in a source means a typical value from general knowledge, without a source.

The table in section 6 of the specification has the odd cylinders of the GM-type V6 and V8 on the wrong side: cylinders 1 and 8 of the V8 would sit on one crank pin at opposite ends of the engine. `presets/layouts.ts` swaps the sides and says so.

## Status

All 12 milestones are built, and also three parts of the specification that belong to no milestone: the car (4.6), the exhaust parts (7.5) and the car driving past (7.6).

The specification also describes engines and parts that are **not built**:

- Ignition without a spark in petrol engines (HCCI, SPCCI), hydrogen and methanol as fuel.
- Opposed pistons, free pistons, a true Atkinson linkage and variable compression.
- Cylinder deactivation, and valves whose lift replaces the throttle (Valvetronic).
- Twin-scroll and electric turbos, and two turbos one after the other. Two turbos side by side and a turbo together with a supercharger are there.
- Some cylinder layouts: inline-8, V4, V16, VR5, VR6, W engines, flat-2, flat-12 and radial engines.
- Hybrid drive. The Prius engine runs alone, with gears it does not have in the real car.

Known limits:

- An engine you build has no measured figures to check it against. Close to the engine it came from it should be believable, far away from it only the physics speaks. A rotary can have one to four rotors and a turbo, a two-stroke keeps its single cylinder.
- Heat to the coolant is only what passes through the cylinder walls. The exhaust ports are left out, so its share reads low (about 10%, real engines are usually above 20%) and the exhaust gas reads hot.
- The compressors follow one general map, scaled to the size of each wheel. Makers do not publish theirs, so lag times are the model's own result and have no measured figure to compare with.
- With real turbos the 2JZ and the diesel make a few percent more than their published peak: 247 kW against 239 and 119 kW against 110. The reference model itself gives 116.5 kW for the diesel.
- The Ninja H2 is drawn with one throttle and one plenum. The real one has four throttles.
- The cooling by evaporating fuel counts for knock, but not for the amount of air drawn in. E85 therefore gains less power than in a real engine.
- Knock does no damage, and it does not heat the piston. A real engine would not survive minutes of what the page allows.
- The base ignition map, the mixture and the launch and anti-lag settings are typical values. Makers do not publish theirs.
- Variable valve timing has two positions, one for idle and one for the rest. The real B48 has Valvetronic and a twin-scroll turbine. Here it has a throttle and a plain turbine.
- No real phone or laptop was available during development. Measured were computing times, a phone layout in Chromium and a processor slowed down 2.5 times. **Does it run well here?** on the page gives the figures of your own device. The ten minute test ran five times on a shared cloud machine, with the V8 and without the 3D picture, because that machine has no graphics chip. Four runs had no gap in the sound, one had a single gap after about two minutes. Its cause was not found. The test now notes the clock time of every gap, so it can be compared with what else the machine was doing.
- Light detail damps sharp waves more. Averaged over three speeds the engines are up to 3 dB quieter than at normal detail, at single speeds up to 5 dB, and high detail is louder than normal by about the same. Torque at full load stays within 3%. The two-stroke is the exception: its torque drops off about 500 rpm earlier at the top.
- The two-stroke needs three times finer time steps than the other engines, so its single cylinder takes about as much computing as a V8. Its torque still changes by about 3% with steps half as long, more than the 2% the specification allows, so its test has a limit of 4%. Three of its fitted values sit at the edge of what is believable: how well the ports keep fresh and burned gas apart, a narrow exhaust port, and low friction. Between the two published points the curve was fitted to typical values, not to a measurement.
- The two-stroke's exhaust valve switches at a fixed speed, and its gearbox and balance shaft are left out.
- The oil burned by the rotary and the two-stroke is not counted. The blue smoke of the two-stroke is only drawn.
- Residual gas at idle is high on the V8 (55 to 69 %). The reference kernel behaves the same way, so it was left alone.
- The car has no steering, no weight shift and no tyre noise. Full throttle through all gears is believable, fuel use at a steady speed has not been checked against published figures.
- Damping wool takes 8 dB off the notes between 2 and 4 kHz at normal detail, but 5 dB at light and 20 dB at high detail. The coarser the pipe cells, the more high notes are already lost without wool.
- All sound constants at the top of `core/sound.c` are starting points. They still need tuning by ear.
