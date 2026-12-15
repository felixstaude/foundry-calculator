import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import loadHighs from 'highs';
import type { V1Files } from '../src/data/files';
import { normalizeGameData } from '../src/data/normalize';
import { normalizeV1 } from '../src/data/normalizeV1';

const VERSION = 'v0.6.0.26518';
const read = (f: string) => JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/${f}`, import.meta.url)), 'utf8'));

export const fixtureData = () =>
  normalizeGameData(VERSION, read('recipes_clean.json'), read('machines.json'), read('tags.json'));

let v1Files: V1Files | undefined;
export function v1FixtureFiles(): V1Files {
  const v = (f: string) => read(`v1/${VERSION}/${f}`);
  return (v1Files ??= {
    format: 'v1',
    version: VERSION,
    recipes: v('recipes.json'),
    items: v('items.json'),
    machines: v('machines.json'),
    tags: v('crafting_tags.json'),
    elements: v('elements.json'),
    research: v('research.json'),
    loc: { de: v('localization/de.json'), en: v('localization/en.json') },
    assemblyLine: v('assembly_line.json'),
  });
}

export const v1FixtureData = (lang = 'en') => normalizeV1(v1FixtureFiles(), lang);

let highsPromise: ReturnType<typeof loadHighs> | undefined;
export const getHighs = () => (highsPromise ??= loadHighs());
