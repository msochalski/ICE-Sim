// What can be tuned by ear. Every value is a factor on the constant in core/sound.c, so 1 is the starting sound.
// index = position in the table K of core/sound.c, -1 = handled by the mixer.
export type TuneKey = "bass" | "rasp" | "edge" | "crisp" | "hiss" | "hissTone" | "ring" | "intakeHiss" | "intakeTone" | "knock" | "valves" | "slap" | "injectors" | "chain" | "starter";
export type Tuning = Partial<Record<TuneKey, number>>;
export interface Knob { key: TuneKey; index: number; label: string; hint: string; off: boolean } // off = the lowest position is silence
export const KNOBS: [string, Knob[]][] = [
  ["Exhaust", [
    { key: "bass", index: -1, label: "Bass", hint: "Everything below about 120 Hz", off: true },
    { key: "rasp", index: 13, label: "Rasp", hint: "Pulses that get straight through the muffler", off: true },
    { key: "edge", index: 0, label: "Edge under load", hint: "Harder pulses at full throttle. Needs some rasp", off: true },
    { key: "crisp", index: 14, label: "Crispness", hint: "How sharp each pulse leaves the pipe. Mostly at idle", off: false },
    { key: "ring", index: 4, label: "Metal ring", hint: "The muffler shell sounding along. Also fills the low middle", off: true },
    { key: "hiss", index: 1, label: "Gas hiss", hint: "Rushing noise inside each pulse", off: true },
    { key: "hissTone", index: 2, label: "Hiss tone", hint: "Dull to bright. Needs more gas hiss first", off: false },
  ]],
  ["Intake", [
    { key: "intakeHiss", index: 5, label: "Air hiss", hint: "Air rushing past the throttle", off: true },
    { key: "intakeTone", index: 6, label: "Tone", hint: "Dull to bright", off: false },
  ]],
  ["Engine block", [
    { key: "knock", index: 16, label: "Combustion knock", hint: "The main sound of a diesel", off: true },
    { key: "valves", index: 7, label: "Valve ticking", hint: "Grows with engine speed", off: true },
    { key: "slap", index: 9, label: "Piston slap", hint: "Dull knock after each firing", off: true },
    { key: "injectors", index: 8, label: "Injector ticking", hint: "Only engines with direct injection have it", off: true },
    { key: "chain", index: 11, label: "Timing chain", hint: "Whirr that follows engine speed", off: true },
    { key: "starter", index: 12, label: "Starter motor", hint: "Whine while cranking", off: true },
  ]],
];
export const ALL_KNOBS = KNOBS.flatMap(([, k]) => k);
/** Slider positions: 16 steps down to a sixteenth, 16 steps up to sixteen times, and one more step down for off. */
export const STEPS = 16;
export const factorOf = (pos: number) => (pos < -STEPS ? 0 : Math.pow(2, pos / 4));
export const posOf = (f: number) => (f <= 0 ? -STEPS - 1 : Math.max(-STEPS, Math.min(STEPS, Math.round(4 * Math.log2(f)))));
