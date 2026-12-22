// Fuels one can fill in, spec 2.6 [K]. Changing the fuel changes knock, heat, mixture and how much the charge is cooled.
import type { EnginePreset } from "./schema.ts";
import type { Settings } from "../sim/core.ts";
export interface Fuel { id: string; name: string; octane: number /* RON */; lhv: number /* J/kg */; stoichAFR: number; latent: number /* J/kg to evaporate it */ }
const petrol = (octane: number, name: string): Fuel => ({ id: `ron${octane}`, name, octane, lhv: 42.9e6, stoichAFR: 14.6, latent: 350e3 });
export const FUELS: Fuel[] = [petrol(80, "80 octane, very poor petrol"), petrol(87, "87 octane, poor petrol"), petrol(91, "91 octane, Normal"), petrol(95, "95 octane, Super"), petrol(98, "98 octane, Super Plus"), petrol(102, "102 octane, racing petrol"),
  { id: "e85", name: "E85, 85% ethanol", octane: 105, lhv: 29.2e6, stoichAFR: 9.8, latent: 840e3 }];
/** RON on the filler cap or in the handbook, from general knowledge [K]. All others 95. */
const RON98 = ["i4_f20c", "v8_flat_voodoo", "i4_b48_30i", "i4_b48_35i", "i5_audi_tfsi", "v10_s85", "v10_lfa", "v12_s70", "flat4_ej257", "flat6_gt3", "i4_tsi_twin", "v6_vq35"];
export const recommended = (id: string) => (RON98.includes(id) ? 98 : 95);
export const fuelOf = (p: EnginePreset) => FUELS.find(f => f.octane === (p.fuel.octane ?? 95)) ?? FUELS[3];

/** What the core has to know about a fuel. Petrol keeps the heating value of the preset, only its octane number changes. */
export function fuelSettings(p: EnginePreset, f: Fuel): Settings { const q = p.fuel, own = f.id !== "e85"; return { octane: f.octane, lhv: own ? q.lhv : f.lhv, stoich: own ? q.stoichAFR : f.stoichAFR, latent: own ? q.latent ?? f.latent : f.latent }; }
