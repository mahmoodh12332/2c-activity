import { spawn, type ChildProcessWithoutNullStreams } from 'child_process';

/**
 * Reads the address bar of the foreground Chrome / Edge window through Windows UI
 * Automation, so website addresses are recorded even without the browser extension.
 *
 * One long-lived, hidden PowerShell process answers requests of the form
 * "<window handle>\n" with "URL\t<handle>\t<address>\n". Readings are cached per
 * window + title, so a tab is read once when it changes, not every 2 seconds.
 */
const SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$A = [System.Windows.Automation.AutomationElement]
$editType = New-Object System.Windows.Automation.PropertyCondition($A::ControlTypeProperty, [System.Windows.Automation.ControlType]::Edit)
[Console]::Out.WriteLine('READY')
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($line -eq $null) { break }
  $value = ''
  try {
    $root = $A::FromHandle([IntPtr]::new([Int64]$line))
    $edit = $root.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $editType)
    if ($edit -ne $null) {
      $vp = $edit.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
      if ($vp -ne $null) { $value = $vp.Current.Value }
    }
  } catch { }
  $value = ($value -replace "[\\t\\r\\n]", ' ')
  [Console]::Out.WriteLine("URL\`t$line\`t$value")
  [Console]::Out.Flush()
}
`;

const TIMEOUT_MS = 2500;
const CACHE_MS = 15_000;
const BACKOFF_MS = 5 * 60_000;

/** Turn what the address bar shows into a URL ("github.com/x" -> "https://github.com/x"). */
export function normaliseAddress(value: string): string | null {
  const v = value.trim();
  if (!v || /\s/.test(v)) return null; // empty, or a search being typed
  if (/^(https?|file|chrome|edge|about):/i.test(v)) return /^https?:/i.test(v) ? v : null;
  if (!/^[\w-]+(\.[\w-]+)+(:\d+)?(\/.*)?$/.test(v)) return null; // not host-like
  return `https://${v}`;
}

export class BrowserUrlReader {
  private ps: ChildProcessWithoutNullStreams | null = null;
  private buffer = '';
  private pending = new Map<string, (url: string | null) => void>();
  private cache = new Map<string, { title: string; url: string | null; at: number }>();
  private failures = 0;
  private disabledUntil = 0;

  /** URL of the given browser window, or null if it can't be read. */
  async read(hwnd: number, title: string): Promise<string | null> {
    if (process.platform !== 'win32' || !hwnd || Date.now() < this.disabledUntil) return null;
    const key = String(hwnd);
    const cached = this.cache.get(key);
    if (cached && cached.title === title && Date.now() - cached.at < CACHE_MS) return cached.url;

    const raw = await this.ask(key);
    const url = raw === null ? null : normaliseAddress(raw);
    if (raw === null) {
      if (++this.failures >= 3) {
        console.warn('[browser-url] address bar not readable; pausing for 5 minutes');
        this.disabledUntil = Date.now() + BACKOFF_MS;
        this.failures = 0;
        this.restart();
      }
    } else {
      this.failures = 0;
    }
    this.cache.set(key, { title, url, at: Date.now() });
    if (this.cache.size > 50) this.cache.delete(this.cache.keys().next().value!);
    return url;
  }

  stop(): void {
    this.ps?.kill();
    this.ps = null;
    this.pending.forEach((resolve) => resolve(null));
    this.pending.clear();
  }

  private restart(): void {
    this.stop();
  }

  private ensure(): ChildProcessWithoutNullStreams | null {
    if (this.ps) return this.ps;
    try {
      const encoded = Buffer.from(SCRIPT, 'utf16le').toString('base64');
      const ps = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], {
        windowsHide: true,
      });
      ps.stdout.setEncoding('utf8');
      ps.stdout.on('data', (chunk: string) => this.onData(chunk));
      ps.stderr.on('data', () => undefined);
      ps.on('exit', () => {
        if (this.ps === ps) this.ps = null;
        this.pending.forEach((resolve) => resolve(null));
        this.pending.clear();
      });
      ps.on('error', (err) => {
        console.warn('[browser-url] could not start PowerShell', err.message);
        this.disabledUntil = Date.now() + BACKOFF_MS;
        this.ps = null;
      });
      this.ps = ps;
      return ps;
    } catch (err) {
      console.warn('[browser-url] spawn failed', err);
      this.disabledUntil = Date.now() + BACKOFF_MS;
      return null;
    }
  }

  private ask(hwnd: string): Promise<string | null> {
    const ps = this.ensure();
    if (!ps) return Promise.resolve(null);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(hwnd);
        resolve(null);
      }, TIMEOUT_MS);
      this.pending.set(hwnd, (url) => {
        clearTimeout(timer);
        resolve(url);
      });
      ps.stdin.write(`${hwnd}\n`);
    });
  }

  private onData(chunk: string): void {
    this.buffer += chunk;
    let nl: number;
    while ((nl = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, nl).replace(/\r$/, '');
      this.buffer = this.buffer.slice(nl + 1);
      const m = /^URL\t(\d+)\t(.*)$/.exec(line);
      if (!m) continue;
      const resolve = this.pending.get(m[1]);
      if (resolve) {
        this.pending.delete(m[1]);
        resolve(m[2]);
      }
    }
  }
}
