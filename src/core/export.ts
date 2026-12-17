import type { Messages } from '../i18n';
import { planLock } from './gameProgress';
import { minersFor } from './logistics';
import { wholeMachines } from './machines';
import { HAND_TAG, type GameData } from './model';
import type { Plan } from './plan';
import type { SolveResult } from './solver';

export interface CsvOptions {
  /** German Excel expects ";" between cells and "," as decimal mark. */
  decimalComma: boolean;
}

export const csvSeparator = (o: CsvOptions) => (o.decimalComma ? ';' : ',');

/** Plain number without thousands separators, at most 4 decimals. */
export function csvNumber(n: number, o: CsvOptions): string {
  const s = String(Math.round(n * 1e4) / 1e4 || 0);
  return o.decimalComma ? s.replace('.', ',') : s;
}

/** RFC 4180 quoting: cells with the separator, quotes, line breaks or edge spaces are wrapped in quotes. */
export function csvCell(value: string | number, o: CsvOptions): string {
  const s = typeof value === 'number' ? csvNumber(value, o) : value;
  const special = s.includes(csvSeparator(o)) || /["\r\n]/.test(s) || s !== s.trim();
  return special ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: (string | number)[][], o: CsvOptions): string {
  const sep = csvSeparator(o);
  return rows.map((r) => r.map((c) => csvCell(c, o)).join(sep)).join('\r\n') + '\r\n';
}

const itemName = (data: GameData, id: string) => data.items.get(id)?.name ?? id;
const machineName = (data: GameData, t: Messages, id: string) => {
  const m = data.machines.get(id);
  return m?.tags.includes(HAND_TAG) ? t.handCrafting : (m?.name ?? id);
};
const built = wholeMachines;

/** Production table as CSV: one row per recipe run with machine counts and item rates per minute. */
export function productionCsv(data: GameData, result: SolveResult, t: Messages, o: CsvOptions): string {
  const flows = (list: { itemId: string; perMin: number }[]) =>
    list.map((f) => `${itemName(data, f.itemId)}: ${csvNumber(f.perMin, o)}`).join(' | ');
  const rows: (string | number)[][] = [
    [t.recipe, t.machine, t.machineCount, t.buildings, `${t.ingredients} ${t.perMinute}`, `${t.products} ${t.perMinute}`],
    ...result.runs.map((run) => [
      data.recipes.get(run.recipeId)?.name ?? run.recipeId,
      machineName(data, t, run.machineId),
      run.machines,
      built(run.machines),
      flows(run.inputs),
      flows(run.outputs),
    ]),
  ];
  return toCsv(rows, o);
}

/** Buildings per machine type: rounded-up count per recipe, summed; largest first. */
export function buildingsByMachine(data: GameData, result: SolveResult, t: Messages) {
  const map = new Map<string, number>();
  for (const run of result.runs) map.set(run.machineId, (map.get(run.machineId) ?? 0) + built(run.machines));
  return [...map]
    .map(([id, count]) => ({ id, name: machineName(data, t, id), count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/** Short plain-text summary of a plan for chat (Discord): targets, buildings, resources and surplus. */
export function planSummary(
  data: GameData,
  plan: Plan,
  result: SolveResult,
  t: Messages,
  num: (n: number) => string,
  url?: string,
): string {
  const lines: string[] = [`**${t.appTitle}** (${data.version})`, ''];
  const section = (title: string, items: string[]) => {
    if (items.length === 0) return;
    lines.push(`${title}:`, ...items.map((s) => `- ${s}`), '');
  };

  section(
    t.targets,
    plan.targets.filter((x) => x.rate > 0).map((x) => `${num(x.rate)}${t.perMinute} ${itemName(data, x.itemId)}`),
  );
  const buildings = buildingsByMachine(data, result, t);
  section(
    `${t.buildings} (${num(buildings.reduce((s, b) => s + b.count, 0))})`,
    buildings.map((b) => `${num(b.count)} × ${b.name}`),
  );
  section(
    `${t.resourcesNeeded} (${t.perMinute})`,
    result.items
      .filter((b) => b.imported > 1e-9)
      .sort((a, b) => b.imported - a.imported)
      .map((b) => {
        const mined =
          data.logistics && !plan.inputs.includes(b.itemId) ? minersFor(data.logistics, plan, b.itemId, b.imported, planLock(data, plan)) : undefined;
        const extra = mined ? ` (${num(built(mined.count))} × ${mined.miner.name})` : '';
        return `${num(b.imported)} ${itemName(data, b.itemId)}${extra}`;
      }),
  );
  section(
    t.byproducts,
    result.items
      .filter((b) => b.surplus > 1e-9)
      .sort((a, b) => b.surplus - a.surplus)
      .map((b) => `${num(b.surplus)} ${itemName(data, b.itemId)}`),
  );
  if (url) lines.push(url);
  return lines.join('\n').trimEnd() + '\n';
}
