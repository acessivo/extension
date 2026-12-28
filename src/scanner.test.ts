import axePackage from 'axe-core/package.json' with { type: 'json' };
import { describe, expect, it } from 'vitest';

import packageJson from '../package.json' with { type: 'json' };
import { SCANNER_VERSION, axeRulesData, criteriaInScope, profilesData } from './scanner.ts';

describe('the scanner package', () => {
  it('is pinned to an exact version', () => {
    expect(packageJson.dependencies['@acessivo/scanner']).toBe(SCANNER_VERSION);
  });

  it('gives its data to the core', () => {
    expect(criteriaInScope('2.2', 'AA').length).toBeGreaterThan(50);
    expect(profilesData().profiles.map((p) => p.id)).toContain('wcag22-aa');
  });

  it('pins the same axe-core version as the extension bundles (EXTENSION.md section 6)', () => {
    expect(axePackage.version).toBe(axeRulesData().engineVersion);
    expect(packageJson.dependencies['axe-core']).toBe(axeRulesData().engineVersion);
  });
});
