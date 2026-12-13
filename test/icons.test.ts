import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { iconsPlugin } from '../iconsPlugin';

const load = (root: string) => {
  const p = iconsPlugin(root);
  const id = (p.resolveId as (id: string) => string)('virtual:icons');
  return (p.load as (id: string) => string)(id);
};

describe('icons plugin', () => {
  it('lists webp and png icons by game id', () => {
    const root = mkdtempSync(join(tmpdir(), 'icons-'));
    mkdirSync(join(root, 'public', 'icons'), { recursive: true });
    for (const f of ['_base_glass.webp', '_base_assembler_i.png', 'README.md']) writeFileSync(join(root, 'public', 'icons', f), '');
    expect(load(root)).toBe('export default {"_base_assembler_i":"_base_assembler_i.png","_base_glass":"_base_glass.webp"};');
  });

  it('is empty without the folder', () => {
    expect(load(mkdtempSync(join(tmpdir(), 'icons-')))).toBe('export default {};');
  });
});
