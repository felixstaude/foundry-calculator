/** Raw files of one data version, before validation. Shared by the app, the worker and the tests. */

/** Which export layout the data repo serves: "v1" under /v1, or the older root layout. */
export type DataFormat = 'v1' | 'legacy';

export interface LegacyFiles {
  format: 'legacy';
  version: string;
  recipes: unknown;
  machines: unknown;
  tags: unknown;
  /** Optional; undefined when the version has no logistics.json. */
  logistics?: unknown;
}

export interface V1Files {
  format: 'v1';
  version: string;
  recipes: unknown;
  items: unknown;
  machines: unknown;
  tags: unknown;
  elements: unknown;
  research: unknown;
  /** Localization files by language; a missing language falls back to English names. */
  loc: Record<string, unknown>;
  logistics?: unknown;
  /** Optional assembly_line.json. */
  assemblyLine?: unknown;
}

export type RawGameFiles = LegacyFiles | V1Files;
