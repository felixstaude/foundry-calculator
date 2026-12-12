import { useState } from 'react';
import { useStore } from '../../state/store';
import { parseNumber } from '../format';

/** Optional non-negative number; an empty field means no limit. */
export function LimitInput(props: { value?: number; onChange(v: number | undefined): void; label: string; placeholder: string }) {
  const { value, onChange, label, placeholder } = props;
  const lang = useStore((s) => s.lang);
  const toText = (n?: number) => (n === undefined ? '' : String(Math.round(n * 1e4) / 1e4).replace('.', lang === 'de' ? ',' : '.'));
  const [text, setText] = useState(() => toText(value));
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    if (parseNumber(text) !== value) setText(toText(value));
  }
  const parsed = parseNumber(text);
  const invalid = text.trim() !== '' && (parsed === undefined || parsed < 0);
  const active = value !== undefined;

  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={label}
      aria-invalid={invalid}
      placeholder={placeholder}
      value={text}
      className={`w-16 rounded border bg-zinc-900 px-1.5 py-0.5 text-right text-xs tabular-nums placeholder:text-zinc-600 focus:outline-none ${
        invalid ? 'border-red-500' : active ? 'border-amber-600/70 text-amber-200' : 'border-zinc-700 focus:border-accent'
      }`}
      onChange={(e) => {
        setText(e.target.value);
        const n = parseNumber(e.target.value);
        if (e.target.value.trim() === '') {
          setSeen(undefined);
          onChange(undefined);
        } else if (n !== undefined && n >= 0) {
          setSeen(n);
          onChange(n);
        }
      }}
    />
  );
}
