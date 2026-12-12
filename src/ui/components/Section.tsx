import type { ReactNode } from 'react';

/** Titled block in the sidebar. */
export function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="border-b border-zinc-800 px-4 py-3">
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-400">{title}</h2>
      {hint && <p className="-mt-1 mb-2 text-xs text-zinc-500">{hint}</p>}
      {children}
    </section>
  );
}

/** Titled card in the main area. */
export function Card({ title, children, className = '' }: { title?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-lg border border-zinc-800 bg-zinc-900/60 ${className}`}>
      {title && <h3 className="border-b border-zinc-800 px-4 py-2 text-sm font-semibold text-zinc-200">{title}</h3>}
      {children}
    </section>
  );
}
