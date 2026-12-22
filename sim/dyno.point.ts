export const DYNO_RATE = 48000; // Hz, sample rate of the sweep
export interface DynoPoint { rpm: number; torque: number /* Nm */; power: number /* W */; ve: number; pmax: number /* bar */; bsfc: number /* g/kWh */; boost: number /* bar */; texh: number /* K */; retard: number /* deg, timing taken back by the knock control */ }
