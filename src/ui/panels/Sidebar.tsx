import { FactoryBar } from './FactoryBar';
import { InputsPanel } from './InputsPanel';
import { MachinesPanel } from './MachinesPanel';
import { PlanningPanel } from './PlanningPanel';
import { TargetsPanel } from './TargetsPanel';

export function Sidebar() {
  return (
    <aside className="shrink-0 border-zinc-800 bg-zinc-950 md:w-80 md:overflow-y-auto md:border-r lg:w-96">
      <FactoryBar />
      <TargetsPanel />
      <PlanningPanel />
      <InputsPanel />
      <MachinesPanel />
    </aside>
  );
}
