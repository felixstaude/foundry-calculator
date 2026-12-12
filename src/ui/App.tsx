import { useGameData, useSolve } from '../state/game';
import { useStore } from '../state/store';
import { useT } from '../i18n';

export function App() {
  const t = useT();
  const game = useGameData();
  const solve = useSolve(game.status === 'ready' ? game.data : undefined);
  const { version, setVersion, lang, setLang } = useStore();

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-4 border-b border-zinc-800 px-4 py-2">
        <h1 className="text-lg font-semibold text-accent">{t.appTitle}</h1>
        <div className="ml-auto flex items-center gap-3 text-sm">
          {game.status === 'ready' && (
            <label className="flex items-center gap-2">
              {t.gameVersion}
              <select
                className="rounded bg-zinc-800 px-2 py-1"
                value={version ?? game.data.version}
                onChange={(e) => setVersion(e.target.value)}
              >
                {game.index.versions.map((v) => (
                  <option key={v.version} value={v.version}>
                    {v.title ?? v.version}
                  </option>
                ))}
              </select>
            </label>
          )}
          <select className="rounded bg-zinc-800 px-2 py-1" value={lang} onChange={(e) => setLang(e.target.value as 'de' | 'en')}>
            <option value="de">DE</option>
            <option value="en">EN</option>
          </select>
        </div>
      </header>
      <main className="flex-1 overflow-auto p-4">
        {game.status === 'loading' && <p>{t.loading}</p>}
        {game.status === 'error' && (
          <p className="text-red-400">
            {t.loadError}: {game.error}
          </p>
        )}
        {game.status === 'ready' && <pre className="text-xs">{JSON.stringify(solve.result?.runs.slice(0, 5), null, 2)}</pre>}
      </main>
    </div>
  );
}
