import { describe, expect, it } from 'vitest';
import { compareVersions, defaultVersion } from '../src/data/versions';

describe('version selection', () => {
  it('orders game builds numerically', () => {
    expect(compareVersions('v0.6.0.29665', 'v0.6.0.26518')).toBeGreaterThan(0);
    expect(compareVersions('v0.10.0.1', 'v0.9.9.99999')).toBeGreaterThan(0);
    expect(compareVersions('v0.6.0.26518', '0.6.0.26518')).toBe(0);
  });

  it('defaults to the newest build, beta included, not the stable "latest" pointer', () => {
    const index = {
      latest: 'v0.6.0.26518',
      versions: [
        { version: 'v0.6.0.26518', gameVersion: '0.6.0.26518', channel: 'stable' },
        { version: 'v0.6.0.29665', gameVersion: '0.6.0.29665', channel: 'beta' },
      ],
    };
    expect(defaultVersion(index)).toBe('v0.6.0.29665');
  });

  it('falls back to latest without versions', () => {
    expect(defaultVersion({ latest: 'x', versions: [] })).toBe('x');
  });
});
