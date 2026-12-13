import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';

const ID = 'virtual:icons';
const RESOLVED = `\0${ID}`;

/**
 * Exposes the icon files in public/icons as `virtual:icons`: a map from game id to file name.
 * The app then only requests icons that exist, so missing ones cause no 404s.
 */
export function iconsPlugin(root = process.cwd()): Plugin {
  const dir = join(root, 'public', 'icons');
  const list = () => {
    try {
      return Object.fromEntries(
        readdirSync(dir)
          .filter((f) => /\.(webp|png)$/i.test(f))
          .sort()
          .map((f) => [f.replace(/\.(webp|png)$/i, ''), f]),
      );
    } catch {
      return {};
    }
  };
  return {
    name: 'foundry-icons',
    resolveId: (id) => (id === ID ? RESOLVED : undefined),
    load: (id) => (id === RESOLVED ? `export default ${JSON.stringify(list())};` : undefined),
    configureServer(server) {
      server.watcher.add(dir);
      const reload = (file: string) => {
        if (!file.startsWith(dir)) return;
        const mod = server.moduleGraph.getModuleById(RESOLVED);
        if (mod) server.moduleGraph.invalidateModule(mod);
        server.ws.send({ type: 'full-reload' });
      };
      server.watcher.on('add', reload);
      server.watcher.on('unlink', reload);
    },
  };
}
