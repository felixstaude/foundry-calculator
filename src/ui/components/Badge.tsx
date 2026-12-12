const TONES = {
  zinc: 'bg-zinc-800 text-zinc-400',
  amber: 'bg-amber-500/15 text-amber-300',
  sky: 'bg-sky-500/15 text-sky-300',
  red: 'bg-red-500/15 text-red-300',
  green: 'bg-emerald-500/15 text-emerald-300',
};

export function Badge({ children, tone = 'zinc', className = '' }: { children: string; tone?: keyof typeof TONES; className?: string }) {
  return (
    <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide ${TONES[tone]} ${className}`}>
      {children}
    </span>
  );
}
