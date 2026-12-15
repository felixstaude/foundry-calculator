import type { SolarStorage } from './model';

/** Panel output over the day: [seconds since sunrise, kW], linear in between, 0 after the last point. */
export type SolarProfile = [number, number][];

export interface SolarNight {
  /** Panels that make the demand's energy over one game day. */
  panels: number;
  /** Batteries that carry the demand through the night and the weak hours at dawn and dusk. */
  batteries: number;
  /** Panels per battery, for any demand. */
  panelsPerBattery: number;
  /** Output of all panels at noon. */
  peakKW: number;
}

/** Output curve of one panel: from the export, else `outputKW` for the whole time of sun. */
export function panelProfile(storage: SolarStorage, panelId: string, outputKW: number): SolarProfile {
  return storage.profiles?.[panelId] ?? [
    [0, outputKW],
    [storage.daySec, outputKW],
  ];
}

/** Panel output `sec` seconds after sunrise. */
function outputAt(profile: SolarProfile, sec: number): number {
  const last = profile[profile.length - 1];
  if (!last || sec > last[0]) return 0;
  for (let i = 1; i < profile.length; i++) {
    const [t0, p0] = profile[i - 1];
    const [t1, p1] = profile[i];
    if (sec <= t1) return t1 > t0 ? p0 + ((p1 - p0) * (sec - t0)) / (t1 - t0) : p1;
  }
  return last[1];
}

const STEP_SEC = 0.25;

/**
 * Solar around the clock for a constant demand. Panels must make the whole day's energy; batteries must hold the
 * largest shortfall over the day (night plus the hours a fixed panel delivers below the demand). The game has no
 * battery charge limit, so only the stored energy counts.
 */
export function solarNight(demandKW: number, profile: SolarProfile, capacityKJ: number, s: Pick<SolarStorage, 'daySec' | 'nightSec'>): SolarNight {
  const cycle = s.daySec + s.nightSec;
  // Energy of one panel per day and the largest dip below its own average, per panel (scales linearly).
  let energy = 0;
  for (let t = 0; t < cycle; t += STEP_SEC) energy += outputAt(profile, t + STEP_SEC / 2) * STEP_SEC;
  const average = energy / cycle;
  // Running surplus of one panel against a demand of its average output; over two days to cover the wrap at night.
  let sum = 0;
  let high = 0;
  let deficit = 0;
  for (let t = 0; t < 2 * cycle; t += STEP_SEC) {
    sum += (outputAt(profile, (t % cycle) + STEP_SEC / 2) - average) * STEP_SEC;
    high = Math.max(high, sum);
    deficit = Math.max(deficit, high - sum);
  }
  const panels = average > 0 ? demandKW / average : 0;
  const storedKJ = panels * deficit;
  const peak = Math.max(0, ...profile.map(([, kW]) => kW));
  return {
    panels,
    batteries: storedKJ / capacityKJ,
    panelsPerBattery: deficit > 0 ? capacityKJ / deficit : Infinity,
    peakKW: panels * peak,
  };
}
