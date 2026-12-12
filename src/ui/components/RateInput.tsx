import { useState } from 'react';
import { parseNumber } from '../format';
import { useStore } from '../../state/store';

/** Decimal input that keeps the user's text while typing and commits valid, non-negative values. */
export function RateInput({ value, onChange, label }: { value: number; onChange(v: number): void; label: string }) {
  const lang = useStore((s) => s.lang);
  const toText = (n: number) => String(Math.round(n * 1e4) / 1e4).replace('.', lang === 'de' ? ',' : '.');
  const [text, setText] = useState(() => toText(value));
  // Follow outside changes (e.g. a shared link) without clobbering what is being typed.
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    if (parseNumber(text) !== value) setText(toText(value));
  }
  const parsed = parseNumber(text);
  const invalid = parsed === undefined || parsed < 0;

  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={label}
      aria-invalid={invalid}
      value={text}
      className={`w-20 rounded border bg-zinc-900 px-2 py-1 text-right text-sm tabular-nums focus:outline-none ${
        invalid ? 'border-red-500' : 'border-zinc-700 focus:border-accent'
      }`}
      onChange={(e) => {
        setText(e.target.value);
        const n = parseNumber(e.target.value);
        if (n !== undefined && n >= 0) {
          setSeen(n);
          onChange(n);
        }
      }}
    />
  );
}
