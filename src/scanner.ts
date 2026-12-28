import { provideData } from '@acessivo/scanner/core';
import axeRules from '@acessivo/scanner/data/axe-rules.json' with { type: 'json' };
import manual from '@acessivo/scanner/data/manual.json' with { type: 'json' };
import profiles from '@acessivo/scanner/data/profiles.json' with { type: 'json' };
import standards from '@acessivo/scanner/data/standards.json' with { type: 'json' };
import wcag from '@acessivo/scanner/data/wcag.json' with { type: 'json' };
import scannerPackage from '@acessivo/scanner/package.json' with { type: 'json' };

/**
 * The scanner's data, given to its browser-safe core once, before anything
 * else uses it (EXTENSION.md section 11). Import this module, rather than
 * "@acessivo/scanner/core" directly, wherever the data is needed.
 */
provideData({
  'wcag.json': wcag,
  'axe-rules.json': axeRules,
  'standards.json': standards,
  'profiles.json': profiles,
  'manual.json': manual,
});

/** The version of @acessivo/scanner the extension is built with. */
export const SCANNER_VERSION: string = scannerPackage.version;

export * from '@acessivo/scanner/core';
