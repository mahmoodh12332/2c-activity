import http from 'http';
import { BRIDGE_PORT } from '@shared';
import type { SessionManager } from './sessionManager';
import type { CallDetector } from './trackers/callDetector';

const MAX_BODY = 16 * 1024;

/**
 * Local HTTP endpoint for the company browser extension.
 * Listens on 127.0.0.1 only and accepts requests only from extension origins.
 *
 *   GET  /v1/ping                         -> { ok, tracking }
 *   POST /v1/tab  { browser, url, title } -> active tab changed / heartbeat
 *   POST /v1/call { provider, active, title } -> RingCentral web call state
 *
 * Pin the allowed extension IDs in admin panel > Settings once the extension
 * is published (or with AMP_EXTENSION_IDS, comma-separated).
 */
export function startBridge(sessions: SessionManager, calls: CallDetector): http.Server {
  const envIds = (process.env.AMP_EXTENSION_IDS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  // Allowed extension IDs come from company settings (admin panel) plus AMP_EXTENSION_IDS.
  // Empty list = accept any extension (handy while testing an unpacked extension).
  const originAllowed = (origin: string | undefined): boolean => {
    if (!origin) return false;
    const m = /^(chrome-extension|extension):\/\/([a-z0-9]+)$/i.exec(origin);
    if (!m) return false;
    const allowed = [...envIds, ...(sessions.currentSettings.allowedExtensionIds ?? [])];
    return allowed.length === 0 || allowed.includes(m[2]);
  };

  const server = http.createServer((req, res) => {
    const origin = req.headers.origin;
    if (!originAllowed(origin)) {
      res.writeHead(403).end();
      return;
    }
    res.setHeader('Access-Control-Allow-Origin', origin!);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    if (req.method === 'OPTIONS') {
      res.writeHead(204).end();
      return;
    }

    if (req.method === 'GET' && req.url === '/v1/ping') {
      sessions.extensionLastSeen = Date.now();
      json(res, 200, { ok: true, tracking: sessions.isRunning, settings: browserSettings(sessions) });
      return;
    }

    if (req.method !== 'POST') {
      res.writeHead(404).end();
      return;
    }

    let body = '';
    req.on('data', (chunk: Buffer) => {
      body += chunk.toString('utf8');
      if (body.length > MAX_BODY) req.destroy();
    });
    req.on('end', () => {
      let payload: Record<string, unknown>;
      try {
        payload = JSON.parse(body || '{}');
      } catch {
        json(res, 400, { ok: false });
        return;
      }
      if (req.url === '/v1/tab') {
        const url = String(payload.url ?? '');
        if (!/^https?:\/\//i.test(url)) {
          json(res, 200, { ok: true, ignored: true });
          return;
        }
        sessions.onTab({
          browser: payload.browser === 'edge' ? 'edge' : 'chrome',
          url: url.slice(0, 2000),
          title: String(payload.title ?? '').slice(0, 300),
          receivedAt: Date.now(),
        });
        json(res, 200, { ok: true });
      } else if (req.url === '/v1/call') {
        sessions.extensionLastSeen = Date.now();
        if (payload.provider === 'ringcentral') {
          calls.onBrowserCall(Boolean(payload.active), String(payload.title ?? 'RingCentral (browser)').slice(0, 200));
        }
        json(res, 200, { ok: true });
      } else {
        res.writeHead(404).end();
      }
    });
  });

  server.on('error', (err) => console.error('[bridge] server error', err));
  server.listen(BRIDGE_PORT, '127.0.0.1', () => console.log(`[bridge] listening on 127.0.0.1:${BRIDGE_PORT}`));
  return server;
}

function browserSettings(sessions: SessionManager) {
  const s = sessions.currentSettings;
  return { ringcentralWebHosts: s.callPatterns.ringcentralWebHosts, trackBrowser: s.trackBrowser };
}

function json(res: http.ServerResponse, status: number, data: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}
