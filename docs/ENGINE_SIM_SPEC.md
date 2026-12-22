# ICE simulator: build specification for Claude Code

Written 22 December 2026. Companion file: `engine_ref.c` (a working reference kernel, about 300 lines of C).

## 0. Instructions for Claude Code

You are building a real-time internal combustion engine simulator. Sound, numbers and animation must all come from one physics state. If the sound is a loop and the gauges are a lookup table, the project has failed.

Rules:

1. Read this whole file first. Then compile and run `engine_ref.c`, and keep its output as your baseline.
2. Work through the milestones in section 13 in order. Do not start a milestone until the tests of the previous one pass.
3. Use SI units inside the simulation. Convert only at the UI.
4. Every constant lives in a preset or a named config object, with its unit in a comment.
5. Never tune a constant to hide a bug. Run the tests in section 12 first.
6. Do not copy recordings or impulse responses unless their licence allows it. Generate them.

Labels used for facts and numbers:

| Label | Meaning |
|---|---|
| **[S#]** | Checked against the source with that number in section 15 |
| **[M]** | Measured by running `engine_ref.c` or a check script for this spec |
| **[K]** | Standard engineering knowledge, not looked up for this spec |
| **[T]** | Starting value for tuning. Expect to change it |

Unlabelled equations are textbook forms. The ones in 3.1 to 3.7 are implemented and running in `engine_ref.c`.

## 1. What to build

A browser app with one screen: a 3D cutaway engine in the middle, controls on one side, gauges and live graphs on the other.

The user can:

- pick an engine preset, or build one from parameters
- crank, start, idle, rev, hold a load on a dyno, run a power sweep, and stall it
- hear exhaust, intake, mechanical and turbo sound as separate layers
- slow the animation down without changing the sound
- change parts live (cam timing, compression, exhaust length, firing order, boost, fuel, ignition timing) and hear and see the effect

**Recommended stack [K]:** TypeScript, Vite, Three.js for 3D, a C physics core compiled to WebAssembly, and an AudioWorklet for output. The physics core has no browser dependencies, so it can move to a native app or a game engine later.

If the user names another platform, keep the core and replace only the audio output and renderer.

## 2. Every engine type, and how to model it

An engine is a combination of independent choices. Model the choices, not a fixed list of engines.

### 2.1 Operating cycle

| Cycle | How it works | Where used | Model |
|---|---|---|---|
| Four-stroke Otto | Intake, compression, power, exhaust in 720° | Nearly all petrol cars | Base case, section 3 |
| Four-stroke diesel | Same strokes, fuel ignites from compression heat | Trucks, vans, some cars | Section 5.1 |
| Atkinson (linkage) | Longer expansion stroke than compression stroke | Rare true-linkage engines | Different piston motion function |
| Miller / "Atkinson" by valve timing | Intake valve closes very early or very late | Most hybrids | Only change intake closing angle, and raise geometric compression |
| Two-stroke | Power every 360°, ports instead of valves | Old Saab, DKW, Trabant, Wartburg; motorcycles | Section 5.2 |
| Wankel rotary | Triangular rotor in a two-lobe housing | Mazda, NSU | Section 5.3 |
| Split-cycle | Compression and power in separate cylinders | Prototypes | Two linked cylinders with a transfer valve |
| Six-stroke | Extra strokes to recover heat | Prototypes | 1080° cycle table |
| Free-piston | No crank, piston drives a linear generator | Prototypes | Integrate piston force directly |
| Gas turbine | Continuous combustion | Chrysler Turbine prototypes | Out of scope: no cylinders, separate project |

### 2.2 Ignition and combustion

| Type | Description | Model change |
|---|---|---|
| Spark ignition, homogeneous | Spark starts a flame through mixed charge | Single Wiebe curve |
| Spark ignition, stratified lean | Rich pocket near plug, lean elsewhere | Lambda 1.5 to 3, slower burn, lower efficiency at the tail |
| Pre-chamber (turbulent jet) | Small chamber fires jets into the main chamber | Shorter burn duration, wider lean limit |
| Compression ignition (diesel) | Injected fuel self-ignites | Double Wiebe, ignition delay |
| HCCI | Whole charge self-ignites | Very short burn, timing set by temperature |
| SPCCI (Mazda Skyactiv-X) | Spark flame raises pressure until the rest self-ignites | Wiebe flame part, then a fast part when the knock integral reaches 1 |
| Dual fuel (gas plus diesel pilot) | Small diesel injection lights a gas charge | Small diesel Wiebe plus large flame Wiebe |

Mazda says its next engine, Skyactiv-Z, develops the SPCCI method for leaner mixtures [S13].

### 2.3 Cylinder layout

Inline 1, 2, 3, 4, 5, 6 and 8. V2, V4, V6, V8, V10, V12 and V16. Narrow-angle VR5 and VR6. W8, W12 and W16. Flat (boxer) 2, 4 and 6. Flat-12 (either true boxer or a 180° V with shared pins). Opposed-piston. Radial (aircraft, but useful as a bonus preset). H, U and X layouts exist mainly in aircraft, tanks and racing.

All of them reduce to three numbers per cylinder: **bank angle, crank pin angle, firing angle**. Section 6 has a checked table.

### 2.4 Valves and ports

| System | Notes | Model |
|---|---|---|
| Side valve, F-head | Old, low compression, poor flow | Low flow coefficient, long chamber |
| OHV pushrod | Cam in block, usually 2 valves | Lower valvetrain speed limit, pushrod and rocker animation |
| SOHC, DOHC | Cam in head, 2 to 5 valves | Base case |
| Sleeve valve | Moving sleeve with ports | Port area against angle table |
| Desmodromic | Cam also closes the valve | No valve float |
| Pneumatic springs | Racing, very high rpm | Very high float limit |
| Cam phasing (VVT) | Moves cam timing | Add phase offset per cam |
| Cam profile switching (VTEC and similar) | Two lobe sets | Swap lift tables at a set rpm, load and oil temperature |
| Continuous lift (Valvetronic, VVEL) | Lift controls air, little throttling | Scale lift and duration, throttle mostly open |
| Electro-hydraulic (MultiAir) | Oil link between cam and valve | Truncate the lift curve |
| Camless (Freevalve) | Actuator per valve | Free lift profile, no camshaft in animation |
| Cylinder deactivation | Valves held shut, no fuel | Set lift and fuel to 0 on chosen cylinders. Firing order in the sound changes by itself |

### 2.5 Air supply

Naturally aspirated, ram air, Roots, twin-screw, centrifugal supercharger, single turbo, twin-scroll, parallel twin, sequential twin, compound, variable geometry (VGT), electrically assisted turbo, electric compressor, and twincharged (supercharger plus turbo). Models are in section 4.1.

### 2.6 Fuel

Starting property table [K]. LHV is lower heating value.

| Fuel | LHV MJ/kg | Stoich AFR | Octane (RON) | Notes for sound and behaviour |
|---|---|---|---|---|
| Petrol E10 | 41.5 | 14.1 | 95 to 99 | Base case |
| Pure petrol | 42.9 | 14.6 | 91 to 98 | Used in reference kernel |
| E85 | 29.2 | 9.8 | about 105 | Strong charge cooling, more spark advance |
| Methanol | 19.9 | 6.4 | about 109 | Very strong charge cooling |
| Diesel | 42.7 | 14.5 | cetane 45 to 55 | Compression ignition |
| LPG (propane) | 46.4 | 15.7 | about 110 | Slightly lower air fill |
| CNG (methane) | 50.0 | 17.2 | about 120 | Lower air fill, slow flame |
| Hydrogen | 120.0 | 34.3 | not comparable | Fast flame, lean operation, backfire risk with port injection |
| Synthetic petrol | like petrol | like petrol | like petrol | Reuse petrol |

Delivery: carburettor, single-point, port injection, direct injection (wall, air or spray guided), dual injection, diesel common rail, diesel unit injector, indirect diesel injection with a swirl chamber.

### 2.7 Mechanical variants

- **Variable compression** (Nissan VC-Turbo, 8:1 to 14:1 [K]): make clearance volume a slow control variable.
- **Opposed-piston:** two pistons share one chamber. Volume is the sum of two slider-crank functions with a phase offset, usually with two-stroke ports.
- **Offset crank (desaxe):** use the pin offset term in 3.1.
- **Dry or wet sump, balance shafts, dual-mass flywheel:** visuals, vibration and inertia only.

### 2.8 Hybrids

From the engine's side these are control strategies. A range extender runs at a few fixed points with no mechanical link to the wheels. Mazda sold a rotary one in the MX-30 R-EV [S14]. Implement as an "operating point follows power demand" governor.

### 2.9 State of the art, for sanity limits

- Production petrol hybrids now claim about 48% peak brake thermal efficiency. Geely announced 48.41% in April 2026 [S9], and Chery's 48.57% was the highest public claim in June 2026 [S10]. These are manufacturer figures.
- The heavy diesel record is Weichai's 53.09% from 2024 [S11].
- Ordinary car engines at full load sit around 25% to 38% [K]. If your model reports 45% for a normal petrol engine, it has a bug.
- Euro 7 applies to new car types from 29 November 2026 and to all new cars from 29 November 2027. It mostly keeps the Euro 6 exhaust limits but counts particles down to 10 nm [S12].

## 3. Core physics

One step computes: crank angle, volumes, valve areas, flows, combustion, heat loss, pressures, pipe waves, torque, crank speed.

### 3.1 Geometry

`a` = half the stroke, `l` = rod length, `B` = bore, `θ` = crank angle from firing top dead centre (TDC), `d` = pin offset.

```
Ap = π B² / 4                Vd = Ap · stroke           Vc = Vd / (CR − 1)
s(θ) = a·cosθ + sqrt(l² − (a·sinθ − d)²)                (piston pin height above crank centre)
V(θ) = Vc + Ap · (s_max − s(θ))                         (s_max = a + l when d = 0)
mean piston speed  Sp = 2 · stroke · rpm / 60
```

### 3.2 Cylinder gas (one zone per cylinder)

State per cylinder: mass `m`, energy `E`, burned gas mass `Y`. Solve temperature from `E`, then `p = m R T / V` with `R = 287`.

```
dm/dt = ṁ_in − ṁ_ex
dE/dt = ṁ_in·h_in − ṁ_ex·h_ex + Q̇_burn − Q̇_wall − p·dV/dt
```

Use temperature-dependent heat capacity. The kernel uses these fits, in J/kg/K [T]:

```
cv_fresh(T)  = 655 + 0.225·T − 3.5e-5·T²
cv_burned(T) = 700 + 0.260·T − 2.0e-5·T²
```

Blend by burned fraction. Reference both energies to 298 K. Constant gamma of 1.4 makes peak pressure and efficiency far too high.

For the work term, use a predicted mid-step pressure: `p_mid = p·(1 − 0.5·γ·dV/V)`. Plain explicit Euler slowly gains or loses energy.

### 3.3 Valve flow

Isentropic nozzle, both directions:

```
pr   = max(p_down / p_up, (2/(γ+1))^(γ/(γ−1)))                      (choking limit)
ṁ    = Cd·A·p_up / sqrt(R·T_up) · sqrt( 2γ/(γ−1) · (pr^(2/γ) − pr^((γ+1)/γ)) )
A    = n_valves · min(0.95·π·D·L,  0.82·π/4·D²)                     (curtain area, then throat)
Cd   = 0.66                                                          [T]
L(x) = L_max · sin(πx)^1.5     x = 0..1 from seat-open to seat-close [T]
```

Scale flow by `sqrt(|Δp|/150 Pa)` below 150 Pa. Without that the flow flips sign every step and you hear it as buzz.

Real cam data can replace the lift curve. Catalogue durations "at 0.050 inch" are shorter than seat-to-seat durations, so never mix them.

### 3.4 Combustion, spark ignition

Wiebe function for burned fraction:

```
x_b(θ) = 1 − exp( −5 · ((θ − θ0)/Δθ)³ )
Δθ     = 38 to 44 + 5 · (rpm/1000)     degrees   [T]
θ0     = CA50 − 0.5176·Δθ
```

`CA50` is where half the fuel has burned. Best torque is near 8° to 10° after TDC [K]. Setting CA50 directly is easier than setting spark. For a spark display, show `θ0` minus an ignition delay of roughly 5° to 15° [T].

Heat released: `Q = m_fuel · LHV · η_c`, with `η_c ≈ 0.965 · min(1, λ/0.98)`. Rich mixtures cannot burn all their fuel.

Slow the burn for more residual gas, low load and lambda away from about 0.9. Below about lambda 0.6 or above about 1.6, petrol misfires [K].

**Cycle-to-cycle variation.** Each cycle and cylinder, draw random changes to Δθ, CA50 and fuel. Start at 1% to 2% spread in work at full load and 5% to 10% at idle [T]. This is what stops the sound feeling synthetic.

### 3.5 Wall heat loss (Woschni)

```
h = 3.26 · B^−0.2 · p_kPa^0.8 · T^−0.55 · w^0.8                     W/m²K
w = C1·Sp + C2·(Vd·T_ivc)/(p_ivc·V_ivc)·(p − p_motored)
C1 = 6.18 while valves are open, 2.28 while closed
C2 = 0 before combustion, 3.24e-3 during combustion and expansion
```

`p_motored = p_ivc·(V_ivc/V)^1.33`. Wall temperature 450 K petrol, 480 K diesel when warm. The coefficients are the commonly used form [K].

### 3.6 Pipes (this is where the sound comes from)

Solve the 1D compressible flow equations in every runner and exhaust pipe: mass, momentum, energy and burned fraction.

- Finite volume cells, 25 to 50 mm each.
- MUSCL-Hancock reconstruction with the van Leer limiter, and HLL fluxes.
- Wall friction factor about 0.03 and wall heat transfer from the Reynolds analogy [T].
- Collectors, plenums, muffler chambers and catalysts are 0D volumes connected to pipe ends.
- Stability: `dt < dx / (|u| + c)`. Hot exhaust can reach `u + c` near 1300 m/s.

**Boundary condition. Read this twice.** Do not use an ordinary HLL flux between a pipe end and a resting volume. That was the first version of the reference kernel. It absorbs waves instead of reflecting them, and the F20C made only 62 Nm at 7,500 rpm. Changing the pipe boundaries alone raised that to 175 Nm, before any tuning [M]. Use the characteristic boundary in `resv()`:

```
J = p + ρ·c·v                    (v = speed out of the pipe, from the last cell)
if J ≥ p0:  outflow.  p* = p0,  v* = (J − p0)/(ρc), limited to sonic
else:       inflow.   solve  p0·(1 − (γ−1)/2 · K·V²/c0²)^(γ/(γ−1)) = J + ρc·V   for V (Newton)
```

Use the same function for collectors, plenums and the open tailpipe.

### 3.7 Friction

Chen-Flynn, result in bar [S1][S2]:

```
FMEP = f · (0.4 + 0.005·p_max + 0.09·Sp + 0.0009·Sp²)
```

`f` = 1 is generic. The high-performance presets here needed 0.75 to 0.80 [M]. Add 50% to 100% for a cold engine and fade it out with oil temperature [T].

### 3.8 Crank dynamics

```
T_gas(θ)  = Σ (p_i − p_crankcase) · dV_i/dθ            (θ in radians, positive on expansion)
T_fric    = FMEP · 1e5 · Vd_total / (4π)              four-stroke
J · dω/dt = T_gas + T_inertia − T_fric − T_accessory − T_load + T_starter
```

`T_inertia` comes from the reciprocating mass (piston, pin, about a third of the rod). It averages to zero but makes crank speed wobble, which matters at idle. Typical `J` including flywheel is 0.1 to 0.35 kg·m² for car engines [T].

**Friction must oppose motion.** Below a few rpm use a static friction band, or the engine will jitter around zero.

### 3.9 Knock

Track the unburned gas temperature: `T_u = T_ivc · (p/p_ivc)^((γ−1)/γ)`, γ about 1.33. Then integrate from intake closing [S3]:

```
τ [s] = 0.01768 · (ON/100)^3.402 · p_atm^−1.7 · exp(3800/T_u)
knock when ∫ dt/τ ≥ 1 before about 90% of the charge has burned
```

Severity is the unburned fraction at that moment. On knock: ring the pressure and sound at the chamber mode, `f = 1.841·c/(π·B)`, which is about 6.5 kHz for an 86 mm bore. Then retard timing about 1° to 3° and recover slowly. This part is not in `engine_ref.c`, so test it on its own.

## 4. Subsystems

### 4.1 Boost

Turbocharger:

```
P_comp = ṁ·cp·T1·(PR_c^((γ−1)/γ) − 1) / η_c              γ = 1.40, η_c ≈ 0.70 to 0.78
P_turb = ṁ·cp·T3·η_t·(1 − PR_t^(−(γ−1)/γ))               γ = 1.33, η_t ≈ 0.65 to 0.75
I_t · dω_t/dt = (η_m·P_turb − P_comp) / ω_t               I_t ≈ 2e-5 to 1e-4 kg·m²  [T]
```

- Treat the turbine as a nozzle. The wastegate is a second nozzle in parallel, driven by a boost controller.
- VGT changes the turbine nozzle area.
- Intercooler: `T_out = T_in − ε·(T_in − T_amb)`, ε about 0.7, plus a small pressure loss.
- Surge happens when flow is too low for the pressure ratio. Let flow reverse and oscillate. That gives the flutter sound without a sample.
- `engine_ref.c` uses fixed boost with a fixed turbine nozzle, so it has no lag. You must add the shaft.

Superchargers: Roots and screw move a fixed volume per turn at `ratio · rpm`. Centrifugal boost rises roughly with speed squared. Subtract drive power from crank torque.

### 4.2 Throttle

Use the butterfly plate law, not a straight line:

```
A = π/4 · D² · (1 − cos(α)/cos(α_closed))
```

With a straight-line area, 10% throttle at 2,500 rpm already gave almost 90% of full torque [M]. Add an idle bypass equal to about 0.4% of full area. That sustains roughly 850 to 900 rpm in the F20C preset with a small torque surplus [M].

### 4.3 Engine control unit (ECU)

- Fuel: measured trapped air divided by target AFR. Closed-loop lambda near 1.0 at part load, 0.85 to 0.9 at full load.
- Port injection wall wetting: a fraction of fuel sticks and evaporates later. It gives lean stumbles on fast throttle.
- Ignition: base map by rpm and load, plus knock and temperature corrections.
- Idle: PI control on bypass air, with fast spark correction.
- Rev limiter: fuel cut or spark cut, soft or hard, 50 to 200 rpm hysteresis. A spark cut sends unburned mixture to the exhaust, a fuel cut does not.
- Deceleration fuel cut above about 1,500 rpm with closed throttle.
- Launch control, anti-lag and overrun "pops" are ignition retard plus extra fuel.

### 4.4 Temperatures

Three slow masses are enough: coolant, oil and exhaust metal. The thermostat opens around 80 to 95 °C. Oil temperature drives friction. Exhaust metal temperature drives the glow colour in the animation, starting near 500 °C [K].

### 4.5 Starting and stopping

The starter spins the engine at about 200 to 250 rpm [K]. Compression makes the cranking speed rise and fall, and you should hear it. First fire takes one or two cycles after the ECU has synchronised. When switched off, the engine rocks back against its last compression stroke before it stops.

### 4.6 Load

Three modes: free revving (inertia only), dyno (hold rpm with a PI brake and read the brake torque), and vehicle (gears, clutch, mass, drag, rolling resistance).

### 4.7 Emissions (indicative only)

Label these "estimate" in the UI. CO rises quickly when rich. HC rises with misfire, cold walls and very lean mixtures. NOx rises exponentially with burned gas temperature and peaks slightly lean, near lambda 1.05 to 1.1. Diesel soot rises when global lambda falls below about 1.3. A warm three-way catalyst works only in a narrow window around lambda 1 [K].

## 5. Engines that need their own code

### 5.1 Diesel

- No throttle for power. Torque follows fuel quantity.
- Double Wiebe: a small fast premixed part, then a long diffusion part. The kernel uses 8% premixed with start of combustion 3° before TDC [T].
- Keep global lambda above about 1.2 to 1.3 at full load.
- Clatter comes from the rate of pressure rise in the premixed part. Pilot injection shrinks it. A cold engine has a longer delay, so more clatter.
- Start of combustion matters a lot. An early version with it too early gave 240 to 275 bar peak pressure. The corrected version gives about 143 bar [M].

### 5.2 Two-stroke

- Cycle is 360°. The piston uncovers the ports, so port area is a function of piston position.
- Crankcase is a pump: a 0D volume whose size falls as the piston descends, with a reed valve inlet.
- Scavenging: start with perfect mixing, `η_sc = 1 − exp(−Λ)`, where Λ is delivered charge over cylinder charge.
- The tuned expansion chamber must use the 1D pipe solver with varying area. Add the area term `p·dA/dx` to momentum.
- Friction torque uses `Vd/(2π)` instead of `Vd/(4π)`. Mix oil smoke into the exhaust visual.

### 5.3 Wankel rotary

Geometry, with `e` = eccentricity, `R` = rotor centre to tip, `w` = rotor width, `φ` = rotor angle [S4]:

```
housing:      x = e·cos3φ + R·cosφ          y = e·sin3φ + R·sinφ
rotor centre: (e·cos3φ, e·sin3φ)            eccentric shaft angle = 3φ
apex k:       (e·cos3φ + R·cos(φ + 2πk/3),  e·sin3φ + R·sin(φ + 2πk/3))
Vd per chamber = 3·√3·e·R·w
V(shaft) = Vc + Vd/2 · (1 − cos(2/3 · shaft_angle))      Vc = Vd/(CR − 1)
```

Checked: with Mazda's e = 15 mm and R = 105 mm [S5] and 80 mm width, this gives 654.7 cc, and numerical integration of the real housing shape gives the same volume curve [M]. Mazda lists 654 cc per rotor [S6].

- Each phase lasts 270° of shaft angle. One chamber cycle takes 1080°.
- Each rotor fires once per shaft turn. Two rotors at 180° give a strong 2nd order, like a four-cylinder.
- Use a long, slow burn (the chamber is long and thin), higher wall heat loss, and leakage between neighbouring chambers. Leakage at low speed gives the uneven idle.
- Renesis high-power port timing [S6]. Intake opens 3° (primary), 12° (secondary) and 38° (auxiliary) after TDC. Intake closes 65°, 36° and 80° after BDC. Exhaust opens 50° before BDC and closes 3° before TDC, so there is no overlap.
- Older peripheral exhaust ports open abruptly and overlap the intake, which gives the harsher sound and "brap" idle.
- Reference output: 184 kW at 8,500 rpm and 216 Nm at 5,500 rpm, 10.0:1 compression [S6][S7].

### 5.4 Others

- **HCCI and SPCCI:** reuse the knock integral. When it reaches 1, burn the remaining charge in 5° to 15°.
- **Hydrogen:** burn duration about half of petrol, lambda 1.8 to 2.5. Port injection displaces intake air, direct injection does not.
- **Opposed-piston:** two slider-cranks per chamber, exhaust crank leading by roughly 5° to 12° [T], and two sets of ports.

## 6. Crank layouts and firing orders (checked table)

Everything follows from one rule:

```
pin_angle[i] = bank_angle[i] − firing_angle[i]        (mod 360)
local crank angle of cylinder i = crank_angle − firing_angle[i]        (mod 720)
```

Give each cylinder a bank angle and firing angle, and the code can build the crankshaft. The table below was computed with that rule [M]. All the shared-pin V engines came out with shared pins, and the known perfectly balanced engines (inline-six, flat-six, V12) came out with zero, so the table is consistent.

Forces are in units of one cylinder's force. Moments are in units of one cylinder's force times one bore spacing. `F1` and `F2` are primary and secondary force, `M1` and `M2` primary and secondary moment, all **before counterweights and balance shafts**. Use them to drive engine shake.

| Layout | Firing order | Intervals ° | Bank angles ° | Pin angles ° | F1 | F2 | M1 | M2 |
|---|---|---|---|---|---|---|---|---|
| I1 | 1 | 720 | 0 | 0 | 1.00 | 1.00 | 0 | 0 |
| I2, 360° | 1-2 | 360 | 0 | 0, 0 | 2.00 | 2.00 | 0 | 0 |
| I2, 180° | 1-2 | 180/540 | 0 | 0, 180 | 0 | 2.00 | 1.00 | 0 |
| I2, 270° | 1-2 | 270/450 | 0 | 0, 90 | 1.41 | 0 | 0.71 | 1.00 |
| V2 45°, one pin | 1-2 | 315/405 | 22.5, −22.5 | 22.5 both | 1.71 | 1.31 | 0 | 0 |
| V2 90°, one pin | 1-2 | 270/450 | 45, −45 | 45 both | 1.00 | 1.41 | 0 | 0 |
| I3 | 1-3-2 | 240 | 0 | 0, 240, 120 | 0 | 0 | 1.73 | 1.73 |
| I4 | 1-3-4-2 | 180 | 0 | 0, 180, 180, 0 | 0 | 4.00 | 0 | 0 |
| I4 crossplane | 1-3-2-4 | 270/180/90/180 | 0 | 0, 270, 90, 180 | 0 | 0 | 3.16 | 0 |
| Flat-4 | 1-3-2-4 | 180 | −90, 90, −90, 90 | 270, 90, 90, 270 | 0 | 0 | 0 | 1.00 |
| I5 | 1-2-4-5-3 | 144 | 0 | 0, 216, 144, 72, 288 | 0 | 0 | 0.45 | 4.98 |
| I6 | 1-5-3-6-2-4 | 120 | 0 | 0, 240, 120, 120, 240, 0 | 0 | 0 | 0 | 0 |
| V6 60° even | 1-2-3-4-5-6 | 120 | ∓30 | 330, 270, 90, 30, 210, 150 | 0 | 0 | 1.50 | 1.50 |
| V6 90°, split pins | 1-6-5-4-3-2 | 120 | ∓45 | 315, 165, 195, 45, 75, 285 | 0 | 0 | 2.12 | 2.12 |
| V6 90°, odd-fire | 1-6-5-4-3-2 | 90/150 | ∓45 | 315, 195, 195, 75, 75, 315 | 0 | 0 | 2.37 | 2.12 |
| Flat-6 | 1-6-2-4-3-5 | 120 | −90 ×3, 90 ×3 | 270, 30, 150, 90, 210, 330 | 0 | 0 | 0 | 0 |
| V8 cross-plane, GM LS | 1-8-7-2-6-5-4-3 | 90 | ∓45 | 315, 135, 45, 225, 225, 45, 135, 315 | 0 | 0 | 3.16 | 0 |
| V8 cross-plane, older GM | 1-8-4-3-6-5-7-2 | 90 | ∓45 | same as above | 0 | 0 | 3.16 | 0 |
| V8 flat-plane, Ford Voodoo | 1-5-4-8-3-7-2-6 | 90 | −45 ×4, 45 ×4 | 315, 135, 315, 135 per bank | 0 | 5.66 | 2.00 | 0 |
| V8 flat-plane, Ferrari | 1-5-3-7-4-8-2-6 | 90 | −45 ×4, 45 ×4 | 315, 135, 135, 315 per bank | 0 | 5.66 | 0 | 0 |
| V10 72° even | 1-6-5-10-2-7-3-8-4-9 | 72 | −36 ×5, 36 ×5 | 324, 36, 252, 108, 180 per bank | 0 | 0 | 6.52 | 0.50 |
| V10 90°, one pin per pair | 1-6-5-10-2-7-3-8-4-9 | 90/54 | −45 ×5, 45 ×5 | 315, 27, 243, 99, 171 per bank | 0 | 0 | 4.98 | 0.64 |
| V12 60° | 1-7-5-11-3-9-6-12-2-8-4-10 | 60 | −30 ×6, 30 ×6 | 330, 210, 90, 90, 210, 330 per bank | 0 | 0 | 0 | 0 |

`∓` means odd cylinders on the first bank and even on the second. "×4" layouts number one whole bank first. Makers number cylinders differently, so **the interval pattern on each bank matters more than the printed order**. Firing orders for the common engines were compared with [S8]. The Voodoo order is from general knowledge [K], and the left/right alternation it produces matches [S15].

VR engines: treat them as an inline engine with two small bank angles and unequal intake and exhaust lengths. W engines: two VR banks.

## 7. Sound

### 7.1 Signal path

```
physics (48 to 96 kHz)
  ├─ tailpipe mass flow, one signal per outlet ── d/dt ─┐
  ├─ intake mouth mass flow ────────────────────── d/dt ─┤
  ├─ jet noise: filtered noise × ρu²A at each outlet ────┤
  ├─ block: cylinder dp/dt → resonators ─────────────────┼─ placed in 3D space ─ room or
  ├─ impacts: valves, injectors, piston slap → resonators┤   (delay, distance, Doppler)  street reverb ─ limiter
  └─ turbo, gears, belts, starter: phase-locked tones ───┘
```

### 7.2 Exhaust and intake

A pipe opening radiates like a small breathing source. At distance `r`, over hard ground:

```
p(t) = 2 / (4π·r) · d(ṁ)/dt
```

So the **derivative of mass flow** is the sound. Playing pressure or raw flow directly sounds dull and boomy.

Use separate signals for each outlet and give them slightly different positions and pipe lengths. This matters most for cross-plane V8s. When both banks are summed at one point, the half orders cancel. Measured at 3,000 rpm [M]:

| Signal | Strongest engine orders | Character |
|---|---|---|
| Inline-4 | 2, then 4 and 6 | Clean buzz |
| Cross-plane V8, **one bank** | 1.5, 4, 1, 2, 0.5, 2.5 | Uneven burble |
| Cross-plane V8, both banks summed | 1, 2, 4, 3 (0.5 and 1.5 gone) | Burble mostly lost |
| Flat-plane V8, one bank | 4, 2, 12, 8 | Like a fast four-cylinder |
| Flat-plane V8, both banks | 4, 12, 8 only | Hard, even howl |
| Inline-6 turbo | 6, 3, 12 | Smooth |

Engine order means events per crank turn. `frequency = order · rpm / 60`. The main firing order of a four-stroke is `cylinders / 2`.

Unequal-length headers are the reason for the classic Subaru rumble, so header length must be set per cylinder.

### 7.3 Know the bandwidth limit

A finite volume pipe carries sound well only up to about 10 cells per wavelength. In 600 m/s exhaust that is roughly 2.4 kHz at 25 mm cells and 1.2 kHz at 50 mm [K]. In the reference renders, under 11% of the energy was above 1 kHz, and only 0.4% for the four-cylinder [M]. So the raw kernel output is correct but **dark**. Bring back the high end with real mechanisms:

1. Jet noise that follows `ρu²A` within each pulse, not steady hiss.
2. Wave steepening at high load: a gentle level-dependent waveshaper on the pressure signal before the tailpipe.
3. The mechanical layer below.
4. Pipe shell ringing: 6 to 12 resonators between 300 Hz and 5 kHz, driven by pressure in the pipe.

### 7.4 Mechanical layer

Trigger everything from crank angle, never from timers.

| Source | Trigger | Starting sound [T] |
|---|---|---|
| Valve closing | Each intake and exhaust closing angle | 1 to 3 ms click, resonances 2 to 8 kHz, louder with rpm |
| Injector (direct injection) | Each injection start and end | Very short tick, 4 to 10 kHz, clear at idle |
| Piston slap | Just after firing TDC | 1 to 3 kHz knock, louder when cold |
| Combustion noise | dp/dt per cylinder | Resonators 800 Hz to 4 kHz. Main diesel sound |
| Timing chain or gears | teeth × shaft speed | Quiet tone plus noise |
| Turbo whistle | shaft speed (and 2×) | 200,000 rpm gives 3.3 kHz. Blade tones are usually above hearing |
| Roots or screw whine | lobes × rotor speed | Strong tone with harmonics |
| Blow-off or surge | Throttle closing under boost | Vented noise burst, or 15 to 40 Hz flutter |
| Starter | Gear mesh × starter speed | Whine, dipping at each compression |
| Exhaust pop | Unburned fuel plus oxygen plus gas above about 1,000 K | Add the heat into exhaust pipe cells and let the solver make the bang |

### 7.5 Mufflers

- **Expansion chamber:** a 0D volume between two pipes. The kernel has two in series.
- **Side resonator:** a volume on a short neck. `f = c/(2π)·sqrt(A/(V·L))`. Side pipe quarter wave: `f = c/(4L)`.
- **Absorptive muffler:** extra high-frequency damping in those pipe cells.
- **Catalyst or particulate filter:** flow resistance plus damping. Filters make cars audibly quieter.
- **Exhaust valve:** opens a bypass around a chamber.

### 7.6 Listener

Positions: behind, front, side, engine bay, cabin. Cabin means low-pass near 400 to 800 Hz plus a few body resonances between 40 and 200 Hz [T]. For drive-by, compute distance per source, delay by `r/343` with an interpolated delay line (that gives Doppler for free), and add a ground reflection.

Generate reverb impulse responses in code: a few early reflections plus decaying filtered noise.

### 7.7 Audio engineering

- Decimate from physics rate to 48 kHz with a proper half-band FIR. The kernel uses two one-pole filters, which is only good enough for tests.
- Block DC at 10 to 20 Hz.
- Use slow automatic gain plus a limiter. Level range between idle and full load is large, and full correction would remove the drama, so correct about half of it in dB.
- Add a small idle and rpm jitter only through combustion variation (3.4). Do not add random pitch modulation.
- Start at a safe volume. Fade in and out over 20 ms on every start, stop and preset change.

### 7.8 What existing projects teach

- **engine-sim** (Ange Yaghi, MIT licence, C++) [S16]. Its synthesizer takes exhaust pressure per exhaust system, blends the signal with its derivative, applies small time jitter and air noise, convolves with an impulse response of up to 10,000 samples, then applies automatic gain. Its engine files use simulation rates from about 5 to 35 kHz. Its README says it is not a scientific tool and does not promise accurate figures. That is why this spec has its own thermodynamics.
- **ensim4** (C) [S17]. Combines isentropic flow with 1D gas dynamics for the exhaust pipe, in real time.
- **Baldan et al., 2015** [S18]. A cheaper method: digital waveguides (delay lines with reflections) for cylinders, collectors, pipes and mufflers, driven by simple valve, piston and ignition functions. Use it as the fallback for weak devices.
- **engine-sound-generator** [S19]. A JavaScript AudioWorklet version of that method.
- **Pulse-Train-Resonator model, 2026** [S20]. Neural synthesis built on pulses at the firing pattern plus resonators. Useful later for matching a recording. Its licence is non-commercial.

## 8. Animation

### 8.1 One source of truth

The renderer receives a snapshot of the physics and computes positions in closed form. It never integrates its own motion.

```
crank rotation          = θ
pin position            = a · (sin(θ + pin), cos(θ + pin)), rotated to the engine axes
piston height           = s(θ_local) along the bank axis
rod angle               = asin(a · sin(θ_local) / l)
camshaft rotation       = θ / 2 + phaser offset
valve lift              = the same L(x) the physics uses
flame                   = burned fraction x_b, radius grows from the plug
gas colour              = temperature (blue 300 K, orange 1,500 K, white 2,500 K) mixed with burned fraction
pipe colour             = pressure per cell, blue below ambient to red above
```

### 8.2 The strobe problem

At 60 frames per second the crank moves `rpm / 10` degrees per frame. At 900 rpm that is 90°. At 3,600 rpm it is exactly 360°, so the engine looks frozen.

Solution: keep a separate visual angle with its own time scale. Sound and gauges stay in real time.

| Mode | Behaviour |
|---|---|
| Real time | Motion blur by drawing 8 to 16 sub-positions, or a blurred shader |
| Slow motion | Visual angle advances at 1/10 to 1/200 speed. Default 1/50 |
| Follow one cycle | Records one full 720° cycle and loops it, with a scrub bar |
| Step | Advance by 1° or by one stroke |

In slow motion, take pressures, flame and colours from a stored table of the last full cycle, indexed by angle (720 entries per cylinder). Do not use the current instant, which would not match the slow crank.

### 8.3 Parts to build

Procedural geometry from preset numbers, so custom engines work automatically:

- crankshaft (journals, pins, counterweights), rods, pistons with rings and pins
- block with cutaway plane, head, valves, springs, camshafts with lobes from the lift curve, rockers, chain or belt
- spark plugs, injectors with spray, runners, throttle plate, plenum
- headers with real lengths, collector, turbo with spinning wheels and wastegate, muffler, tailpipe
- flywheel, starter gear, front pulley, belt

Cam lobe outline: radius = base radius + lift, with cam angle = crank angle / 2. That is accurate enough visually.

Detail touches: crank wobble from instantaneous speed, engine shake from F1, F2, M1 and M2 through soft mounts, exhaust heat glow, tailpipe vapour when cold, throttle plate movement, turbo wheel spin-up lag, oil splash (optional).

Wankel: draw the housing curve from 5.3, a rotor with three curved flanks, and an internal gear with a 3:2 ratio to the fixed gear. Colour three chambers per rotor.

### 8.4 Performance

Instanced meshes for repeated parts, no per-frame allocation, target 60 fps on an integrated GPU, pixel ratio capped at 2. If frames drop, reduce blur samples first. Sound always has priority.

### 8.5 Audio and picture sync

Send the crank angle with a timestamp. Delay the picture by the audio latency (`outputLatency` plus the ring buffer fill) so a visible ignition matches its sound at low rpm.

## 9. Statistics

| Display | Formula or source | Unit |
|---|---|---|
| Engine speed | mean over one cycle | rpm |
| Brake torque | BMEP·Vd/(4π), or brake torque in dyno mode | Nm, lb-ft |
| Brake power | torque · ω | kW, PS, hp |
| IMEP, PMEP, FMEP, BMEP | cycle work / displacement | bar |
| Volumetric efficiency | trapped fresh air / (ρ_ambient · Vd) | % |
| Peak pressure and its angle | per cylinder | bar, ° |
| Lambda, AFR | per cycle | ratio |
| Fuel flow, BSFC | fuel mass / brake work | g/s, g/kWh |
| Brake thermal efficiency | brake work / (fuel · LHV) | % |
| Boost, turbo speed, compressor efficiency | turbo model | bar, rpm, % |
| Exhaust, coolant, oil temperature | gas and thermal model | °C |
| Mean piston speed, peak piston acceleration | geometry | m/s, g |
| Spark, CA50, burn duration, knock index | combustion model | ° |
| Residual gas fraction | burned mass at intake closing / total | % |
| Sound level | RMS at 1 m, A-weighted | dB |

Live graphs: pressure against crank angle, pressure against volume (log option), valve lift with intake and exhaust mass flow, torque and power against rpm (kept from sweeps for comparison), sound spectrum with engine orders marked, energy balance (work, coolant, exhaust, friction).

Average torque and power over whole cycles only. Averaging over screen frames makes the needle shake.

## 10. Architecture

### 10.1 Threads

```
Main thread            Worker (WASM physics)                 AudioWorklet
UI, Three.js   ──►  reads controls from shared memory
               ◄──  writes snapshot + cycle table
                    writes audio layers to ring buffer  ──►  reads 128 frames, mixes, outputs
```

- The AudioWorklet handles 128 frames at a time, about 3 ms at 44.1 kHz, and missing that deadline causes glitches [S21]. So keep the physics in a Worker and only mix in the worklet.
- Use a lock-free ring buffer in a `SharedArrayBuffer`. That needs the page to be cross-origin isolated: send `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` [S22].
- The Worker fills the buffer to a target of about 20 to 40 ms, then waits with `Atomics.wait`. The audio clock drives the simulation. Never step physics from `requestAnimationFrame`.
- If the buffer runs low, drop to a cheaper detail level. If the tab is hidden, pause cleanly.

### 10.2 Detail levels

Measured on one core of a small cloud machine, native C, double precision, exhaust and intake fully in 1D [M]:

| Rate and cell size | F20C torque at 7,500 | Speed, 4 cyl | Speed, V8 |
|---|---|---|---|
| 192 kHz, 12.5 mm | 203.5 Nm | 0.29× real time | not run |
| 96 kHz, 25 mm | 202.6 Nm | about 0.95× | about 0.57× |
| 64 kHz, 40 mm | 201.2 Nm | 2.3× | 1.15× |
| 48 kHz, 50 mm | 200.6 Nm | 3.3× | 1.8× |

Torque changes by under 2% from finest to coarsest, so **run live at 48 kHz and 50 mm** and use 96 kHz and 25 mm for offline rendering and tests. WASM will be slower than native [K], so optimise in this order: single precision, SIMD with several pipes side by side, muffler pipes at coarser cells, then waveguides (7.8) for V10 and larger.

### 10.3 Folder structure

```
core/       physics in C: gas.c valve.c pipe.c combustion.c friction.c crank.c turbo.c rotary.c twostroke.c
core/test/  native unit tests, runs without a browser
audio/      worklet, layers, resonators, reverb, limiter
render/     geometry builders, kinematics, materials
ui/         controls, gauges, graphs
presets/    one JSON file per engine
tools/      offline sweep and WAV render, spectrum check
```

### 10.4 Preset schema

```ts
interface EnginePreset {
  id: string; name: string;
  kind: "piston4" | "piston2" | "wankel" | "opposed";
  ignition: "si" | "ci" | "hcci" | "spcci";
  geometry: { bore: number; stroke: number; rod: number; compression: number; pinOffset?: number };  // m
  cylinders: { bankAngle: number; firingAngle: number; bankIndex: number; axial: number;
               headerLength: number }[];                                                            // deg, m
  valves: { intake: ValveSet; exhaust: ValveSet; profiles: CamProfile[]; switchRpm?: number; floatRpm: number };
  intake: { runnerLength: number; runnerDiameter: number; plenumVolume: number; throttleDiameter: number };
  exhaust: ExhaustNode[];            // graph: pipe | volume | turbine | catalyst | resonator | outlet
  induction: { type: "na" | "turbo" | "roots" | "screw" | "centrifugal"; [k: string]: unknown };
  fuel: { type: string; lambdaFull: number; injection: "port" | "direct" };
  combustion: { ca50: number; burnBase: number; burnPerKrpm: number; variation: number };
  limits: { idle: number; redline: number; limiter: "fuel" | "spark" };
  inertia: number; frictionScale: number;
  reference: { torque: [rpm: number, nm: number][]; power: [rpm: number, kw: number][]; source: string };
}
```

Validate presets on load. Reject firing angles that do not span 720° (360° for two-strokes), and warn if mean piston speed at the redline exceeds 27 m/s.

## 11. Presets and reference results

### 11.1 Published against model

Full throttle, 96 kHz, 25 mm cells, 25 °C, 101.3 kPa [M].

| Engine | Rpm | Published | Model | Error |
|---|---|---|---|---|
| Honda F20C 2.0 I4 (Europe/US, 11.0:1) [S23] | 7,500 | 208 Nm | 202.6 Nm | −3% |
| | 8,300 | about 177 kW | 166.3 kW | −6% |
| GM LS3 6.2 cross-plane V8 [S24] | 4,600 | 575 Nm | 578.5 Nm | +1% |
| | 5,900 | 321 kW | 322.2 kW | 0% |
| Ford Voodoo 5.2 flat-plane V8 [S25] | 4,750 | 581 Nm | 547.6 Nm | −6% |
| | 7,500 | 392 kW | 375.7 kW | −4% |
| Toyota 2JZ-GTE 3.0 I6 turbo, US [S26] | 4,000 | 427 Nm | 440.4 Nm | +3% |
| | 5,600 | about 239 kW | 244.3 kW | +2% |
| 2.0 I4 turbo diesel, VW 150 PS class (target [K]) | 1,750 | 340 Nm | 348.4 Nm | +2% |
| | 3,500 | 110 kW | 116.5 kW | +6% |

**How to read this.** For the three naturally aspirated engines I tuned the numbers makers do not publish (runner and header sizes, seat-to-seat cam timing, friction scale) to hit these same points. So the table shows the model can reproduce real engines with sensible inputs. It does not prove it predicts an unknown engine this well. Points away from the published peaks are unverified. The turbo engines run at fixed boost.

### 11.2 Key inputs

| | F20C | LS3 | Voodoo | 2JZ-GTE | Diesel |
|---|---|---|---|---|---|
| Bore × stroke mm | 87 × 84 | 103.25 × 92 | 94 × 93 | 86 × 86 | 81 × 95.5 |
| Rod mm | 153 | 153.9 | 150.7 | 142 | 144 |
| Compression | 11.0 | 10.7 | 12.0 | 8.5 | 16.2 |
| Valve lift in / ex mm | 12.65 / 11.66 | 14.0 / 13.3 | 14 / 14 | 8.3 / 8.4 | 8.5 / 8.5 |
| Valve diameter in / ex mm | 36 / 31 | 55 / 40.4 | 38.3 / 32.3 | 33.6 / 29 | 26.5 / 24.5 |
| Friction scale (tuned) | 0.75 | 0.80 | 0.75 | 1.0 | 1.1 |
| Limiter rpm | 9,000 | 6,600 | 8,250 | 6,800 | 5,000 |

Sourced values: F20C bore, stroke, rod, compression, lift [S23]. LS3 bore, stroke, compression, lift, valve sizes [S24]. Voodoo bore, stroke, compression, lift, rev limit [S25]. 2JZ bore, stroke, compression, firing order [S26]. Treat the rest as [K] or [T]. Complete inputs are in `engine_ref.c`, including the `calibrate()` function.

### 11.3 Secondary values to match

| Case | VE | Peak pressure | BSFC | Efficiency |
|---|---|---|---|---|
| F20C 2,500 | 0.880 | 66 bar | 250 g/kWh | 33.6% |
| F20C 7,500 | 1.059 | 77 bar | 277 g/kWh | 30.3% |
| LS3 4,600 | 0.980 | 71 bar | 277 g/kWh | 30.3% |
| Voodoo 7,500 | 1.006 | 80 bar | 288 g/kWh | 29.2% |
| 2JZ 5,600 | 1.580 | 79 bar | 327 g/kWh | 25.7% |
| Diesel 1,750 | 1.944 | 144 bar | 202 g/kWh | 41.8% |

The diesel's efficiency and peak pressure are on the optimistic and low side respectively. Improve its combustion model before trusting those two.

### 11.4 Presets to add

Rotary (Renesis, 5.3), flat-4 with unequal headers, inline-5 turbo, inline-3 turbo, 270° parallel twin, 45° V-twin, flat-6, V10 72°, V10 90° uneven, V12, tuned two-stroke single, Miller-cycle hybrid engine, truck inline-6 diesel. Find published torque and power for each and record the source in the preset.

## 12. Tests

Automate these. They catch most mistakes. On the reference kernel I ran 6, 7, 10 and 11 (and 8 only at fixed rpm). The limits in the others are targets, so if the port fails one, check the reference kernel too before assuming the port is wrong.

**Physics**
1. Motoring with valves shut, no heat loss, no friction: net work over a cycle under 0.5% of compression work.
2. Mass balance: air in plus fuel in equals exhaust out within 0.5% over 20 cycles.
3. Sealed pipe with a pressure pulse: arrival time matches the speed of sound within 2%.
4. Closed-open pipe: first resonance within 5% of `c/(4·(L + 0.6·radius))` once you add the end correction to the length.
5. Open end reflects a pulse with inverted sign and over 90% amplitude at low frequency. This catches the boundary bug in 3.6.
6. All rows of 11.1 within ±3% of the **model** column.
7. Halving cell size and time step changes torque by under 2%.
8. Closed throttle idles between 700 and 1,000 rpm for 60 simulated seconds without stalling.
9. Rpm steps from 500 to redline, throttle steps 0 to 1 and back: no NaN, no negative pressure.
10. Rotary volume curve matches the formula in 5.3, swept volume 654.7 cc.

**Sound**

11. Order content at 3,000 rpm matches the table in 7.2: strongest orders the same, even-firing engines show no half orders when variation is off.
12. Rpm sweep: orders appear as straight lines in a spectrogram. Mirrored lines mean aliasing.
13. No clicks on start, stop, preset change or gear change (largest sample step under a set limit).
14. Ten minutes with no buffer underruns on a mid-range laptop.
15. Blind listening with a human. Automated tests cannot tell you it sounds good.

**Animation**

16. Piston height from the renderer equals the volume function in physics within 0.1 mm.
17. Shared crank pins really coincide for all V presets.
18. Pistons never touch valves. Report minimum clearance.
19. Flash on screen and pressure rise in sound within 30 ms at 600 rpm.

## 13. Milestones

| # | Build | Done when |
|---|---|---|
| 1 | Port `engine_ref.c` into modules with native tests | Tests 1 to 7 pass |
| 2 | WASM, Worker, ring buffer, worklet. One preset at fixed rpm | Clean sound in the browser |
| 3 | Crank dynamics, starter, idle control, limiter, free rev | Start, idle, rev, stop. Test 8 |
| 4 | Layered sound, spatial outlets, mechanical layer, limiter | Tests 11 to 14 |
| 5 | Procedural 3D inline engine with slow motion | Tests 16 to 19 |
| 6 | All piston layouts from section 6, V and flat cutaways | Test 17 for every layout |
| 7 | Gauges, graphs, dyno sweep, energy balance | 11.1 reproduced from the UI |
| 8 | Turbo shaft, wastegate, surge, superchargers | Boost lag visible and audible |
| 9 | Knock, temperatures, ECU detail, pops, variation | Low octane plus advance knocks |
| 10 | Diesel polish, rotary, two-stroke | One checked preset each |
| 11 | Engine builder UI, save and load, WAV export | A custom engine runs with no code change |
| 12 | Optimise, test on phone and laptop | 60 fps, no underruns |

Stop after milestones 4, 7 and 11 for the user to listen and look.

## 14. Mistakes to avoid

1. Ordinary flux at pipe ends (3.6). Symptom: power collapses at high rpm and the exhaust sounds flat.
2. Playing pressure instead of the derivative of mass flow.
3. Summing both exhaust banks into one mono point.
4. Constant gamma of 1.4 or 100% combustion efficiency.
5. Mixing cam duration standards.
6. Straight-line throttle area.
7. Driving physics from the display frame rate.
8. Drawing real-time crank motion with no slow mode or blur.
9. Treating a clean, perfectly repeating cycle as realism. Real cycles vary.
10. Reusing a constant from another simulator without checking. For example, engine-sim's default petrol energy is 48.1 MJ/kg, higher than the usual 42 to 44, because its other factors make up for it.
11. Applying friction as a fixed-sign torque at zero speed.
12. Allocating memory in the audio callback.

## 15. Sources

| # | Source |
|---|---|
| S1 | Toman and Brankov 2018, Chen-Flynn constants: https://kones.eu/ep/2018/vol25/no3/459-466_J_O_KONES_2018_NO._3_VOL._25_iSSN_1231-4005_Toman.pdf |
| S2 | Same constants used with GT-Power: https://www.sciencedirect.com/science/article/am/pii/S0016236119320976 |
| S3 | Douaud-Eyzat correlation in ANSYS Fluent guide: https://www.sharcnet.ca/Software/Fluent6/html/ug/node750.htm |
| S4 | Wankel geometry equations: https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/11557404 |
| S5 | Mazda rotor radius and eccentricity: https://wikipedia.com/wiki/Mazda_13B |
| S6 | Mazda RX-8 workshop manual, 13B-MSP: https://www.foxed.ca/rx7manual/2003mazdarx8/esicont/en/srvc/html/BHE010002000T04.html |
| S7 | Mazda technical review 2003, Renesis: https://origin.wwwmazdacom.mazda.com/globalassets/en/assets/innovation/technology/gihou/2003/files/2003_no002.pdf |
| S8 | Firing order lists: https://www.Wikipedia.org/wiki/Firing_order and https://www.motor-car.net/innovation/engine-components/item/14957-firing-order |
| S9 | Geely 48.41%: https://dieselnet.com/news/2026/04geely.php |
| S10 | Chery 48.57%: https://carnewschina.com/2026/06/26/not-just-evs-chinese-automakers-surpass-japan-in-traditional-powertrains-says-nikkei/ |
| S11 | Weichai 53.09%: https://dieselnet.com/news/2024/04weichai.php |
| S12 | Euro 7 dates and scope: https://resources.mouser.com/sensor/euro-7-a-guide-to-eu-vehicle-standards-in-2026 |
| S13 | Mazda on Skyactiv-Z: https://www.mazda.com/en/mazda-mirai-base/articles/20250319-multisolution-skyactivez/ |
| S14 | Range extenders: https://en.wikipedia.org/wiki/Range_extender |
| S15 | Voodoo bank alternation: https://www.streetmusclemag.com/?p=2255136 |
| S16 | engine-sim source code: https://github.com/ange-yaghi/engine-sim |
| S17 | ensim4: https://github.com/glouw/ensim4 |
| S18 | Baldan et al. 2015: https://core.ac.uk/download/53578982.pdf |
| S19 | engine-sound-generator: https://github.com/Antonio-R1/engine-sound-generator |
| S20 | Pulse-Train-Resonator model: https://arxiv.org/abs/2603.09391 |
| S21 | Chrome AudioWorklet patterns: https://developer.chrome.com/blog/audio-worklet-design-pattern |
| S22 | Cross-origin isolation for shared memory: https://dev.to/jsmanifest/javascript-atomics-and-sharedarraybuffer-in-2026-practical-patterns-for-cross-worker-state-2p07 |
| S23 | F20C: https://en.wikipedia.com/wiki/Honda_F20C_engine , https://hondanews.com/en-US/releases/release-5cf69ff7f30a01d81cc648004c34c870-honda-s2000-powertrain , https://www.s2000.club/OM/Honda%20F20C%20engine.pdf |
| S24 | LS3: https://gmauthority.com/blog/gm/gm-engines/ls3/ , https://www.chevrolet.com/performance/powertrain/engines/engine-redesign-2017/ls3 , https://www.corvetteactioncenter.com/specs/c6/2011-corvette/2011-corvette-ls3-engine.html |
| S25 | Voodoo: https://www.f150hub.com/specs/5.2-voodoo-flat-plane.html , https://www.wardsauto.com/news/archive-wards-ford-gt350-5-2l-a-road-map-for-future-engines/786931/ |
| S26 | 2JZ-GTE: https://mvpmotorsports.com/mkiv-tech-articles/2jz-general-engine-information , https://www.motorreviewer.com/engine.php?engine_id=147 |

Good books if you want more depth [K]: Heywood, *Internal Combustion Engine Fundamentals*. Blair, *Design and Simulation of Four-Stroke Engines* and *Design and Simulation of Two-Stroke Engines*. Winterbone and Pearson, *Theory of Engine Manifold Design*. Yamamoto, *Rotary Engine*.

**Not tested in the reference kernel:** knock, turbo shaft dynamics, two-stroke, rotary combustion, hydrogen, HCCI, cycle variation, crank dynamics and starting. Their equations are standard, but treat the first implementation as unproven until its tests pass.

## Appendix: using `engine_ref.c`

```
gcc -O3 -march=native -ffast-math engine_ref.c -o engine_ref -lm
./engine_ref                                   list presets
./engine_ref i4_f20c 7500 1                    full throttle at 7,500 rpm
./engine_ref v8_cross_ls3 3000 1 out.wav 3     also render 3 s of raw exhaust and intake sound
ICE_BANK=0 ./engine_ref v8_cross_ls3 3000 1 out.wav 3      listen to one bank only
ICE_OVR="Lin=0.35,ivc=65" ./engine_ref i4_f20c 7500 1      override inputs
ICE_FS=48000 ICE_DX=0.05 ./engine_ref i4_f20c 7500 1       change rate and cell size
```

It holds rpm fixed, so it is a test bench, not the finished simulator.
