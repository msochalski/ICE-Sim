// Crank layouts and firing orders, spec section 6. Everything follows from bank angle and firing angle:
// pin angle = bank - firing (mod 360), local crank angle = crank - firing (mod 720).
export interface Layout {
  id: string; name: string; order: number[] /* cylinder numbers in firing order */; gaps: number[] /* deg between firings, repeating */;
  bank: number[] /* deg, one per cylinder, or repeating */; perBank: boolean /* true: one whole bank is numbered first */;
  /** pin angles, and first and second order forces and moments as printed in the table, for the tests */
  pins: number[]; shake: [number, number, number, number]; paired: boolean /* two cylinders share each crank pin */;
}
const L = (id: string, name: string, order: string, gaps: number[], bank: number[], pins: number[], shake: [number, number, number, number], paired = false, perBank = false): Layout =>
  ({ id, name, order: order.split("-").map(Number), gaps, bank, pins, shake, paired, perBank });
const both = (p: number[]) => [...p, ...p];
export const LAYOUTS: Layout[] = [
  L("i1", "Single", "1", [720], [0], [0], [1, 1, 0, 0]),
  L("i2_360", "Inline-2, 360\u00b0 crank", "1-2", [360], [0], [0, 0], [2, 2, 0, 0]),
  L("i2_180", "Inline-2, 180\u00b0 crank", "1-2", [180, 540], [0], [0, 180], [0, 2, 1, 0]),
  L("i2_270", "Inline-2, 270\u00b0 crank", "1-2", [270, 450], [0], [0, 90], [1.41, 0, 0.71, 1]),
  L("v2_45", "V2, 45\u00b0", "1-2", [315, 405], [22.5, -22.5], [22.5, 22.5], [1.71, 1.31, 0, 0], true),
  L("v2_90", "V2, 90\u00b0", "1-2", [270, 450], [45, -45], [45, 45], [1, 1.41, 0, 0], true),
  L("i3", "Inline-3", "1-3-2", [240], [0], [0, 240, 120], [0, 0, 1.73, 1.73]),
  L("i4", "Inline-4", "1-3-4-2", [180], [0], [0, 180, 180, 0], [0, 4, 0, 0]),
  L("i4_cross", "Inline-4, cross-plane", "1-3-2-4", [270, 180, 90, 180], [0], [0, 270, 90, 180], [0, 0, 3.16, 0]),
  L("flat4", "Flat-4", "1-3-2-4", [180], [-90, 90], [270, 90, 90, 270], [0, 0, 0, 1]),
  L("i5", "Inline-5", "1-2-4-5-3", [144], [0], [0, 216, 144, 72, 288], [0, 0, 0.45, 4.98]),
  L("i6", "Inline-6", "1-5-3-6-2-4", [120], [0], [0, 240, 120, 120, 240, 0], [0, 0, 0, 0]),
  L("v6_60", "V6, 60\u00b0", "1-2-3-4-5-6", [120], [-30, 30], [330, 270, 90, 30, 210, 150], [0, 0, 1.5, 1.5]),
  // The spec prints the odd cylinders of the GM engines (this row, the next one and the cross-plane V8s) on the wrong side. Its angles put cylinders 1 and 8 of the V8 on one pin,
  // at opposite ends of the crank. With the sides swapped the pairs are 1-2, 3-4 and so on, as built. The uneven V6 also needs its two gaps the other way round.
  L("v6_90", "V6, 90\u00b0, split pins", "1-6-5-4-3-2", [120], [45, -45], [45, 75, 285, 315, 165, 195], [0, 0, 2.12, 2.12]),
  L("v6_90_odd", "V6, 90\u00b0, uneven firing", "1-6-5-4-3-2", [150, 90], [45, -45], [45, 45, 285, 285, 165, 165], [0, 0, 1.73, 2.45], true),
  L("flat6", "Flat-6", "1-6-2-4-3-5", [120], [-90, 90], [270, 30, 150, 90, 210, 330], [0, 0, 0, 0], false, true),
  L("v8_ls", "V8 cross-plane, GM LS order", "1-8-7-2-6-5-4-3", [90], [45, -45], [45, 45, 135, 135, 315, 315, 225, 225], [0, 0, 3.16, 0], true),
  L("v8_sbc", "V8 cross-plane, older GM order", "1-8-4-3-6-5-7-2", [90], [45, -45], [45, 45, 135, 135, 315, 315, 225, 225], [0, 0, 3.16, 0], true),
  L("v8_voodoo", "V8 flat-plane, Ford Voodoo", "1-5-4-8-3-7-2-6", [90], [-45, 45], both([315, 135, 315, 135]), [0, 5.66, 2, 0], true, true),
  L("v8_ferrari", "V8 flat-plane, Ferrari", "1-5-3-7-4-8-2-6", [90], [-45, 45], both([315, 135, 135, 315]), [0, 5.66, 0, 0], true, true),
  L("v10_72", "V10, 72\u00b0", "1-6-5-10-2-7-3-8-4-9", [72], [-36, 36], both([324, 36, 252, 108, 180]), [0, 0, 6.52, 0.5], true, true),
  L("v10_90", "V10, 90\u00b0, uneven firing", "1-6-5-10-2-7-3-8-4-9", [90, 54], [-45, 45], both([315, 27, 243, 99, 171]), [0, 0, 4.98, 0.64], true, true),
  L("v12_60", "V12, 60\u00b0", "1-7-5-11-3-9-6-12-2-8-4-10", [60], [-30, 30], both([330, 210, 90, 90, 210, 330]), [0, 0, 0, 0], true, true),
];
export interface Place { bankAngle: number; firingAngle: number; bankIndex: number; axial: number }
/** The numbers a preset stores per cylinder. */
export function placeCylinders(l: Layout): Place[] {
  const n = l.order.length, fire = new Array<number>(n); let a = 0; l.order.forEach((c, k) => { fire[c - 1] = a; a += l.gaps[k % l.gaps.length]; });
  return fire.map((firingAngle, i) => { const two = l.bank.length > 1, bankIndex = !two ? 0 : l.perBank ? +(i >= n / 2) : i % 2;
    return { bankAngle: l.bank[two ? bankIndex : 0], firingAngle, bankIndex, axial: !two ? i : l.perBank ? i % (n / 2) : i >> 1 }; });
}
export const layoutOf = (id: string) => { const l = LAYOUTS.find(x => x.id === id); if (!l) throw new Error(`no layout ${id}`); return l; };
