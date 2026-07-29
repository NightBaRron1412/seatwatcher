'use client';
import { useCallback, useEffect, useState } from 'react';
import type { Movie, SeatMap, Theatre, Watcher } from '@/lib/types';
import Wizard from './Wizard';
import { toast } from './Toast';

function StatusPill({ s }: { s: string }) {
  const map: Record<string, [string, string]> = {
    active: ['active', 'Watching'], waiting_schedule: ['waiting', 'Waiting for schedule'],
    paused: ['paused', 'Paused'], done: ['done', 'Done'],
  };
  const [cls, label] = map[s] || ['paused', s];
  return <span className={`pill ${cls}`}><span className="dot" />{label}</span>;
}

const ORDER: Record<string, number> = { active: 0, waiting_schedule: 1, paused: 2, done: 3 };

export default function Dashboard() {
  const [key, setKey] = useState('');
  const [watchers, setWatchers] = useState<Watcher[]>([]);
  const [movies, setMovies] = useState<Movie[]>([]);
  const [theatres, setTheatres] = useState<Theatre[]>([]);
  const [wizard, setWizard] = useState(false);
  const [editing, setEditing] = useState<Watcher | null>(null);
  const [loading, setLoading] = useState(true);
  const [health, setHealth] = useState<{ ok: boolean; problems: string[] } | null>(null);

  useEffect(() => { setKey(localStorage.getItem('sw_key') || ''); }, []);
  const unlocked = !!key;

  const load = useCallback(async (k: string) => {
    if (!k) { setWatchers([]); setLoading(false); return; }
    const r = await fetch('/api/watchers', { headers: { 'x-edit-key': k } }).then((x) => x.json()).catch(() => []);
    const list: Watcher[] = Array.isArray(r) ? r : [];
    list.sort((a, b) => (ORDER[a.status] ?? 9) - (ORDER[b.status] ?? 9) || (a.created_at < b.created_at ? 1 : -1));
    setWatchers(list); setLoading(false);
  }, []);
  useEffect(() => { load(key); }, [load, key]);
  useEffect(() => { fetch('/api/health').then((r) => r.json()).then(setHealth).catch(() => {}); }, []);

  const ensureCatalog = () => {
    if (!movies.length) fetch('/api/cineplex/movies').then((r) => r.json()).then((d) => Array.isArray(d) && setMovies(d)).catch(() => {});
    if (!theatres.length) fetch('/api/cineplex/theatres').then((r) => r.json()).then((d) => Array.isArray(d) && setTheatres(d)).catch(() => {});
  };
  const openNew = () => { setEditing(null); setWizard(true); ensureCatalog(); };
  const openEdit = (w: Watcher) => { setEditing(w); setWizard(true); ensureCatalog(); };

  const unlock = () => { const k = prompt('Enter edit key'); if (k) { localStorage.setItem('sw_key', k); setKey(k); toast('Unlocked', 'ok'); } };
  const lock = () => { localStorage.removeItem('sw_key'); setKey(''); toast('Locked', 'info'); };

  const patch = async (id: string, body: object, ok: string) => {
    const r = await fetch(`/api/watchers/${id}`, { method: 'PATCH', headers: { 'content-type': 'application/json', 'x-edit-key': key }, body: JSON.stringify(body) });
    if (r.ok) { toast(ok, 'ok'); load(key); } else toast('Action failed', 'err');
  };
  const del = async (id: string) => {
    if (!confirm('Delete this watcher?')) return;
    const r = await fetch(`/api/watchers/${id}`, { method: 'DELETE', headers: { 'x-edit-key': key } });
    if (r.ok) { toast('Deleted', 'ok'); load(key); } else toast('Delete failed', 'err');
  };
  const checkNow = async (id: string) => {
    toast('Checking now…', 'info');
    const r = await fetch(`/api/watchers/${id}/poll`, { method: 'POST', headers: { 'x-edit-key': key } });
    const d = await r.json().catch(() => ({}));
    if (r.ok) { toast(`Checked — ${d.note || 'done'}`, 'ok'); load(key); } else toast(d.error || 'Check failed', 'err');
  };
  const testAlert = async () => {
    toast('Sending test alert…', 'info');
    const r = await fetch('/api/test-alert', { headers: { 'x-edit-key': key } });
    const d = await r.json().catch(() => ({}));
    if (r.ok) toast(`Test sent — email:${d.email ? '✓' : '✗'} telegram:${d.telegram ? '✓' : '✗'}`, d.email || d.telegram ? 'ok' : 'err');
    else toast('Test failed', 'err');
  };

  return (
    <div className="wrap">
      <div className="topbar">
        <div className="brand">
          <div className="logo">🎟️</div>
          <div><h1>SeatWatcher</h1><p>Cineplex seat alerts — email &amp; Telegram</p></div>
        </div>
        <div className="topbar-actions">
          {unlocked && <button className="btn ghost sm" onClick={testAlert} title="Send a sample alert">✉️ Test</button>}
          {unlocked && <button className="btn ghost sm" onClick={lock} title="Lock">🔒</button>}
          {unlocked
            ? <button className="btn primary" onClick={openNew}>+ New watcher</button>
            : <button className="btn" onClick={unlock}>🔓 Unlock</button>}
        </div>
      </div>

      {health && !health.ok && (
        <div className="banner bad">⚠️ <div><b>System check:</b> {health.problems.join(' · ')}</div></div>
      )}

      {loading ? <div className="grid">{[0, 1].map((i) => <div key={i} className="card skeleton-card" />)}</div>
        : watchers.length === 0
          ? <div className="empty">
              <div className="big">🍿</div>
              <p>No watchers yet.</p>
              <p style={{ marginTop: 8 }}>{unlocked ? 'Create one to start watching seats.' : 'Unlock with your edit key to create a watcher.'}</p>
            </div>
          : <div className="grid">
              {watchers.map((w) => <WatcherCard key={w.id} w={w} unlocked={unlocked} editKey={key} onEdit={openEdit} onPatch={patch} onDelete={del} onCheck={checkNow} />)}
            </div>}

      {wizard && (
        <Wizard movies={movies} theatres={theatres} editKey={key} editing={editing}
          onClose={() => setWizard(false)} onSaved={() => { setWizard(false); load(key); }} />
      )}
    </div>
  );
}

interface TrackedRow { showtime_id: number; starts_at: string; format: string; last_signature: string; seats_remaining: number | null; buy_url?: string }
interface Meta { lastCheckedAt: string | null; nextPollAt: string | null; pollIntervalSec: number; status: string }
interface Preview { map: SeatMap; match?: { matchedSeats: string[] } }

function WatcherCard({ w, unlocked, editKey, onEdit, onPatch, onDelete, onCheck }: {
  w: Watcher; unlocked: boolean; editKey: string; onEdit: (w: Watcher) => void;
  onPatch: (id: string, b: object, ok: string) => void; onDelete: (id: string) => void; onCheck: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<{ tracked: TrackedRow[]; preview: Preview | null; meta: Meta } | null>(null);
  const [busy, setBusy] = useState(false);
  const r = w.rules;
  const rows = (r.rowLetters || []).join(', ') || 'any';
  const matches = status?.tracked.filter((t) => t.last_signature).length ?? null;

  const expand = async () => {
    const next = !open; setOpen(next);
    if (next) { setBusy(true); const d = await fetch(`/api/watchers/${w.id}/status?live=1`, { headers: { 'x-edit-key': editKey } }).then((x) => x.json()).catch(() => null); setStatus(d); setBusy(false); }
  };

  return (
    <div className={`card ${w.poster_url ? 'with-poster' : ''}`}>
      {w.poster_url && <img className="poster" src={w.poster_url} alt="" />}
      <div style={{ minWidth: 0 }}>
        <div className="card-head">
          <div style={{ minWidth: 0 }}>
            <div className="card-title">{w.movie_title}</div>
            <div className="card-sub">{w.theatre_names?.join(' · ') || `${w.theatre_ids.length} theatre(s)`}</div>
          </div>
          <StatusPill s={w.status} />
        </div>
        <div className="meta">
          <span>📅 <b>{dateLabel(w)}</b></span>
          {(w.earliest_hour != null || w.latest_hour != null) && <span>🕐 <b>{timeLabel(w)}</b></span>}
          {w.format_filter && <span>🎬 <b>{w.format_filter}</b></span>}
          <span>🔁 <b>{Math.round(w.poll_interval_sec / 60) || 1}m</b></span>
          {w.notify_on_reopen && <span>🔄 <b>reopen</b></span>}
          <span>{w.channels?.email ? '✉️' : ''}{w.channels?.telegram ? ' 💬' : ''}</span>
        </div>
        <div className="rulechips">
          <span className="chip">rows <span className="mono">{rows}</span></span>
          <span className="chip">seats <span className="mono">{r.seatMin}–{r.seatMax}</span></span>
          <span className="chip"><span className="mono">≥{r.minContiguous}</span> together</span>
          {r.excludeSideSeats > 0 && <span className="chip">skip <span className="mono">{r.excludeSideSeats}</span> sides</span>}
        </div>

        <div className="card-actions">
          <button className="btn sm" onClick={expand}>{open ? 'Hide' : 'Details'}{matches != null && matches > 0 ? ` · ${matches}✓` : ''}</button>
          {unlocked && <button className="btn sm" onClick={() => onCheck(w.id)}>⟳ Check now</button>}
          {unlocked && <button className="btn sm" onClick={() => onEdit(w)}>✎ Edit</button>}
          {unlocked && (w.status === 'paused'
            ? <button className="btn sm" onClick={() => onPatch(w.id, { status: 'active' }, 'Resumed')}>▶ Resume</button>
            : <button className="btn sm" onClick={() => onPatch(w.id, { status: 'paused' }, 'Paused')}>⏸ Pause</button>)}
          {unlocked && <button className="btn sm danger" onClick={() => onDelete(w.id)}>Delete</button>}
        </div>

        {open && (
          <div className="detail">
            {busy && <span className="spin" />}
            {status?.meta && !busy && (
              <div className="freshness">
                {status.meta.lastCheckedAt ? `Last checked ${rel(status.meta.lastCheckedAt)} ago` : 'Not checked yet'}
                {status.meta.nextPollAt && status.meta.status === 'active' ? ` · next ${relFuture(status.meta.nextPollAt)}` : ''}
              </div>
            )}
            {status && status.tracked.length === 0 && !busy && <p className="note">No upcoming showtimes tracked yet — will populate on the next check.</p>}
            {status?.tracked.slice(0, 14).map((t) => (
              <div className="st-row" key={t.showtime_id}>
                <span className="st-when">{fmt(t.starts_at)}{t.format ? ` · ${t.format}` : ''}</span>
                <span style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                  {t.last_signature ? <span className="st-seats">✓ {sig(t.last_signature)}</span> : <span className="st-remain">{t.seats_remaining ?? 0} left</span>}
                  {t.buy_url && <a className="st-buy" href={t.buy_url} target="_blank" rel="noreferrer">Open ↗</a>}
                </span>
              </div>
            ))}
            {status?.preview && <SeatMapView map={status.preview.map} matched={status.preview.match?.matchedSeats || []} />}
          </div>
        )}
      </div>
    </div>
  );
}

function SeatMapView({ map, matched }: { map: SeatMap; matched: string[] }) {
  const mset = new Set(matched);
  return (
    <div>
      <div className="seatmap">
        <div className="screen">SCREEN</div>
        {map.map((row) => (
          <div className="smrow" key={row.row}>
            <span className="lbl">{row.row}</span>
            {row.seats.map((s) => {
              const cls = mset.has(s.row + s.num) ? 'mt' : s.status === 'Available' ? 'av' : '';
              return <span key={s.id} className={`seat ${cls}`} title={`${s.row}${s.num} — ${s.status}`} />;
            })}
          </div>
        ))}
      </div>
      <div className="legend">
        <span><i style={{ background: '#2f6f56' }} />available</span>
        <span><i style={{ background: '#34d399' }} />matches your rule</span>
        <span><i style={{ background: '#2b3040' }} />taken</span>
      </div>
    </div>
  );
}

// ---- label helpers ----
function dateLabel(w: Watcher): string {
  if (w.target_dates?.length) return w.target_dates.length === 1 ? fmtD(w.target_dates[0]) : `${w.target_dates.length} days`;
  if (w.date_range_start) return `${fmtD(w.date_range_start)} → ${fmtD(w.date_range_end!)}`;
  if (w.target_date) return fmtD(w.target_date);
  const wd = w.weekdays?.length ? ' · ' + w.weekdays.map((n) => ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'][n]).join('/') : '';
  return 'any day' + wd;
}
function timeLabel(w: Watcher): string {
  const h = (x: number) => `${((x + 11) % 12) + 1}${x < 12 ? 'am' : 'pm'}`;
  if (w.earliest_hour != null && w.latest_hour != null) return `${h(w.earliest_hour)}–${h(w.latest_hour)}`;
  if (w.earliest_hour != null) return `from ${h(w.earliest_hour)}`;
  return `by ${h(w.latest_hour!)}`;
}
const fmtD = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-CA', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const fmt = (iso: string) => { const d = new Date(iso); return isNaN(d.getTime()) ? iso : new Intl.DateTimeFormat('en-CA', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/Toronto' }).format(d); };
function rel(iso: string): string { const s = (Date.now() - new Date(iso).getTime()) / 1000; if (s < 90) return `${Math.round(s)}s`; if (s < 5400) return `${Math.round(s / 60)}m`; return `${Math.round(s / 3600)}h`; }
function relFuture(iso: string): string { const s = (new Date(iso).getTime() - Date.now()) / 1000; if (s <= 5) return 'now'; if (s < 90) return `in ${Math.round(s)}s`; if (s < 5400) return `in ${Math.round(s / 60)}m`; return `in ${Math.round(s / 3600)}h`; }
function sig(s: string): string {
  const byRow: Record<string, number[]> = {};
  for (const x of s.split(',')) { const m = x.match(/^([A-Za-z]+)(\d+)$/); if (m) (byRow[m[1]] ||= []).push(+m[2]); }
  return Object.entries(byRow).map(([r, n]) => { n.sort((a, b) => a - b); return `${r}${n[0]}${n.length > 1 ? '–' + r + n[n.length - 1] : ''}`; }).join(', ');
}
