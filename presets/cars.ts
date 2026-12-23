// The car around each engine, spec 4.6. [S] = looked up, from the maker unless another place is named, the rest [K]: typical published values from general knowledge, not looked up.
// mass with driver (75 kg), CdA = drag coefficient times frontal area, radius = rolling radius under load. to100 = published time from 0 to 100 km/h, only for the tests.
import type { Vehicle } from "./schema.ts";
type Row = [name: string, mass: number, cdA: number, radius: number, final: number, gears: number[], grip: number, to100: number, more?: Partial<Vehicle>];
const car = ([name, mass, dragArea, wheelRadius, final, gears, grip, , more]: Row): Vehicle => ({ name, mass, dragArea, wheelRadius, final, gears, grip, rolling: 0.012, efficiency: 0.92, shiftTime: 0.15, ...more });
const ZF: number[] = [5.25, 3.36, 2.172, 1.72, 1.316, 1, 0.822, 0.64]; // [S] BMW press kit T0285581EN, final drive of the 330i from cars-data.com and auto-data.net
/** grip in g: about 0.45 with driven front wheels, 0.65 to 0.75 rear, 0.95 all four, 0.9 for a motorcycle before its front wheel lifts */
export const ROWS: Record<string, Row> = {
  i4_f20c: ["Honda S2000", 1325, 0.62, 0.306, 4.756 /* 1.160 x 4.1 */, [3.133, 2.045, 1.481, 1.161, 0.971, 0.811] /* [S] Honda, 2002 */, 0.65, 6.2],
  i4_b48_20i: ["BMW 320i", 1545, 0.53, 0.318, 2.813, ZF, 0.65, 7.1, { shiftTime: 0 }],
  i4_b48_30i: ["BMW 330i", 1545, 0.53, 0.318, 2.813, ZF, 0.65, 5.8, { shiftTime: 0 }],
  i4_b48_35i: ["BMW M135i xDrive", 1600, 0.72, 0.309, 2.955, [5.25, 3.029, 1.95, 1.457, 1.221, 1, 0.809, 0.673], 0.95, 4.8, { shiftTime: 0, efficiency: 0.88 }],
  i4_prius: ["Toyota Prius, engine alone, with made-up gears", 1450, 0.55, 0.306, 3.9, [3.4, 2.1, 1.45, 1.1, 0.86, 0.7], 0.45, 0, { shiftTime: 0 }],
  i4_diesel: ["VW Golf 2.0 TDI", 1450, 0.6, 0.306, 3.45, [3.77, 1.96, 1.26, 0.87, 0.69, 0.57], 0.45, 8.6],
  i3_ecoboost: ["Ford Fiesta 1.0 EcoBoost", 1240, 0.66, 0.293, 3.82, [3.58, 1.93, 1.28, 0.95, 0.76], 0.45, 9.6],
  i5_audi_tfsi: ["Audi RS 3", 1595, 0.7, 0.313, 4.06, [3.56, 2.53, 1.59, 0.94, 0.72, 0.65, 0.54], 0.95, 4.1, { shiftTime: 0, efficiency: 0.88 }],
  i6_turbo_2jz: ["Toyota Supra Turbo", 1645, 0.64, 0.308, 3.266, [3.827, 2.36, 1.685, 1.312, 1, 0.793], 0.7, 5.1],
  i6_d13k: ["Volvo FH with a loaded trailer, 40 tonnes", 40000, 5.5, 0.492, 2.64, [14.94, 11.73, 9.04, 7.09, 5.54, 4.35, 3.44, 2.7, 2.08, 1.63, 1.27, 1], 0.3, 0, { shiftTime: 0.3, rolling: 0.006 }],
  v6_vq35: ["Nissan 350Z", 1540, 0.62, 0.329, 3.538, [3.794, 2.324, 1.624, 1.271, 1, 0.794], 0.65, 5.9],
  v8_cross_ls3: ["Chevrolet Corvette C6", 1535, 0.58, 0.331, 3.42, [2.97, 2.07, 1.43, 1, 0.84, 0.56] /* [S] Z51, corvsport.com, an enthusiast site */, 0.75, 4.3],
  v8_flat_voodoo: ["Ford Mustang Shelby GT350", 1780, 0.82, 0.335, 3.73, [3.25, 2.23, 1.61, 1.24, 1, 0.63], 0.75, 4.5],
  v10_s85: ["BMW M5 E60", 1830, 0.7, 0.331, 3.62, [3.99, 2.65, 1.81, 1.39, 1.16, 1, 0.83], 0.7, 4.7, { shiftTime: 0.08 }],
  v10_lfa: ["Lexus LFA", 1555, 0.65, 0.335, 3.42, [3.23, 2.19, 1.61, 1.23, 0.97, 0.8], 0.8, 3.7, { shiftTime: 0.15 }],
  v12_s70: ["McLaren F1", 1215, 0.57, 0.335, 2.37, [3.23, 2.19, 1.71, 1.39, 1.16, 0.93], 0.8, 3.4],
  flat4_ej257: ["Subaru Impreza WRX STI", 1580, 0.75, 0.309, 3.9, [3.636, 2.375, 1.761, 1.346, 1.062, 0.842], 0.95, 5.2, { efficiency: 0.86 }],
  flat6_gt3: ["Porsche 911 GT3", 1470, 0.63, 0.331, 3.44, [3.82, 2.26, 1.64, 1.29, 1.06, 0.88], 0.85, 4.1],
  v8_hellcat: ["Dodge Challenger Hellcat", 2100, 0.87, 0.349, 2.62, [4.71, 3.14, 2.1, 1.67, 1.29, 1, 0.84, 0.67], 0.75, 3.9, { shiftTime: 0 }],
  v8_lt4: ["Chevrolet Corvette Z06", 1673, 0.72, 0.333, 3.42, [2.66, 1.78, 1.3, 1, 0.74, 0.5], 0.85, 3.6],
  i4_tsi_twin: ["VW Golf GT 1.4 TSI", 1345, 0.68, 0.306, 3.8, [3.46, 2.09, 1.47, 1.1, 0.88, 0.73], 0.45, 7.9],
  r2_renesis: ["Mazda RX-8", 1465, 0.63, 0.313, 4.444, [3.76, 2.269, 1.645, 1.187, 1, 0.843], 0.65, 6.4],
  t1_rotax_max: ["Racing kart with driver", 165, 0.55, 0.135, 6.6, [1], 0.8, 0, { rolling: 0.025, efficiency: 0.95 }],
  i2_cp2: ["Yamaha MT-07", 257, 0.45, 0.313, 5.17 /* 1.925 x 2.6875 */, [2.846, 2.125, 1.632, 1.3, 1.091, 0.964], 0.85, 4, { shiftTime: 0.08, rolling: 0.015 }],
  v2_twincam96: ["Harley-Davidson Dyna", 375, 0.62, 0.32, 2.79, [3.34, 2.31, 1.72, 1.39, 1.18, 1], 0.8, 0, { rolling: 0.015 }],
  i4_ninja_h2: ["Kawasaki Ninja H2", 313, 0.36, 0.317, 3.79 /* 1.551 x 2.444 */, [3.188, 2.526, 2.045, 1.727, 1.524, 1.348], 0.95, 3, { shiftTime: 0.03 /* quick shifter */, rolling: 0.015 }],
};
export const CARS: Record<string, Vehicle> = Object.fromEntries(Object.entries(ROWS).map(([id, r]) => [id, car(r)]));
/** For engines from older files: a middle-sized car, geared so that it reaches 250 km/h in sixth. */
export const plainCar = (redline: number): Vehicle => ({ ...car(["Middle-sized car", 1500, 0.62, 0.316, 1, [3.6, 2.2, 1.5, 1.15, 0.92, 0.75], 0.65, 0]), final: Math.round(redline * Math.PI / 30 * 0.316 / (250 / 3.6) / 0.75 * 100) / 100 });
