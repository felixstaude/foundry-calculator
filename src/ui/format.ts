import { useMemo } from 'react';
import { wholeMachines } from '../core/machines';
import type { Lang } from '../i18n';
import { useStore } from '../state/store';

const formatters = new Map<string, Intl.NumberFormat>();

function formatter(lang: Lang, digits: number): Intl.NumberFormat {
  const key = `${lang}:${digits}`;
  let f = formatters.get(key);
  if (!f) {
    f = new Intl.NumberFormat(lang === 'de' ? 'de-DE' : 'en-US', { maximumFractionDigits: digits });
    formatters.set(key, f);
  }
  return f;
}

/** Locale-aware number: at most 2 decimals, thousands separators, "<0.01" for tiny positive values. */
export function formatNumber(n: number, lang: Lang, digits = 2): string {
  if (!Number.isFinite(n)) return '–';
  const min = 10 ** -digits;
  if (n > 0 && n < min) return `<${formatter(lang, digits).format(min)}`;
  // Fewer decimals for large values keeps columns compact.
  const d = Math.abs(n) >= 1000 ? 0 : Math.abs(n) >= 100 ? Math.min(digits, 1) : digits;
  return formatter(lang, d).format(n);
}

/** Exact machine count with 2 decimals plus the rounded-up building count, e.g. "3.42 (4)". */
export function formatMachines(n: number, lang: Lang): string {
  const exact = formatter(lang, 2).format(n);
  const ceil = wholeMachines(n);
  return Math.abs(n - ceil) < 1e-4 ? formatter(lang, 0).format(ceil) : `${exact} (${ceil})`;
}

/** Share of the built machines' capacity that is used (exact / built), e.g. "86 %". */
export function formatUtilization(exact: number, built: number, lang: Lang): string {
  if (built <= 0) return '–';
  const f = new Intl.NumberFormat(lang === 'de' ? 'de-DE' : 'en-US', { style: 'percent', maximumFractionDigits: 0 });
  return f.format(Math.min(1, exact / built));
}

/** Power with a unit: kW below 1 MW, MW below 1 GW, GW above. */
export function formatPower(kW: number, lang: Lang): string {
  if (kW >= 1e6) return `${formatNumber(kW / 1e6, lang)} GW`;
  return kW >= 1000 ? `${formatNumber(kW / 1000, lang)} MW` : `${formatNumber(kW, lang, 0)} kW`;
}

/** Stored energy with a unit: kJ given, shown as MJ or GJ. */
export function formatEnergy(kJ: number, lang: Lang): string {
  if (kJ >= 1e6) return `${formatNumber(kJ / 1e6, lang)} GJ`;
  return kJ >= 1000 ? `${formatNumber(kJ / 1000, lang)} MJ` : `${formatNumber(kJ, lang, 0)} kJ`;
}

/** Parses user input; accepts both "1.5" and "1,5". */
export function parseNumber(text: string): number | undefined {
  const s = text.trim().replace(/\s/g, '').replace(',', '.');
  if (!s) return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}

/** Number formatter bound to the current language. */
export function useFormat() {
  const lang = useStore((s) => s.lang);
  return useMemo(
    () => ({
      num: (n: number) => formatNumber(n, lang),
      machines: (n: number) => formatMachines(n, lang),
      power: (kW: number) => formatPower(kW, lang),
      energy: (kJ: number) => formatEnergy(kJ, lang),
      lang,
    }),
    [lang],
  );
}
