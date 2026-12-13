import { describe, expect, it } from 'vitest';
import { csvCell, planSummary, productionCsv, toCsv } from '../src/core/export';
import type { Logistics } from '../src/core/model';
import { de } from '../src/i18n/de';
import { en } from '../src/i18n/en';
import { miniData, plan, solve } from './helpers';

const DE = { decimalComma: true };
const EN = { decimalComma: false };

describe('CSV', () => {
  it('uses ";" and decimal comma for German', () => {
    expect(toCsv([['a', 1.5], ['b', 1234.56789]], DE)).toBe('a;1,5\r\nb;1234,5679\r\n');
    expect(toCsv([['a', 1.5]], EN)).toBe('a,1.5\r\n');
  });

  it('quotes cells with separators, quotes and line breaks', () => {
    expect(csvCell('Plate, Iron', EN)).toBe('"Plate, Iron"');
    expect(csvCell('a;b', DE)).toBe('"a;b"');
    expect(csvCell('say "hi"', EN)).toBe('"say ""hi"""');
    expect(csvCell('two\nlines', EN)).toBe('"two\nlines"');
    expect(csvCell(' padded', EN)).toBe('" padded"');
    expect(csvCell('plain', DE)).toBe('plain');
    // Commas need no quotes when ";" separates the cells.
    expect(csvCell('Plate, Iron', DE)).toBe('Plate, Iron');
    expect(csvCell(0.1 + 0.2, DE)).toBe('0,3');
    expect(csvCell(-0, EN)).toBe('0');
  });
});

const data = miniData([
  { id: 'plate', name: 'Plate, Iron', timeMs: 3000, inputs: [['ore', 1]], outputs: [['plate', 1], ['slag', 0.5]], tags: ['smelter'] },
  { id: 'gear', name: 'Gear', timeMs: 6000, inputs: [['plate', 2]], outputs: [['gear', 1]], tags: ['assembler'] },
]);

describe('productionCsv', () => {
  it('has a header and one row per recipe, with machines and rates', async () => {
    const r = await solve(data, { targets: [{ itemId: 'gear', rate: 30 }] });
    const csv = productionCsv(data, r, de, DE);
    const lines = csv.trimEnd().split('\r\n');
    expect(lines[0]).toBe('Rezept;Maschine;Maschinen;Gebäude;Eingänge /min;Ausgänge /min');
    expect(lines).toHaveLength(3);
    const gear = lines.find((l) => l.startsWith('Gear;'))!;
    // 30 gears/min at 20 crafts/min per Assembler III = 1.5 machines, 2 buildings.
    expect(gear).toBe('Gear;Assembler III;1,5;2;Plate, Iron: 60;Gear: 30');
    const plate = lines.find((l) => l.startsWith('Plate, Iron;'))!;
    expect(plate).toBe('Plate, Iron;Smelter;3;3;Ore: 60;Plate, Iron: 60 | Slag: 30');

    const enCsv = productionCsv(data, r, en, EN);
    expect(enCsv).toContain('Gear,Assembler III,1.5,2,"Plate, Iron: 60",Gear: 30');
  });
});

describe('planSummary', () => {
  it('lists targets, buildings, resources and surplus', async () => {
    const p = plan({ targets: [{ itemId: 'gear', rate: 30 }] });
    const r = await solve(data, p);
    const text = planSummary(data, p, r, en, (n) => String(Math.round(n * 100) / 100), 'https://example.test/#p=x');
    expect(text).toBe(
      [
        '**Foundry Calculator** (test)',
        '',
        'Targets:',
        '- 30/min Gear',
        '',
        'Buildings (5):',
        '- 3 × Smelter',
        '- 2 × Assembler III',
        '',
        'Resources needed (/min):',
        '- 60 Ore',
        '',
        'Surplus & byproducts:',
        '- 30 Slag',
        '',
        'https://example.test/#p=x',
        '',
      ].join('\n'),
    );
  });

  it('adds miner counts when logistics data exists and skips sections that are empty', async () => {
    const logistics: Logistics = {
      belts: [],
      pipes: [],
      miners: [{ id: 'm', name: 'Drill', research: 'mining', outputs: [{ itemId: 'ore', perMin: 25 }] }],
      power: {},
    };
    const withLogistics = { ...data, logistics };
    const p = plan({ targets: [{ itemId: 'plate', rate: 10 }, { itemId: 'slag', rate: 5 }] });
    const r = await solve(withLogistics, p);
    const text = planSummary(withLogistics, p, r, de, String);
    expect(text).toContain('- 10 Ore (1 × Drill)');
    expect(text).not.toContain('Überschuss');
    expect(text).not.toContain('http');
  });
});
