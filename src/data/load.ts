import { indexFileSchema, type IndexFile } from './schema';

export const DATA_BASE_URL: string =
  import.meta.env.VITE_DATA_BASE_URL ?? 'https://felixstaude.github.io/foundry-recipe-data';

export interface RawGameFiles {
  version: string;
  recipes: unknown;
  machines: unknown;
  tags: unknown;
}

async function getJson(path: string): Promise<unknown> {
  const res = await fetch(`${DATA_BASE_URL}/${path}`);
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.json();
}

export async function loadIndex(): Promise<IndexFile> {
  return indexFileSchema.parse(await getJson('index.json'));
}

export async function loadVersionFiles(version: string): Promise<RawGameFiles> {
  const [recipes, machines, tags] = await Promise.all([
    getJson(`${version}/recipes_clean.json`),
    getJson(`${version}/machines.json`),
    getJson(`${version}/tags.json`),
  ]);
  return { version, recipes, machines, tags };
}
