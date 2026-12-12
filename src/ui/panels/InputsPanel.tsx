import { useT } from '../../i18n';
import { useStore } from '../../state/store';
import { IconButton } from '../components/IconButton';
import { ItemLink } from '../components/ItemLink';
import { ItemPicker } from '../components/ItemPicker';
import { Section } from '../components/Section';
import { itemOf, useData } from '../context';

export function InputsPanel() {
  const t = useT();
  const data = useData();
  const inputs = useStore((s) => s.plan.inputs);
  const toggleInput = useStore((s) => s.toggleInput);

  return (
    <Section title={t.inputs} hint={t.inputsHint}>
      {inputs.length > 0 && (
        <ul className="mb-2 space-y-1">
          {inputs.map((id) => {
            const item = itemOf(data, id);
            return (
              <li key={id} className="flex items-center gap-2">
                <ItemLink item={item} className="flex-1 text-sm" />
                <IconButton label={`${t.removeInput}: ${item.name}`} onClick={() => toggleInput(id)}>
                  ✕
                </IconButton>
              </li>
            );
          })}
        </ul>
      )}
      <ItemPicker placeholder={t.addInput} exclude={inputs} onPick={toggleInput} />
    </Section>
  );
}
