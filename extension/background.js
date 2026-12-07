// Activity Monitor Pro browser extension (Chrome and Edge, Manifest V3).
// Sends the active tab's address and title, and RingCentral web call state,
// to the desktop app listening on 127.0.0.1 only. Nothing is sent anywhere else.

const BRIDGE = 'http://127.0.0.1:47615';
const BROWSER = navigator.userAgent.includes('Edg/') ? 'edge' : 'chrome';
const DEFAULT_RC_HOSTS = ['app.ringcentral.com', 'v.ringcentral.com', 'video.ringcentral.com'];

let rcHosts = DEFAULT_RC_HOSTS;
let callActive = false;
let lastSent = '';

async function post(path, body) {
  try {
    const res = await fetch(BRIDGE + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    await chrome.storage.session.set({ connected: res.ok, lastContact: Date.now() });
    return res.ok;
  } catch {
    await chrome.storage.session.set({ connected: false });
    return false;
  }
}

async function refreshSettings() {
  try {
    const res = await fetch(BRIDGE + '/v1/ping');
    if (!res.ok) return;
    const data = await res.json();
    if (Array.isArray(data?.settings?.ringcentralWebHosts) && data.settings.ringcentralWebHosts.length) {
      rcHosts = data.settings.ringcentralWebHosts;
    }
    await chrome.storage.session.set({ connected: true, tracking: !!data.tracking, lastContact: Date.now() });
  } catch {
    await chrome.storage.session.set({ connected: false });
  }
}

/** Report the active tab of the last focused window. `force` = heartbeat even if unchanged. */
async function sendActiveTab(force = false) {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab || !tab.url) return;
  const key = `${tab.url}|${tab.title}`;
  if (!force && key === lastSent) return;
  lastSent = key;
  await post('/v1/tab', { browser: BROWSER, url: tab.url, title: tab.title || '' });
}

function isRingCentral(url) {
  try {
    const host = new URL(url).hostname;
    return rcHosts.some((h) => host === h || host.endsWith('.' + h));
  } catch {
    return false;
  }
}

/**
 * A RingCentral web call is considered live when a RingCentral tab is playing
 * audio, or a RingCentral Video meeting room is open.
 */
async function checkCalls(force = false) {
  const tabs = await chrome.tabs.query({});
  const rcTabs = tabs.filter((t) => t.url && isRingCentral(t.url));
  const live = rcTabs.find((t) => {
    if (t.audible) return true;
    try {
      const u = new URL(t.url);
      return /(^|\.)(v|video)\.ringcentral\.com$/.test(u.hostname) && u.pathname.length > 1;
    } catch {
      return false;
    }
  });
  const nowActive = !!live;
  // Heartbeat while active (the desktop app ends the call if heartbeats stop).
  if (nowActive !== callActive || (nowActive && force)) {
    callActive = nowActive;
    await post('/v1/call', { provider: 'ringcentral', active: nowActive, title: live?.title || 'RingCentral (browser)' });
  }
}

chrome.tabs.onActivated.addListener(() => void sendActiveTab());
chrome.tabs.onUpdated.addListener((_id, info, tab) => {
  if (tab.active && (info.url || info.title || info.status === 'complete')) void sendActiveTab();
  if ('audible' in info || info.url) void checkCalls();
});
chrome.tabs.onRemoved.addListener(() => void checkCalls());
chrome.windows.onFocusChanged.addListener((windowId) => {
  if (windowId !== chrome.windows.WINDOW_ID_NONE) void sendActiveTab(true);
});

chrome.alarms.create('heartbeat', { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== 'heartbeat') return;
  await refreshSettings();
  await sendActiveTab(true);
  await checkCalls(true);
});

chrome.runtime.onStartup.addListener(() => void refreshSettings());
chrome.runtime.onInstalled.addListener(() => void refreshSettings());
