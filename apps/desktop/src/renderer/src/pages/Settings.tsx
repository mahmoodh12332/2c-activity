import { useEffect, useState } from 'react';
import { formatDuration, zoneLabel, currentTimeZone, type LiveStatus } from '@shared';
import type { UpdateState } from '../../../preload/api';
import { useAuth } from '../auth';

export default function Settings({ status, appVersion }: { status: LiveStatus | null; appVersion: string }) {
  const { profile, settings, signOut } = useAuth();
  const [launchAtLogin, setLaunchAtLogin] = useState(false);
  const [update, setUpdate] = useState<UpdateState>({ status: 'idle' });

  useEffect(() => {
    void window.api.getLaunchAtLogin().then(setLaunchAtLogin);
    void window.api.getUpdate().then(setUpdate);
    return window.api.onUpdateState(setUpdate);
  }, [settings.enforceLaunchAtLogin]);

  const toggleLaunch = async () => {
    setLaunchAtLogin(await window.api.setLaunchAtLogin(!launchAtLogin));
  };

  const enforced = settings.enforceLaunchAtLogin;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      {update.status === 'ready' && (
        <div className="card flex items-center justify-between gap-4 border-brand-100 bg-brand-50">
          <div>
            <p className="font-medium">Update ready: version {update.version}</p>
            <p className="text-sm text-slate-600">It installs automatically next time the app restarts, or now.</p>
          </div>
          <button className="btn-primary" onClick={() => void window.api.installUpdate()}>
            Restart to update
          </button>
        </div>
      )}

      <section className="card space-y-4">
        <h2 className="font-semibold">This computer</h2>
        <label className="flex items-center justify-between">
          <span>
            <span className="block text-sm font-medium">Start when Windows starts</span>
            <span className="text-sm text-slate-500">
              {enforced ? 'Required by your company: the app opens in the tray at sign-in.' : 'Opens in the tray at sign-in so tracking is never missed.'}
            </span>
          </span>
          <input
            type="checkbox"
            className="h-5 w-5"
            checked={enforced || launchAtLogin}
            disabled={enforced}
            onChange={() => void toggleLaunch()}
          />
        </label>
        <div className="flex items-center justify-between border-t border-slate-100 pt-4">
          <span>
            <span className="block text-sm font-medium">Browser extension</span>
            <span className="text-sm text-slate-500">Needed to record website addresses and RingCentral calls in the browser.</span>
          </span>
          <span className={`text-sm font-medium ${status?.extensionConnected ? 'text-emerald-700' : 'text-rose-600'}`}>
            {status?.extensionConnected ? 'Connected' : 'Not connected'}
          </span>
        </div>
        <div className="flex items-center justify-between border-t border-slate-100 pt-4">
          <span>
            <span className="block text-sm font-medium">Troubleshooting</span>
            <span className="text-sm text-slate-500">Log files help your administrator diagnose problems.</span>
          </span>
          <button className="btn-secondary" onClick={() => void window.api.openLogs()}>
            Open log folder
          </button>
        </div>
      </section>

      <section className="card space-y-2 text-sm">
        <h2 className="mb-2 font-semibold">Company tracking policy</h2>
        <Row label="Idle after" value={formatDuration(settings.idleThresholdSec)} />
        <Row label="Applications" value={settings.trackApps ? 'Recorded' : 'Off'} />
        <Row label="Websites" value={settings.trackBrowser ? (settings.urlMode === 'full' ? 'Full address recorded' : 'Domain only') : 'Off'} />
        <Row label="Zoom / RingCentral calls" value={settings.trackCalls ? 'Recorded (start, end, length)' : 'Off'} />
        <Row label="Work hours" value={`${settings.workHours.start}–${settings.workHours.end} (${settings.workHours.timeZone})`} />
        <Row label="Records kept for" value={`${settings.retentionDays} days`} />
        <p className="pt-2 text-slate-500">These settings are managed by your administrator.</p>
      </section>

      <section className="card space-y-3 text-sm">
        <h2 className="font-semibold">Account</h2>
        <Row label="Signed in as" value={profile?.email ?? ''} />
        <Row label="Role" value={profile?.role ?? ''} />
        <Row label="Time zone" value={`${currentTimeZone()} (${zoneLabel()})`} />
        <Row
          label="App version"
          value={`${appVersion}${update.status === 'downloading' ? ` · downloading ${update.version ?? 'update'}…` : update.status === 'checking' ? ' · checking for updates…' : ''}`}
        />
        <button className="btn-secondary mt-2" onClick={() => void signOut()}>
          Sign out
        </button>
        <p className="text-slate-500">Signing out stops tracking on this computer and is visible to your administrator.</p>
      </section>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <span className="text-slate-500">{label}</span>
      <span className="text-right font-medium">{value}</span>
    </div>
  );
}
