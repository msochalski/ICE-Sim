// What the picture needs from any engine drawing.
import type * as T from "three";
import type { CycleTable } from "../sim/core.ts";
export type Housing = "cut" | "glass" | "none";
export interface Pose { /** one of the early samples of a blurred picture: slow things such as pipe colours stay as they are */ between?: boolean; deg: number /* crank angle, grows without limit */; table: CycleTable | null; running: boolean /* combustion is alive */; cam: number; plate: number; spark: number /* deg before top dead centre */; cranking: boolean; rpm: number; /** angle of every turbo shaft in degrees */ shafts: number[]; /** wastegate, 0 shut to 1 open */ gate: number; /** bar above the pressure outside, in the charge pipes */ boost: number; /** exhaust metal, K */ metal: number; /** at the tailpipes, 0..1 */ flames: number[]; /** 0..1 */ vapour: number; /** s, for things that move by themselves */ time: number }
export interface EngineModel {
  readonly root: T.Group; readonly bounds: { near: T.Box3; far: T.Box3 }; /** direction from which the whole engine is seen best */ readonly home: T.Vector3; /** the same for the picture with the whole exhaust */ readonly homeFar?: T.Vector3;
  pose(o: Pose): void; setHousing(h: Housing): void; setPipes(on: boolean): void; outline(far: boolean): T.Vector3[]; dispose(): void;
  boostBox(): { box: T.Box3; dir: T.Vector3; points: T.Vector3[] } | null; tailBox(): { box: T.Box3; dir: T.Vector3; points: T.Vector3[] } | null;
}
