import { useT } from '../i18n';
import { useGameData, useSolve } from '../state/game';
import { GameDataContext } from './context';
import { MainArea } from './MainArea';
import { FactoryBar } from './panels/FactoryBar';
import { Header } from './panels/Header';
import { Sidebar } from './panels/Sidebar';

export function App() {
  const t = useT();
  const game = useGameData();
  const data = game.status === 'ready' ? game.data : undefined;
  const solve = useSolve(data);

  return (
    <div className="flex h-full flex-col">
      <Header
        index={game.status === 'ready' ? game.index : undefined}
        loadedVersion={data?.version}
        pending={solve.pending || game.status === 'loading'}
      />
      {game.status === 'loading' && <p className="p-4 text-sm text-zinc-400">{t.loading}</p>}
      {game.status === 'error' && (
        <p role="alert" className="p-4 text-sm text-red-400">
          {t.loadError}: {game.error}
        </p>
      )}
      {data && (
        <GameDataContext.Provider value={data}>
          <FactoryBar />
          <div className="flex flex-1 flex-col md:flex-row md:overflow-hidden">
            <Sidebar />
            <MainArea solve={solve} />
          </div>
        </GameDataContext.Provider>
      )}
    </div>
  );
}
