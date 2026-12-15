import type { SolarStorage } from './model';

export interface SolarNight {
  /** Panel output to plan with: the demand plus what charges the batteries during the day. */
  panelKW: number;
  /** Part of panelKW that goes into the batteries. */
  chargeKW: number;
  /** Batteries that carry the demand through the night. */
  batteries: number;
  /** Panels per battery, for any demand. */
  panelsPerBattery: number;
}

/**
 * Solar around the clock: panels deliver `panelOutputKW` only for `daySec`, the batteries carry the demand
 * through `nightSec`. Ignores dawn and dusk and the battery's charge rate (neither is in the export).
 */
export function solarNight(demandKW: number, panelOutputKW: number, capacityKJ: number, s: Pick<SolarStorage, 'daySec' | 'nightSec'>): SolarNight {
  const panelKW = (demandKW * (s.daySec + s.nightSec)) / s.daySec;
  return {
    panelKW,
    chargeKW: panelKW - demandKW,
    batteries: (demandKW * s.nightSec) / capacityKJ,
    panelsPerBattery: (capacityKJ * (s.daySec + s.nightSec)) / (panelOutputKW * s.daySec * s.nightSec),
  };
}
