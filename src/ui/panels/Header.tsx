import { useEffect, useState } from 'react';
import type { IndexFile } from '../../data/schema';
import { useT, type Lang } from '../../i18n';
import { shareUrl } from '../../state/share';
import { useStore } from '../../state/store';
import { IconButton } from '../components/IconButton';
import { useUndoShortcuts } from '../useUndoShortcuts';
import { GROUPS_ENABLED } from '../../sync/group';
import { GroupMenu } from './GroupMenu';

interface Props {
  index?: IndexFile;
  /** Version actually loaded (resolves "latest"). */
  loadedVersion?: string;
  pending: boolean;
}

export function Header({ index, loadedVersion, pending }: Props) {
  const t = useT();
  const version = useStore((s) => s.version);
  const setVersion = useStore((s) => s.setVersion);
  const lang = useStore((s) => s.lang);
  const setLang = useStore((s) => s.setLang);
  const reset = useStore((s) => s.reset);
  const hasPlan = useStore((s) => s.plan.targets.length > 0 || s.plan.inputs.length > 0);

  const canUndo = useStore((s) => (s.history[s.activeId]?.past.length ?? 0) > 0);
  const canRedo = useStore((s) => (s.history[s.activeId]?.future.length ?? 0) > 0);
  useUndoShortcuts();

  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = t.appTitle;
  }, [lang, t]);

  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-zinc-800 bg-zinc-900/80 px-4 py-2">
      <h1 className="text-lg font-semibold text-accent">{t.appTitle}</h1>
      <span
        role="status"
        className={`text-xs text-zinc-400 transition-opacity duration-300 ${pending ? 'opacity-100 delay-300' : 'opacity-0'}`}
      >
        {pending ? t.solving : ''}
      </span>
      <div className="ml-auto flex flex-wrap items-center gap-2 text-sm">
        <div className="flex">
          <IconButton label={`${t.undo} (Ctrl+Z)`} disabled={!canUndo} className="disabled:opacity-30" onClick={() => useStore.getState().undo()}>
            ↶
          </IconButton>
          <IconButton label={`${t.redo} (Ctrl+Shift+Z)`} disabled={!canRedo} className="disabled:opacity-30" onClick={() => useStore.getState().redo()}>
            ↷
          </IconButton>
        </div>
        {index && (
          <select
            aria-label={t.gameVersion}
            title={t.gameVersion}
            className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1"
            value={version ?? loadedVersion}
            onChange={(e) => setVersion(e.target.value)}
          >
            {index.versions.map((v) => (
              <option key={v.version} value={v.version}>
                {v.title ?? v.version}
                {v.channel && v.channel !== 'stable' ? ` (${v.channel === 'beta' ? 'Beta' : v.channel})` : ''}
                {v.description ? ` – ${v.description}` : ''}
              </option>
            ))}
          </select>
        )}
        <div role="group" aria-label={t.language} className="flex overflow-hidden rounded border border-zinc-700">
          {(['de', 'en'] as Lang[]).map((l) => (
            <button
              key={l}
              type="button"
              aria-pressed={lang === l}
              className={`px-2 py-1 text-xs font-semibold uppercase ${lang === l ? 'bg-zinc-700 text-zinc-50' : 'text-zinc-400 hover:bg-zinc-800'}`}
              onClick={() => setLang(l)}
            >
              {l}
            </button>
          ))}
        </div>
        {GROUPS_ENABLED && <GroupMenu />}
        <ShareButton version={version ?? loadedVersion} />
        <button
          type="button"
          disabled={!hasPlan}
          className="rounded border border-zinc-700 px-2.5 py-1 text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
          onClick={() => window.confirm(t.resetConfirm) && reset()}
        >
          {t.resetPlan}
        </button>
      </div>
    </header>
  );
}

function ShareButton({ version }: { version?: string }) {
  const t = useT();
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');

  useEffect(() => {
    if (state === 'idle') return;
    const timer = setTimeout(() => setState('idle'), 1800);
    return () => clearTimeout(timer);
  }, [state]);

  const copy = async () => {
    const url = shareUrl({ version, plan: useStore.getState().plan });
    try {
      await navigator.clipboard.writeText(url);
      setState('copied');
    } catch {
      setState('failed');
    }
  };

  return (
    <button
      type="button"
      aria-live="polite"
      className="min-w-28 rounded bg-accent px-2.5 py-1 font-medium text-zinc-950 hover:bg-amber-400"
      onClick={copy}
    >
      {state === 'copied' ? `✓ ${t.copied}` : state === 'failed' ? t.copyFailed : t.copyLink}
    </button>
  );
}
