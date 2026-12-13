import { iconUrl } from '../icons';

/** Building icon from public/icons when there is one; nothing otherwise, so tables stay compact. */
export function MachineIcon({ gameId }: { gameId?: string }) {
  const url = gameId && iconUrl(gameId);
  if (!url) return null;
  return <img src={url} alt="" className="inline-block h-5 w-5 shrink-0 object-contain" loading="lazy" />;
}
