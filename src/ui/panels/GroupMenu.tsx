import { useEffect, useRef, useState } from 'react';
import { fill, useT } from '../../i18n';
import { formatCode } from '../../sync/codec';
import { useStore } from '../../state/store';
import { changeModCode, createGroup, forgetGroup, inviteLink, joinGroup, openGroup, openLocal, useGroups } from '../../sync/group';

/** Header button: which workspace is open (local or a group) and a menu to create, join and switch groups. */
export function GroupMenu() {
  const t = useT();
  const { groups, active, status, peers, modCode } = useGroups();
  const game = useStore((s) => s.game);
  const lang = useStore((s) => s.lang);
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [error, setError] = useState<string>();
  const [copied, setCopied] = useState<string>();
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(undefined), 1800);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = async (what: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
    } catch {
      setCopied(undefined);
    }
  };

  const dot =
    status === 'online' ? 'bg-emerald-500' : status === 'connecting' ? 'bg-amber-400' : status === 'not_found' ? 'bg-red-500' : 'bg-zinc-500';
  const statusText =
    status === 'online' ? fill(t.groupOnline, { n: peers }) : status === 'connecting' ? t.groupConnecting : status === 'not_found' ? t.groupNotFound : t.groupOffline;

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        className="flex items-center gap-1.5 rounded border border-zinc-700 px-2.5 py-1 text-zinc-200 hover:bg-zinc-800"
        onClick={() => setOpen(!open)}
      >
        {active ? (
          <>
            <span className={`inline-block h-2 w-2 rounded-full ${dot}`} title={statusText} />
            <span className="font-mono text-xs">{formatCode(active)}</span>
            {status === 'online' && <span className="text-xs text-zinc-400">· {peers}</span>}
          </>
        ) : (
          <span>{t.group}</span>
        )}
      </button>
      {open && (
        <div role="dialog" aria-label={t.group} className="absolute right-0 z-30 mt-1 w-80 rounded-lg border border-zinc-700 bg-zinc-900 p-3 text-sm shadow-xl">
          <p className="mb-2 text-xs text-zinc-400">{t.groupHint}</p>
          {active && (
            <div className="mb-3 rounded border border-zinc-700 bg-zinc-950 p-2">
              <div className="flex items-center justify-between">
                <span className="font-mono text-base tracking-wider text-accent">{formatCode(active)}</span>
                <span className="flex items-center gap-1.5 text-xs text-zinc-400">
                  <span className={`inline-block h-2 w-2 rounded-full ${dot}`} />
                  {statusText}
                </span>
              </div>
              <div className="mt-2 flex gap-2">
                <button type="button" className="rounded border border-zinc-700 px-2 py-0.5 text-xs hover:bg-zinc-800" onClick={() => copy('code', formatCode(active))}>
                  {copied === 'code' ? '✓' : t.groupCopyCode}
                </button>
                <button type="button" className="rounded border border-zinc-700 px-2 py-0.5 text-xs hover:bg-zinc-800" onClick={() => copy('link', inviteLink(active))}>
                  {copied === 'link' ? '✓' : t.groupCopyLink}
                </button>
              </div>
            </div>
          )}
          {active && status === 'online' && (
            <div className="mb-3 rounded border border-zinc-700 bg-zinc-950 p-2" data-testid="mod-section">
              <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-500">{t.modTitle}</h3>
              <p className="mb-2 text-xs text-zinc-400">{t.modHint}</p>
              {modCode ? (
                <>
                  <span className="font-mono text-sm tracking-wider text-sky-300" data-testid="mod-code">
                    {formatCode(modCode)}
                  </span>
                  <div className="mt-2 flex gap-2">
                    <button type="button" className="rounded border border-zinc-700 px-2 py-0.5 text-xs hover:bg-zinc-800" onClick={() => copy('mod', modCode)}>
                      {copied === 'mod' ? '✓' : t.modCopy}
                    </button>
                    <button
                      type="button"
                      className="rounded border border-zinc-700 px-2 py-0.5 text-xs hover:bg-zinc-800"
                      onClick={() => window.confirm(t.modRenewConfirm) && changeModCode('new')}
                    >
                      {t.modRenew}
                    </button>
                    <button
                      type="button"
                      className="rounded border border-zinc-700 px-2 py-0.5 text-xs text-zinc-400 hover:bg-zinc-800"
                      onClick={() => window.confirm(t.modRevokeConfirm) && changeModCode('revoke')}
                    >
                      {t.modRevoke}
                    </button>
                  </div>
                </>
              ) : (
                <button type="button" className="rounded border border-zinc-700 px-2 py-0.5 text-xs hover:bg-zinc-800" onClick={() => changeModCode('new')}>
                  {t.modCreate}
                </button>
              )}
              <p className="mt-2 text-xs text-zinc-500" data-testid="mod-state">
                {game
                  ? fill(t.modLastReport, {
                      time: new Date(game.at).toLocaleString(lang === 'de' ? 'de-DE' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' }),
                      n: game.research.length + game.unlocks.length,
                      game: game.game,
                    })
                  : t.modNoData}
              </p>
            </div>
          )}
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-500">{t.groupYours}</h3>
          <ul className="mb-3 space-y-0.5">
            <li>
              <button
                type="button"
                aria-current={!active}
                className={`w-full rounded px-2 py-1 text-left ${!active ? 'bg-zinc-800 text-zinc-50' : 'text-zinc-300 hover:bg-zinc-800'}`}
                onClick={() => {
                  openLocal();
                  setOpen(false);
                }}
              >
                {t.groupLocal}
              </button>
            </li>
            {groups.map((code) => (
              <li key={code} className="flex items-center gap-1">
                <button
                  type="button"
                  aria-current={active === code}
                  className={`flex-1 rounded px-2 py-1 text-left font-mono ${active === code ? 'bg-zinc-800 text-zinc-50' : 'text-zinc-300 hover:bg-zinc-800'}`}
                  onClick={() => {
                    openGroup(code);
                    setOpen(false);
                  }}
                >
                  {formatCode(code)}
                </button>
                <button
                  type="button"
                  aria-label={`${t.groupLeave} ${formatCode(code)}`}
                  title={t.groupLeave}
                  className="rounded px-1.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
                  onClick={() => window.confirm(fill(t.groupLeaveConfirm, { code: formatCode(code) })) && forgetGroup(code)}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
          <form
            className="mb-2 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (joinGroup(input)) {
                setInput('');
                setError(undefined);
                setOpen(false);
              } else setError(t.groupNotFound);
            }}
          >
            <input
              aria-label={t.groupCodeLabel}
              placeholder={t.groupCodePlaceholder}
              className="min-w-0 flex-1 rounded border border-zinc-700 bg-zinc-950 px-2 py-1 font-mono uppercase"
              value={input}
              onChange={(e) => setInput(e.target.value)}
            />
            <button type="submit" className="rounded border border-zinc-700 px-2.5 py-1 hover:bg-zinc-800">
              {t.groupJoin}
            </button>
          </form>
          {error && <p className="mb-2 text-xs text-red-400">{error}</p>}
          <button
            type="button"
            disabled={busy}
            className="w-full rounded bg-accent px-2.5 py-1 font-medium text-zinc-950 hover:bg-amber-400 disabled:opacity-50"
            onClick={async () => {
              setBusy(true);
              try {
                await createGroup();
                setError(undefined);
              } catch {
                setError(t.groupError);
              } finally {
                setBusy(false);
              }
            }}
          >
            {t.groupCreate}
          </button>
        </div>
      )}
    </div>
  );
}
