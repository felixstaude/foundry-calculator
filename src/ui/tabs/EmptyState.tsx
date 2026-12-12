import { useT } from '../../i18n';
import { useStore } from '../../state/store';
import { ItemName } from '../components/ItemName';
import { useData } from '../context';

const EXAMPLES = ['_base_science_pack_i', '_base_eic_ii', '_base_conveyor_i', '_base_robot_parts_i', '_base_xenoferrite_plates'];

export function EmptyState() {
  const t = useT();
  const data = useData();
  const addTarget = useStore((s) => s.addTarget);
  const examples = EXAMPLES.flatMap((id) => data.items.get(id) ?? []);

  return (
    <div className="mx-auto mt-16 max-w-lg text-center">
      <h2 className="text-xl font-semibold">{t.emptyTitle}</h2>
      <p className="mt-2 text-sm text-zinc-400">{t.emptyHint}</p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        {examples.map((item) => (
          <button
            key={item.id}
            type="button"
            className="rounded-full border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-sm hover:border-accent"
            onClick={() => addTarget(item.id)}
          >
            <ItemName item={item} />
          </button>
        ))}
      </div>
    </div>
  );
}
