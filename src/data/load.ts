import { indexFileSchema, type IndexFile } from './schema';

export const DATA_BASE_URL: string =
  import.meta.env.VITE_DATA_BASE_URL ?? 'https://felixstaude.github.io/foundry-recipe-data';

export interface RawGameFiles {
  version: string;
  recipes: unknown;
  machines: unknown;
  tags: unknown;
  /** Optional; undefined when the version has no logistics.json. */
  logistics?: unknown;
}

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

export async function loadIndex(): Promise<IndexFile> {
  return indexFileSchema.parse(await getJson('index.json'));
}

export async function loadVersionFiles(version: string): Promise<RawGameFiles> {
  const [recipes, machines, tags, logistics] = await Promise.all([
    getJson(`${version}/recipes_clean.json`),
    getJson(`${version}/machines.json`),
    getJson(`${version}/tags.json`),
    getOptionalJson(`${version}/logistics.json`),
  ]);
  return { version, recipes, machines, tags, logistics };
}
