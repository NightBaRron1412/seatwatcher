'use client';
import { useEffect, useState } from 'react';
import { hourLabel } from '@/lib/describe';
import type { HealthView } from './Dashboard';
import { toast } from './Toast';
import { Sheet, Switch, ago, api } from './ui';

interface LogRow { ts: string; outcome: string; note: string; watcher_id: string | null }
// consumer-meaningful events only; raw poll/cron chatter stays out of the UI
const LABELS: Record<string, string> = {
  alert: 'Alert sent', notify_error: 'Alert failed to send', new_showtimes: 'New screenings', schedule_released: 'Showtimes released',
  alert_suppressed: 'Held for quiet hours', wake_digest: 'Morning summary', done: 'Watch finished', health_alert: 'System problem reported',
};

export function SettingsSheet({ editKey, health, names, onClose, onLock }: {
  editKey: string; health: HealthView | null; names: Record<string, string>; onClose: () => void; onLock: () => void;
}) {
  const [quiet, setQuiet] = useState(false);
  const [start, setStart] = useState(1);
  const [end, setEnd] = useState(8);
  const [savingQuiet, setSavingQuiet] = useState(false);
  const [log, setLog] = useState<LogRow[] | null>(null);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    fetch('/api/config').then((r) => r.json()).then((d) => { if (d.quietHours) { setQuiet(true); setStart(d.quietHours.start); setEnd(d.quietHours.end); } }).catch(() => {});
    api<{ recent: LogRow[] }>(editKey, '/api/activity').then((d) => setLog(d.recent.filter((x) => LABELS[x.outcome]))).catch(() => setLog([]));
  }, [editKey]);

  const saveQuiet = async (on: boolean, s = start, e = end) => {
    setSavingQuiet(true);
    try { await api(editKey, '/api/config', { method: 'PATCH', body: JSON.stringify({ quietHours: on ? { start: s, end: e } : null }) }); toast(on ? 'Quiet hours saved' : 'Quiet hours off', 'ok'); }
    catch (err) { toast((err as Error).message, 'err'); }
    setSavingQuiet(false);
  };
  const test = async () => {
    setTesting(true);
    try {
      const d = await api<{ email: boolean; telegram: boolean; configured: { email: boolean; telegram: boolean } }>(editKey, '/api/test-alert');
      const part = (ok: boolean, conf: boolean, n: string) => `${n} ${ok ? 'sent' : conf ? 'failed' : 'not set up'}`;
      toast(`${part(d.email, d.configured.email, 'Email')} · ${part(d.telegram, d.configured.telegram, 'Telegram')}`, d.email || d.telegram ? 'ok' : 'err');
    } catch (e) { toast((e as Error).message, 'err'); }
    setTesting(false);
  };

  const row = (label: string, ok: boolean | null, text: string) => (
    <><dt>{label}</dt><dd><span className={`dot ${ok === null ? 'idle' : ok ? 'ok' : 'warn'}`} aria-hidden />{text}</dd></>
  );
  const mins = health?.lastPollAgoSec != null ? Math.round(health.lastPollAgoSec / 60) : null;

  return (
    <Sheet title="Settings" onClose={onClose} narrow>
      <section className="step" aria-labelledby="sys-h">
        <div className="step-h"><h3 id="sys-h">System status</h3></div>
        {!health ? <div className="skeleton" style={{ height: 96 }} /> : (
          <dl className="kv">
            {row('Website', true, 'Online')}
            {row('Database', health.database !== false, health.database === false ? 'Rejecting access' : 'Connected')}
            {row('Seat checks', health.monitoring === 'ok', health.monitoring === 'never' ? 'Never run' : mins === null ? '—' : mins < 1 ? 'Ran under a minute ago' : `Ran ${mins} min ago`)}
            {row('Cineplex', health.cineplexReachable, health.cineplexReachable ? 'Responding' : 'Not responding')}
            {row('Alert delivery', health.notifyFailures === 0, health.notifyFailures ? `${health.notifyFailures} failed today` : 'No failures today')}
          </dl>
        )}
        {health && health.problems.length > 0 && <ul style={{ margin: '12px 0 0 18px', fontSize: 13.5 }} className="muted">{health.problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      </section>

      <section className="step" aria-labelledby="alerts-h">
        <div className="step-h"><h3 id="alerts-h">Alerts</h3></div>
        <Switch on={quiet} onChange={(v) => { setQuiet(v); saveQuiet(v); }} title="Quiet hours"
          desc="Hold alerts overnight. Matches still appear here, and you get one summary when quiet hours end." />
        {quiet && (
          <div className="pair" style={{ paddingLeft: 48 }}>
            <label><span className="label">From</span>
              <select className="input" value={start} disabled={savingQuiet} onChange={(e) => { const v = Number(e.target.value); setStart(v); if (v !== end) saveQuiet(true, v, end); }}>
                {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
              </select></label>
            <label><span className="label">Until</span>
              <select className="input" value={end} disabled={savingQuiet} onChange={(e) => { const v = Number(e.target.value); setEnd(v); if (v !== start) saveQuiet(true, start, v); }}>
                {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
              </select></label>
          </div>
        )}
        <div className="field">
          <button className="btn" onClick={test} disabled={testing}>{testing ? <span className="spin" /> : null}Send a test alert</button>
          <p className="hint">Sends one clearly marked sample to each channel that’s set up</p>
        </div>
      </section>

      <section className="step" aria-labelledby="act-h">
        <div className="step-h"><h3 id="act-h">Recent activity</h3></div>
        {!log ? <div className="skeleton" style={{ height: 80 }} /> : log.length === 0 ? <p className="muted" style={{ fontSize: 14 }}>No alerts yet.</p> : (
          <ul className="log">
            {log.slice(0, 15).map((x, i) => (
              <li key={i}>
                <span><b style={{ fontWeight: 600 }}>{LABELS[x.outcome]}</b>{x.watcher_id && names[x.watcher_id] ? ` · ${names[x.watcher_id]}` : ''}<br /><span className="faint">{x.note}</span></span>
                <span className="faint">{ago(x.ts)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="step">
        <button className="btn quiet" onClick={onLock}>Lock this device</button>
      </section>
    </Sheet>
  );
}
