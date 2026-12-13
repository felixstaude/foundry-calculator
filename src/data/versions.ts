import type { IndexFile } from './schema';

/** Numeric parts of "v0.6.0.29665" / "0.6.0.29665" for ordering; non-numeric parts count as 0. */
function versionParts(v: string): number[] {
  return v.replace(/^v/, '').split('.').map((x) => Number.parseInt(x, 10) || 0);
}

export function compareVersions(a: string, b: string): number {
  const pa = versionParts(a);
  const pb = versionParts(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/**
 * Default version: the newest game build in the index, beta included (Felix plays the newest update),
 * falling back to the index's "latest" pointer.
 */
export function defaultVersion(index: IndexFile): string {
  let best: IndexFile['versions'][number] | undefined;
  for (const v of index.versions) {
    if (!best || compareVersions(v.gameVersion ?? v.version, best.gameVersion ?? best.version) > 0) best = v;
  }
  return best?.version ?? index.latest;
}
