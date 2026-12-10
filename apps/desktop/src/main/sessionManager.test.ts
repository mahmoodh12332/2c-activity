import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, mergeSettings, type QueueItem } from '@shared';
import { SessionManager, cleanBrowserTitle, type WindowSnapshot } from './sessionManager';
import { normaliseAddress } from './trackers/browserUrl';
import type { LocalQueue } from './queue';

/** In-memory stand-in for the encrypted file queue. */
function fakeQueue() {
  const items: QueueItem[] = [];
  const q = { push: (x: QueueItem[]) => items.push(...x), get size() { return items.length; } };
  return { items, queue: q as unknown as LocalQueue };
}

const code: WindowSnapshot = { appName: 'Visual Studio Code', processName: 'code.exe', exePath: 'C:/code.exe', title: 'index.ts' };
const chrome: WindowSnapshot = { appName: 'Google Chrome', processName: 'chrome.exe', exePath: 'C:/chrome.exe', title: 'GitHub - Google Chrome' };

const of = (items: QueueItem[], col: QueueItem['collection']) => items.filter((i) => i.collection === col).map((i) => i.data as unknown as Record<string, unknown>);

describe('SessionManager', () => {
  let items: QueueItem[];
  let sm: SessionManager;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 7, 10, 0, 0)); // local 10:00
    const f = fakeQueue();
    items = f.items;
    sm = new SessionManager(f.queue);
  });
  afterEach(() => {
    sm.stop();
    vi.useRealTimers();
  });

  const advance = (sec: number) => vi.advanceTimersByTime(sec * 1000);

  it('records an app session with duration and time zone, plus a matching activity', () => {
    sm.start('u1', DEFAULT_SETTINGS);
    sm.onWindow(code);
    advance(90);
    sm.onWindow(null);
    const apps = of(items, 'application_logs');
    expect(apps).toHaveLength(1);
    expect(apps[0]).toMatchObject({ appName: 'Visual Studio Code', windowTitle: 'index.ts', durationSec: 90, day: '2026-12-07' });
    expect(typeof apps[0].tz).toBe('string');
    const act = of(items, 'activities');
    expect(act[0]).toMatchObject({ type: 'app', refCollection: 'application_logs' });
    expect(items.find((i) => i.collection === 'activities')!.data).toHaveProperty('refId', items.find((i) => i.collection === 'application_logs')!.id);
  });

  it('drops sub-1.5-second flicker between windows', () => {
    sm.start('u1', DEFAULT_SETTINGS);
    sm.onWindow(code);
    advance(1);
    sm.onWindow(chrome);
    advance(30);
    sm.onWindow(null);
    expect(of(items, 'application_logs')).toHaveLength(0);
    // Browser without an address: still browser time, described by the page title.
    expect(of(items, 'browser_logs')[0]).toMatchObject({ browser: 'chrome', domain: '', pageTitle: 'GitHub', source: 'window_title', durationSec: 30 });
  });

  it('keeps one session per app while its window title changes, with time per title', () => {
    sm.start('u1', DEFAULT_SETTINGS);
    sm.onWindow(code);
    for (let i = 0; i < 10; i++) {
      advance(2);
      sm.onWindow({ ...code, title: i % 2 ? 'index.ts' : 'App.tsx' }); // title flips every 2 s
    }
    advance(40);
    sm.onWindow(null);
    const apps = of(items, 'application_logs');
    expect(apps).toHaveLength(1);
    expect(apps[0].durationSec).toBe(60);
    expect(apps[0].windowTitle).toBe('index.ts');
    expect(apps[0].titles).toEqual([
      { title: 'index.ts', sec: 50 },
      { title: 'App.tsx', sec: 10 },
    ]);
  });

  it('groups a website visit by domain and lists the pages, using the address bar when there is no extension', () => {
    sm.start('u1', DEFAULT_SETTINGS);
    const tab = (url: string, title: string) => ({ browser: 'chrome', url, title, receivedAt: Date.now() });
    sm.onWindow(chrome, tab('https://github.com/org/repo', 'Repo'));
    advance(20);
    sm.onWindow({ ...chrome, title: 'Issues - Google Chrome' }, tab('https://github.com/org/repo/issues', 'Issues'));
    advance(40);
    sm.onWindow({ ...chrome, title: 'Mail - Google Chrome' }, tab('https://mail.google.com/', 'Mail'));
    advance(10);
    sm.onWindow(null);
    const browser = of(items, 'browser_logs');
    expect(browser).toHaveLength(2);
    expect(browser[0]).toMatchObject({ domain: 'github.com', durationSec: 60, url: 'https://github.com/org/repo/issues', pageTitle: 'Issues', source: 'address_bar' });
    expect(browser[0].pages).toEqual([
      { url: 'https://github.com/org/repo/issues', title: 'Issues', sec: 40 },
      { url: 'https://github.com/org/repo', title: 'Repo', sec: 20 },
    ]);
    expect(browser[1]).toMatchObject({ domain: 'mail.google.com', durationSec: 10 });
    expect(of(items, 'activities').filter((a) => a.type === 'browser').map((a) => a.label)).toEqual(['Google Chrome - github.com', 'Google Chrome - mail.google.com']);
  });

  it('cleans browser window titles and address-bar text', () => {
    expect(cleanBrowserTitle('GitHub - Google Chrome')).toBe('GitHub');
    expect(cleanBrowserTitle('Inbox - Work - Microsoft\u200b Edge')).toBe('Inbox');
    expect(normaliseAddress('github.com/org/repo')).toBe('https://github.com/org/repo');
    expect(normaliseAddress('https://mail.google.com/u/0/')).toBe('https://mail.google.com/u/0/');
    expect(normaliseAddress('how to cook rice')).toBeNull();
    expect(normaliseAddress('chrome://settings')).toBeNull();
    expect(normaliseAddress('')).toBeNull();
  });

  it('records the app start as an event', () => {
    sm.start('u1', DEFAULT_SETTINGS);
    expect(of(items, 'app_events')[0]).toMatchObject({ type: 'app_started', durationSec: 0 });
  });

  it('uses the extension tab for browser time, honouring domain-only mode and exclusions', () => {
    sm.start('u1', mergeSettings({ urlMode: 'domain', excludedDomains: ['bank.com'] }));
    sm.onWindow(chrome);
    sm.onTab({ browser: 'chrome', url: 'https://github.com/org/repo?q=1', title: 'Repo', receivedAt: Date.now() });
    advance(60);
    sm.onTab({ browser: 'chrome', url: 'https://my.bank.com/accounts', title: 'Bank', receivedAt: Date.now() });
    advance(60);
    sm.onWindow(null);
    const browser = of(items, 'browser_logs');
    expect(browser).toHaveLength(1);
    expect(browser[0]).toMatchObject({ domain: 'github.com', url: 'github.com', pageTitle: '', durationSec: 60 });
  });

  it('ignores excluded applications', () => {
    sm.start('u1', mergeSettings({ excludedApps: ['code.exe'] }));
    sm.onWindow(code);
    advance(120);
    sm.onWindow(null);
    expect(of(items, 'application_logs')).toHaveLength(0);
  });

  it('back-dates idle to when input stopped, and never marks a call as idle', () => {
    sm.start('u1', DEFAULT_SETTINGS);
    sm.onWindow(code);
    advance(300);
    sm.setInputIdleSeconds(120); // idle monitor: no input for a while...
    advance(300);
    sm.setInputIdleSeconds(300);
    sm.onIdleChange(true, Date.now() - 300_000); // ...idle for the last 5 min
    advance(60);
    sm.onIdleChange(false, Date.now());
    expect(of(items, 'application_logs')[0].durationSec).toBe(300);
    expect(of(items, 'activities').find((a) => a.type === 'idle')!.durationSec).toBe(360);

    items.length = 0;
    sm.onCalls([{ provider: 'zoom', detectedBy: 'window', title: 'Zoom Meeting' }]);
    sm.onIdleChange(true, Date.now());
    advance(120);
    sm.onCalls([]);
    expect(of(items, 'activities').some((a) => a.type === 'idle')).toBe(false);
    expect(of(items, 'calls')[0]).toMatchObject({ provider: 'zoom', durationSec: 120 });
  });

  it('records pause and resume as events and as a pause activity', () => {
    sm.start('u1', DEFAULT_SETTINGS);
    sm.onWindow(code);
    advance(60);
    sm.pause(15);
    advance(300);
    sm.resume();
    const events = of(items, 'app_events').map((e) => e.type);
    expect(events).toEqual(['app_started', 'tracking_paused', 'tracking_resumed']);
    expect(of(items, 'activities').find((a) => a.type === 'pause')!.durationSec).toBe(300);
  });

  it('auto-resumes after a timed pause', () => {
    sm.start('u1', DEFAULT_SETTINGS);
    sm.pause(15);
    advance(15 * 60 + 1);
    expect(sm.getStatus().state).toBe('active');
  });

  it('records why tracking stopped', () => {
    sm.start('u1', DEFAULT_SETTINGS);
    sm.stop('app_quit');
    expect(of(items, 'app_events').map((e) => e.type)).toEqual(['app_started', 'app_quit']);
  });

  it('queues an app_killed event for the previous user, dated when the app was last alive', () => {
    const lastAlive = new Date(2026, 11, 6, 23, 50, 0).getTime(); // yesterday
    sm.recordPastEvent('u9', 'app_killed', 'killed', lastAlive);
    const item = items.find((i) => i.collection === 'app_events')!;
    expect(item.uid).toBe('u9');
    expect(item.data).toMatchObject({ type: 'app_killed', startedAt: lastAlive, endedAt: lastAlive, durationSec: 0, day: '2026-12-06' });
    // Never dated in the future.
    sm.recordPastEvent('u9', 'app_killed', 'x', Date.now() + 60_000);
    expect(items.at(-1)!.data.startedAt).toBe(Date.now());
  });

  it('splits a session at local midnight', () => {
    vi.setSystemTime(new Date(2026, 11, 7, 23, 58, 0));
    sm.start('u1', DEFAULT_SETTINGS);
    sm.onWindow(code);
    advance(5 * 60); // 23:58 -> 00:03
    sm.onWindow(null);
    const apps = of(items, 'application_logs');
    expect(apps.map((a) => [a.day, a.durationSec])).toEqual([
      ['2026-12-07', 120],
      ['2026-12-08', 180],
    ]);
  });

  it('does not save a session early while input has stopped', () => {
    sm.start('u1', DEFAULT_SETTINGS);
    sm.onWindow(code);
    sm.setInputIdleSeconds(90);
    advance(11 * 60);
    expect(of(items, 'application_logs')).toHaveLength(0);
  });

  it('cuts long sessions into 10-minute pieces so dashboards stay current', () => {
    sm.start('u1', DEFAULT_SETTINGS);
    sm.onWindow(code);
    advance(25 * 60);
    sm.onWindow(null);
    const total = of(items, 'application_logs').reduce((acc, a) => acc + (a.durationSec as number), 0);
    expect(of(items, 'application_logs').length).toBeGreaterThanOrEqual(2);
    expect(total).toBe(25 * 60);
  });
});
