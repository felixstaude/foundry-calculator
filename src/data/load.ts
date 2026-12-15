import type { DataFormat, LegacyFiles, RawGameFiles, V1Files } from './files';
import { indexFileSchema, type IndexFile } from './schema';

export const DATA_BASE_URL: string =
  import.meta.env.VITE_DATA_BASE_URL ?? 'https://felixstaude.github.io/foundry-recipe-data';

/** Languages loaded with v1 data: the UI languages, English doubling as fallback. */
export const V1_LANGUAGES = ['de', 'en'] as const;

async function getJson(path: string): Promise<unknown> {
  const res = await fetch(`${DATA_BASE_URL}/${path}`);
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.json();
}

/** Optional file: any failure (404, network, bad JSON) means "not available". */
async function getOptionalJson(path: string): Promise<unknown> {
  try {
    return await getJson(path);
  } catch {
    return undefined;
  }
}

/** Prefers the v1 export; the root index is the fallback for data repos without it. */
export async function loadIndex(): Promise<{ format: DataFormat; index: IndexFile }> {
  try {
    return { format: 'v1', index: indexFileSchema.parse(await getJson('v1/index.json')) };
  } catch (e) {
    console.warn('v1 data not available, using the legacy export:', e instanceof Error ? e.message : e);
    return { format: 'legacy', index: indexFileSchema.parse(await getJson('index.json')) };
  }
}

export function loadVersionFiles(format: DataFormat, version: string): Promise<RawGameFiles> {
  return format === 'v1' ? loadV1(version) : loadLegacy(version);
}

async function loadLegacy(version: string): Promise<LegacyFiles> {
  const [recipes, machines, tags, logistics] = await Promise.all([
    getJson(`${version}/recipes_clean.json`),
    getJson(`${version}/machines.json`),
    getJson(`${version}/tags.json`),
    getOptionalJson(`${version}/logistics.json`),
  ]);
  return { format: 'legacy', version, recipes, machines, tags, logistics };
}

async function loadV1(version: string): Promise<V1Files> {
  const dir = `v1/${version}`;
  const files = ['recipes', 'items', 'machines', 'crafting_tags', 'elements', 'research'].map((f) => getJson(`${dir}/${f}.json`));
  const [[recipes, items, machines, tags, elements, research], loc, logistics, assemblyLine] = await Promise.all([
    Promise.all(files),
    Promise.all(V1_LANGUAGES.map((l) => getOptionalJson(`${dir}/localization/${l}.json`))),
    getOptionalJson(`${dir}/logistics.json`),
    getOptionalJson(`${dir}/assembly_line.json`),
  ]);
  return {
    format: 'v1',
    version,
    recipes,
    items,
    machines,
    tags,
    elements,
    research,
    loc: Object.fromEntries(V1_LANGUAGES.map((l, i) => [l, loc[i]])),
    logistics,
    assemblyLine,
  };
}

