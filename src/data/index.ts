import type { GameData } from '../core/model';
import type { RawGameFiles } from './files';
import { normalizeGameData } from './normalize';
import { normalizeV1 } from './normalizeV1';

/** Normalizes either export format. lang only affects names, so the solver may pass any. */
export function normalizeFiles(files: RawGameFiles, lang: string): GameData {
  if (files.format === 'v1') return normalizeV1(files, lang);
  return normalizeGameData(files.version, files.recipes, files.machines, files.tags, files.logistics);
}
