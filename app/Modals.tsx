'use client';
import { useEffect, useState } from 'react';
import { toast } from './Toast';

const hourLabel = (h: number) => `${((h + 11) % 12) + 1}${h < 12 ? 'am' : 'pm'}`;

export function SettingsModal({ editKey, onClose }: { editKey: string; onClose: () => void }) {
  const [on, setOn] = useState(false);
  const [start, setStart] = useState(1);
  const [end, setEnd] = useState(8);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch('/api/config').then((r) => r.json()).then((d) => {
      if (d.quietHours) { setOn(true); setStart(d.quietHours.start); setEnd(d.quietHours.end); }
    }).catch(() => {});
  }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [onClose]);

  const save = async () => {
    setSaving(true);
    const r = await fetch('/api/config', { method: 'PATCH', headers: { 'content-type': 'application/json', 'x-edit-key': editKey }, body: JSON.stringify({ quietHours: on ? { start, end } : null }) });
    setSaving(false);
    if (r.ok) { toast('Settings saved', 'ok'); onClose(); } else toast('Save failed', 'err');
  };

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
        <h2>Settings</h2>
        <p className="step-sub">Global preferences for all watchers.</p>
        <div className="field">
          <div className={`toggle ${on ? 'on' : ''}`} onClick={() => setOn(!on)}>🌙 Quiet hours — hold alerts overnight {on ? '✓' : ''}</div>
          <div className="note">During quiet hours no alerts are sent; matches still show in the app, and you get one “what’s available” summary when quiet hours end.</div>
        </div>
        {on && (
          <div className="row2">
            <div className="field">
              <label>From</label>
              <select className="input" value={start} onChange={(e) => setStart(Number(e.target.value))}>
                {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
              </select>
            </div>
            <div className="field">
              <label>Until</label>
              <select className="input" value={end} onChange={(e) => setEnd(Number(e.target.value))}>
                {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
              </select>
            </div>
          </div>
        )}
        <div className="modal-foot">
          <button className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" onClick={save} disabled={saving}>{saving ? <span className="spin" /> : 'Save'}</button>
        </div>
      </div>
    </div>
  );
}

interface LogRow { ts: string; outcome: string; note: string; watcher_id: string | null }
const LABELS: Record<string, string> = { alert: '🎟️ Seat alert', wake_digest: '☀️ Morning summary', alert_suppressed: '🌙 Held (quiet hours)', schedule_released: '📅 Schedule released', done: '✔️ Finished' };

export function HistoryModal({ editKey, names, onClose }: { editKey: string; names: Record<string, string>; onClose: () => void }) {
  const [rows, setRows] = useState<LogRow[] | null>(null);
  useEffect(() => {
    fetch('/api/activity', { headers: { 'x-edit-key': editKey } }).then((r) => r.json())
      .then((d) => setRows((d.recent || []).filter((x: LogRow) => LABELS[x.outcome]))).catch(() => setRows([]));
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [editKey, onClose]);

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
        <h2>Alert history</h2>
        <p className="step-sub">Recent alerts and events across your watchers.</p>
        {!rows ? <div style={{ padding: 20 }}><span className="spin" /></div>
          : rows.length === 0 ? <p className="note">No alerts yet.</p>
            : <div className="st-list" style={{ maxHeight: 380 }}>
                {rows.map((x, i) => (
                  <div className="st-row" key={i} style={{ cursor: 'default' }}>
                    <span className="st-when">{LABELS[x.outcome]} <small>· {x.watcher_id && names[x.watcher_id] ? names[x.watcher_id] : ''}</small><br /><small style={{ color: 'var(--ink-dim)' }}>{x.note}</small></span>
                    <span className="st-remain">{rel(x.ts)}</span>
                  </div>
                ))}
              </div>}
        <div className="modal-foot"><span /><button className="btn" onClick={onClose}>Close</button></div>
      </div>
    </div>
  );
}

function rel(iso: string): string {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 90) return `${Math.round(s)}s ago`;
  if (s < 5400) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}
