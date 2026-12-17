import { useEffect, useRef, useState } from 'react';
import { fill, useT } from '../../i18n';
import { exportFactories, factoryTitle, importFactories, kindOf, type Factory, type FactoryKind } from '../../state/factories';
import { syncedFactories, useMode, useStore } from '../../state/store';
import { robotIds } from '../assembly';
import { IconButton } from '../components/IconButton';
import { itemOf, useData } from '../context';

/** Factories as browser-like tabs: new, close, rename (double-click), and a menu for duplicate / export / import. */
export function FactoryBar() {
  const t = useT();
  const data = useData();
  const allFactories = useStore((s) => s.factories);
  const mode = useMode();
  const factories = allFactories.filter((f) => kindOf(f) === mode);
  const activeId = useStore((s) => s.activeId);
  const plan = useStore((s) => s.plan);
  const sharedFactoryId = useStore((s) => s.sharedFactoryId);
  const { newFactory, switchFactory, renameFactory, nameSharedFactory } = useStore.getState();
  const [editing, setEditing] = useState<string>();
  const [status, setStatus] = useState<{ text: string; error?: boolean }>();

  // A factory opened from a link is named after its first target once item names are known.
  useEffect(() => {
    if (!sharedFactoryId) return;
    const targets = useStore.getState().factories.find((f) => f.id === sharedFactoryId)?.plan.targets ?? [];
    const robots = robotIds(data);
    const kind: FactoryKind = targets.length > 0 && targets.every((x) => robots.has(x.itemId)) ? 'assembly' : 'crafting';
    nameSharedFactory(targets[0] && itemOf(data, targets[0].itemId).name, kind);
  }, [sharedFactoryId, data, nameSharedFactory]);

  useEffect(() => {
    if (!status) return;
    const timer = setTimeout(() => setStatus(undefined), 4000);
    return () => clearTimeout(timer);
  }, [status]);

  const titleOf = (f: Factory) => factoryTitle(f.id === activeId ? { ...f, plan } : f, (id) => itemOf(data, id).name);
  const close = (f: Factory) => {
    if (window.confirm(fill(t.deleteFactoryConfirm, { name: titleOf(f) }))) useStore.getState().deleteFactory(f.id);
  };

  return (
    <div className="border-b border-zinc-800 bg-zinc-950 px-2 pt-1.5">
      <div className="flex items-end gap-1">
        {data.assemblyLines && <ModeSwitch mode={mode} />}
        <div role="tablist" aria-label={t.factories} className="flex min-w-0 flex-1 items-end gap-0.5 overflow-x-auto">
          {factories.map((f) => {
            const active = f.id === activeId;
            const title = titleOf(f);
            return editing === f.id ? (
              <RenameInput
                key={f.id}
                label={t.factoryName}
                initial={f.name}
                onDone={(name) => {
                  if (name !== undefined) renameFactory(f.id, name);
                  setEditing(undefined);
                }}
              />
            ) : (
              <div
                key={f.id}
                className={`group flex max-w-56 shrink-0 items-center rounded-t-md border border-b-0 ${
                  active ? 'border-zinc-700 bg-zinc-900 text-zinc-50' : 'border-transparent text-zinc-400 hover:bg-zinc-900/60 hover:text-zinc-200'
                }`}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={active}
                  title={active ? `${title} – ${t.renameHint}` : title}
                  className={`min-w-0 truncate py-1.5 pl-3 pr-1 text-sm ${active ? 'font-medium' : ''}`}
                  onClick={() => switchFactory(f.id)}
                  onDoubleClick={() => setEditing(f.id)}
                >
                  {title}
                </button>
                {factories.length > 1 && (
                  <button
                    type="button"
                    aria-label={`${t.closeFactory}: ${title}`}
                    className={`mr-1 rounded px-1 text-xs text-zinc-500 hover:bg-zinc-700 hover:text-zinc-100 ${active ? '' : 'opacity-0 group-hover:opacity-100'}`}
                    onClick={() => close(f)}
                  >
                    ×
                  </button>
                )}
              </div>
            );
          })}
          <IconButton label={t.newFactory} onClick={newFactory}>
            +
          </IconButton>
        </div>
        <div className="pb-1">
          <FactoryMenu onRename={() => setEditing(activeId)} onStatus={setStatus} />
        </div>
      </div>
      {status && (
        <p role="status" className={`pb-1 text-xs ${status.error ? 'text-red-400' : 'text-zinc-400'}`}>
          {status.text}
        </p>
      )}
    </div>
  );
}

/** Crafting or assembly line: each mode has its own factory tabs and the same views. */
function ModeSwitch({ mode }: { mode: FactoryKind }) {
  const t = useT();
  const setMode = useStore((s) => s.setMode);
  const modes: [FactoryKind, string][] = [
    ['crafting', t.modeCrafting],
    ['assembly', t.modeAssembly],
  ];
  return (
    <div role="group" aria-label={t.calcMode} className="mb-1 mr-2 flex shrink-0 overflow-hidden rounded-md border border-zinc-700 text-sm">
      {modes.map(([kind, label]) => (
        <button
          key={kind}
          type="button"
          aria-pressed={mode === kind}
          className={`px-3 py-1 ${mode === kind ? 'bg-accent font-medium text-zinc-950' : 'text-zinc-300 hover:bg-zinc-800'}`}
          onClick={() => setMode(kind)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function RenameInput({ label, initial, onDone }: { label: string; initial: string; onDone(name?: string): void }) {
  const [text, setText] = useState(initial);
  return (
    <input
      autoFocus
      aria-label={label}
      value={text}
      maxLength={200}
      className="w-36 rounded border border-accent bg-zinc-900 px-2 py-0.5 text-sm focus:outline-none"
      onFocus={(e) => e.target.select()}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => onDone(text)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onDone(text);
        if (e.key === 'Escape') onDone(undefined);
      }}
    />
  );
}

function FactoryMenu({ onRename, onStatus }: { onRename(): void; onStatus(s: { text: string; error?: boolean }): void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  const run = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };
  const store = useStore.getState;

  const remove = () => {
    const s = store();
    const name = s.factories.find((f) => f.id === s.activeId)?.name ?? '';
    if (window.confirm(fill(t.deleteFactoryConfirm, { name }))) s.deleteFactory(s.activeId);
  };

  const download = () => {
    const blob = new Blob([exportFactories(syncedFactories(store()), store().settings)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `foundry-factories-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const upload = async (file: File) => {
    const result = importFactories(await file.text(), store().factories, store().settings);
    if (result.ok) {
      store().addFactories(result.factories);
      onStatus({ text: fill(t.importDone, { n: result.factories.length }) });
    } else {
      console.warn('Factory import failed:', result.error);
      onStatus({ text: t.importFailed, error: true });
    }
  };

  const item = 'block w-full px-3 py-1.5 text-left text-sm text-zinc-200 hover:bg-zinc-800';
  return (
    <div ref={ref} className="relative">
      <IconButton label={t.factoryActions} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        ⋯
      </IconButton>
      {open && (
        <div
          role="menu"
          className="absolute right-0 z-20 mt-1 w-56 overflow-hidden rounded-md border border-zinc-700 bg-zinc-900 py-1 shadow-lg"
        >
          <button role="menuitem" type="button" className={item} onClick={run(onRename)}>
            {t.renameFactory}
          </button>
          <button role="menuitem" type="button" className={item} onClick={run(() => store().duplicateFactory(store().activeId))}>
            {t.duplicateFactory}
          </button>
          <button role="menuitem" type="button" className={`${item} text-red-300`} onClick={run(remove)}>
            {t.deleteFactory}
          </button>
          <div className="my-1 border-t border-zinc-800" />
          <button role="menuitem" type="button" className={item} onClick={run(download)}>
            {t.exportFactories}
          </button>
          <button role="menuitem" type="button" className={item} onClick={run(() => fileRef.current?.click())}>
            {t.importFactories}
          </button>
        </div>
      )}
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        data-testid="import-factories"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void upload(file);
        }}
      />
    </div>
  );
}
