import { browser } from 'wxt/browser';

import { redactSnippet } from '../audit/redact.ts';
import { stateFromLabel } from '../audit/runs.ts';
import type { AuditSelection, PageRun } from '../audit/types.ts';
import {
  AXE_ENGINE,
  INVENTORY_MAX,
  selectAxeRules,
  toInventory,
  toPageIssues,
} from '../scanner.ts';
import type { PageInventory, StateInfo } from '../scanner.ts';
import takeInventory from '@acessivo/scanner/page/inventory';
import { frameAddress, frameSources, runAxeInPage } from './page-functions.ts';
import type { AxeRunResult } from './page-functions.ts';

/** What the auditor tells about the run. */
export interface RunRequest {
  tabId: number;
  /** What the auditor set up before the checks ran; empty for the page as it loaded. */
  label: string;
  /** The page needs the auditor's own signed-in session. */
  signedIn: boolean;
  selection: AuditSelection;
}

/**
 * Turns what came back from the page into a run in the scanner's model.
 * Kept apart from the browser calls so it can be tested.
 */
export function toRun(options: {
  request: Omit<RunRequest, 'tabId'>;
  rules: string[];
  result: AxeRunResult;
  zoom: number;
  frames: { sources: string[]; reached: string[] };
  inventory?: PageInventory;
  now?: Date;
  id?: string;
}): PageRun {
  const { request, rules, result, zoom } = options;
  const env = result.environment;
  const label = request.label.trim();
  const stateInfo: StateInfo = {
    name: stateFromLabel(label),
    viewport: env.viewport,
    screen: env.screen,
    deviceScaleFactor: env.deviceScaleFactor,
    isMobile: env.isMobile,
    hasTouch: env.hasTouch,
    colorScheme: env.colorScheme,
    reducedMotion: env.reducedMotion,
    forcedColors: env.forcedColors,
    userAgent: env.userAgent,
    ...(label ? { label } : {}),
    zoom: Math.round(zoom * 100),
    signedIn: request.signedIn,
  };
  const inapplicable = new Set(result.inapplicable);
  const reached = new Set(options.frames.reached);
  return {
    id: options.id ?? crypto.randomUUID(),
    state: stateInfo.name as PageRun['state'],
    stateInfo,
    ranAt: (options.now ?? new Date()).toISOString(),
    url: env.url,
    title: env.title,
    engine: { name: AXE_ENGINE, version: result.axeVersion, rulesRun: rules.length },
    applied: rules.filter((r) => !inapplicable.has(r)),
    // The scanner's redaction, plus form field values (EXTENSION.md section 10).
    issues: toPageIssues(result).map((issue) => ({
      ...issue,
      nodes: issue.nodes.map((n) => ({ ...n, html: redactSnippet(n.html) })),
    })),
    framesNotChecked: [...new Set(options.frames.sources)]
      .filter((src) => !reached.has(src))
      .map((url) => ({
        url,
        reason: `The audit has no access to ${new URL(url).origin}, so this frame was not checked.`,
      })),
    ...(options.inventory ? { inventory: options.inventory } : {}),
  };
}

/**
 * Runs the automated checks in the auditor's tab, on request only
 * (EXTENSION.md section 6): injects axe-core into the page and the frames
 * the audit has access to, runs the rules for the audit's WCAG version and
 * level, and takes the page inventory with the scanner's own script.
 */
export async function runChecks(request: RunRequest, now?: Date): Promise<PageRun> {
  const { tabId, selection } = request;
  const rules = selectAxeRules({
    version: selection.wcagVersion,
    level: selection.level,
    bestPractices: selection.bestPractices,
  });
  await browser.scripting.executeScript({
    target: { tabId, allFrames: true },
    files: ['/axe.min.js'],
  });
  const reached = await browser.scripting.executeScript({
    target: { tabId, allFrames: true },
    func: frameAddress,
  });
  const [sources] = await browser.scripting.executeScript({
    target: { tabId },
    func: frameSources,
  });
  const [axe] = await browser.scripting.executeScript({
    target: { tabId },
    func: runAxeInPage,
    args: [rules],
  });
  if (!axe?.result) throw new Error('The automated checks returned no results.');
  const [inventory] = await browser.scripting.executeScript({
    target: { tabId },
    func: takeInventory,
    args: [{ max: INVENTORY_MAX }],
  });
  const zoom = await browser.tabs.getZoom(tabId);
  return toRun({
    request,
    rules,
    result: axe.result,
    zoom,
    frames: {
      sources: sources?.result ?? [],
      reached: reached.map((r) => r.result).filter((u): u is string => typeof u === 'string'),
    },
    ...(inventory?.result ? { inventory: toInventory(inventory.result) } : {}),
    ...(now ? { now } : {}),
  });
}
