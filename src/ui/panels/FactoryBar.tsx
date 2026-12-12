import { useEffect, useRef, useState } from 'react';
import { fill, useT } from '../../i18n';
import { exportFactories, importFactories } from '../../state/factories';
import { syncedFactories, useStore } from '../../state/store';
import { IconButton } from '../components/IconButton';
import { itemOf, useData } from '../context';

/** Saved factories as tabs, with new / rename / duplicate / delete / export / import. */
export function FactoryBar() {
  const t = useT();
  const data = useData();
  const factories = useStore((s) => s.factories);
  const activeId = useStore((s) => s.activeId);
  const sharedFactoryId = useStore((s) => s.sharedFactoryId);
  const { newFactory, switchFactory, renameFactory, nameSharedFactory } = useStore.getState();
  const [editing, setEditing] = useState<string>();
  const [status, setStatus] = useState<{ text: string; error?: boolean }>();

  // A factory opened from a link is named after its first target once item names are known.
  useEffect(() => {
    if (!sharedFactoryId) return;
    const first = useStore.getState().factories.find((f) => f.id === sharedFactoryId)?.plan.targets[0];
    nameSharedFactory(first && itemOf(data, first.itemId).name);
  }, [sharedFactoryId, data, nameSharedFactory]);

  useEffect(() => {
    if (!status) return;
    const timer = setTimeout(() => setStatus(undefined), 4000);
    return () => clearTimeout(timer);
  }, [status]);

  return (
    <div className="border-b border-zinc-800 px-3 py-2">
      <div className="flex items-start gap-1">
        <div role="tablist" aria-label={t.factories} className="flex min-w-0 flex-1 flex-wrap gap-1">
          {factories.map((f) =>
            editing === f.id ? (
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
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={f.id === activeId}
                title={f.id === activeId ? `${f.name} – ${t.renameHint}` : f.name}
                className={`max-w-40 truncate rounded px-2 py-1 text-sm ${
                  f.id === activeId ? 'bg-zinc-800 font-medium text-zinc-50' : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                }`}
                onClick={() => switchFactory(f.id)}
                onDoubleClick={() => setEditing(f.id)}
              >
                {f.name}
              </button>
            ),
          )}
        </div>
        <IconButton label={t.newFactory} onClick={newFactory}>
          +
        </IconButton>
        <FactoryMenu onRename={() => setEditing(activeId)} onStatus={setStatus} />
      </div>
      {status && (
        <p role="status" className={`mt-1 text-xs ${status.error ? 'text-red-400' : 'text-zinc-400'}`}>
          {status.text}
        </p>
      )}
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
    const blob = new Blob([exportFactories(syncedFactories(store()))], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `foundry-factories-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const upload = async (file: File) => {
    const result = importFactories(await file.text(), store().factories);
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
