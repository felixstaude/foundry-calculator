import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import loadHighs from 'highs';
import { normalizeGameData } from '../src/data/normalize';

const read = (f: string) => JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/${f}`, import.meta.url)), 'utf8'));

export const fixtureData = () =>
  normalizeGameData('v0.6.0.26518', read('recipes_clean.json'), read('machines.json'), read('tags.json'));

let highsPromise: ReturnType<typeof loadHighs> | undefined;
export const getHighs = () => (highsPromise ??= loadHighs());
