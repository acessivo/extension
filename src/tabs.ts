import { browser } from 'wxt/browser';

export interface TabPage {
  tabId: number;
  url: string;
  title: string;
}

const isWeb = (url: string | undefined): url is string => url !== undefined && /^https?:/.test(url);

/**
 * The web page in front of the auditor: the active tab of the window the
 * side panel belongs to. The browser gives its address only for sites the
 * audit has access to. When the side panel is open as a tab of its own, the
 * web page used last is taken instead.
 */
export async function currentWebPage(): Promise<TabPage | undefined> {
  const [active] = await browser.tabs.query({ active: true, currentWindow: true });
  if (active?.id !== undefined && isWeb(active.url)) {
    return { tabId: active.id, url: active.url, title: active.title ?? '' };
  }
  const web = (await browser.tabs.query({})).filter(
    (t) => t.id !== undefined && isWeb(t.url) && t.id !== active?.id,
  );
  web.sort((a, b) => b.lastAccessed - a.lastAccessed);
  const last = web[0];
  return last?.id !== undefined && isWeb(last.url)
    ? { tabId: last.id, url: last.url, title: last.title ?? '' }
    : undefined;
}
