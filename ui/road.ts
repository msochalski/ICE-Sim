// The car on the page: speed, gears, brake and hill, spec 4.6.
import type { SimClient } from "../sim/client.ts";
import type { EnginePreset } from "../presets/schema.ts";
import { plainCar } from "../presets/cars.ts";
const $ = <T extends HTMLElement = HTMLInputElement>(id: string) => document.getElementById(id) as unknown as T;
const put = (id: string, s: string) => { const e = $<HTMLElement>(id); if (e.textContent !== s) e.textContent = s; };
export class Road {
  on = false; private sim: SimClient; private p!: EnginePreset; private asked = 1; private braking = false;
  constructor(sim: SimClient) {
    this.sim = sim; $("gearAuto").onchange = () => { this.asked = this.gear(); this.send(); };
    $<HTMLButtonElement>("gearUp").onclick = () => this.shift(1); $<HTMLButtonElement>("gearDown").onclick = () => this.shift(-1); $("slope").oninput = () => this.send();
    for (const id of ["brake", "quickBrake"]) { const b = $<HTMLButtonElement>(id); b.onpointerdown = e => { b.setPointerCapture(e.pointerId); this.brake(true); }; b.onpointerup = b.onpointercancel = () => this.brake(false); b.oncontextmenu = e => e.preventDefault();
      b.onkeydown = e => { if ((e.code === "Space" || e.code === "Enter") && !e.repeat) { e.preventDefault(); this.brake(true); } }; b.onkeyup = e => { if (e.code === "Space" || e.code === "Enter") this.brake(false); }; }
  }
  engine(p: EnginePreset, kept: boolean) { this.p = p; if (!kept) this.asked = 1; const car = p.vehicle ?? plainCar(p.limits.redline); put("carName", `${car.name}, ${Math.round(car.mass)} kg with driver.`); if (this.on) this.send(); }
  mode(on: boolean) { if (on !== this.on) { this.asked = 1; this.brake(false); } this.on = on; $<HTMLElement>("road").hidden = $<HTMLElement>("quickBrake").hidden = !on; this.send(); }
  /** Again after every start of the engine, because the calculation may be new. */
  send() { this.sim.control("autoShift", +$("gearAuto").checked); if (!$("gearAuto").checked) this.sim.control("gear", this.asked); this.sim.control("slope", +$("slope").value / 100); this.sim.control("brake", +this.braking); put("slopeOut", `${$("slope").value}%`); }
  private gear() { return Math.round(this.sim.get("gear")); }
  /** Changing by hand switches the automatic off. */
  shift(d: number) { if (!this.on) return; const n = (this.p.vehicle ?? plainCar(this.p.limits.redline)).gears.length, auto = $("gearAuto"); if (auto.checked) { auto.checked = false; this.asked = this.gear(); } this.asked = Math.min(n, Math.max(0, this.asked + d)); this.send(); }
  brake(x: boolean) { this.braking = x && this.on; for (const id of ["brake", "quickBrake"]) $<HTMLElement>(id).classList.toggle("on", this.braking); this.sim.control("brake", +this.braking); }
  get speed() { return `${Math.round(this.sim.get("speed") * 3.6)}`; }
  frame() {
    if (!this.on) return; const v = (k: "gear" | "to100" | "speed" | "fuelRate") => this.sim.get(k), g = this.gear(), auto = $("gearAuto").checked, kmh = v("speed") * 3.6, t = v("to100");
    put("carSpeed", this.speed); put("carGear", g ? String(g) : "N"); put("carWish", !auto && g !== this.asked ? `${this.asked || "N"} goes in when the car is slow enough` : ""); put("carSprint", t ? `${t.toFixed(1)} s` : "\u2013");
    const density = this.p.ignition === "ci" ? 0.835 : 0.745 /* kg per litre */, use = v("fuelRate") * 3600 / density / kmh * 100; put("carUse", kmh > 5 ? use < 99 ? use.toFixed(1) : "99+" : "\u2013");
  }
}
