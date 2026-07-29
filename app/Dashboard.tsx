'use client';
import { useCallback, useEffect, useState } from 'react';
import type { Movie, SeatMap, Theatre, Watcher } from '@/lib/types';
import Wizard from './Wizard';
import { toast } from './Toast';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

function StatusPill({ s }: { s: string }) {
  const map: Record<string, [string, string]> = {
    active: ['active', 'Watching'], waiting_schedule: ['waiting', 'Waiting for schedule'],
    paused: ['paused', 'Paused'], done: ['done', 'Done'],
  };
  const [cls, label] = map[s] || ['paused', s];
  return <span className={`pill ${cls}`}><span className="dot" />{label}</span>;
}

export default function Dashboard() {
  const [key, setKey] = useState('');
  const [watchers, setWatchers] = useState<Watcher[]>([]);
  const [movies, setMovies] = useState<Movie[]>([]);
  const [theatres, setTheatres] = useState<Theatre[]>([]);
  const [wizard, setWizard] = useState(false);
  const [loading, setLoading] = useState(true);
  const [health, setHealth] = useState<{ ok: boolean; problems: string[] } | null>(null);

  useEffect(() => { setKey(localStorage.getItem('sw_key') || ''); }, []);
  const unlocked = !!key;

  const load = useCallback(async () => {
    const r = await fetch('/api/watchers').then((x) => x.json()).catch(() => []);
    setWatchers(Array.isArray(r) ? r : []);
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    fetch('/api/health').then((r) => r.json()).then(setHealth).catch(() => {});
  }, []);

  const openWizard = async () => {
    setWizard(true);
    if (!movies.length) fetch('/api/cineplex/movies').then((r) => r.json()).then((d) => Array.isArray(d) && setMovies(d)).catch(() => {});
    if (!theatres.length) fetch('/api/cineplex/theatres').then((r) => r.json()).then((d) => Array.isArray(d) && setTheatres(d)).catch(() => {});
  };

  const unlock = () => {
    const k = prompt('Enter edit key');
    if (k) { localStorage.setItem('sw_key', k); setKey(k); toast('Unlocked', 'ok'); }
  };

  const patch = async (id: string, body: object, ok: string) => {
    const r = await fetch(`/api/watchers/${id}`, { method: 'PATCH', headers: { 'content-type': 'application/json', 'x-edit-key': key }, body: JSON.stringify(body) });
    if (r.ok) { toast(ok, 'ok'); load(); } else toast('Action failed', 'err');
  };
  const del = async (id: string) => {
    if (!confirm('Delete this watcher?')) return;
    const r = await fetch(`/api/watchers/${id}`, { method: 'DELETE', headers: { 'x-edit-key': key } });
    if (r.ok) { toast('Deleted', 'ok'); load(); } else toast('Delete failed', 'err');
  };
  const checkNow = async (id: string) => {
    toast('Checking now…', 'info');
    const r = await fetch(`/api/watchers/${id}/poll`, { method: 'POST', headers: { 'x-edit-key': key } });
    const d = await r.json().catch(() => ({}));
    if (r.ok) { toast(`Checked — ${d.note || 'done'}`, 'ok'); load(); } else toast(d.error || 'Check failed', 'err');
  };

  return (
    <div className="wrap">
      <div className="topbar">
        <div className="brand">
          <div className="logo">🎟️</div>
          <div><h1>SeatWatcher</h1><p>Cineplex seat alerts — email &amp; Telegram</p></div>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          {unlocked
            ? <button className="btn primary" onClick={openWizard}>+ New watcher</button>
            : <button className="btn" onClick={unlock}>🔓 Unlock</button>}
        </div>
      </div>

      {health && !health.ok && (
        <div className="banner bad">
          ⚠️ <div><b>System check:</b> {health.problems.join(' · ')}</div>
        </div>
      )}

      {loading ? <div className="empty"><span className="spin" /></div>
        : watchers.length === 0
          ? <div className="empty">
              <div className="big">🍿</div>
              <p>No watchers yet.</p>
              <p style={{ marginTop: 8 }}>{unlocked ? 'Create one to start watching seats.' : 'Unlock with your edit key to create a watcher.'}</p>
            </div>
          : <div className="grid">
              {watchers.map((w) => <WatcherCard key={w.id} w={w} unlocked={unlocked} onPatch={patch} onDelete={del} onCheck={checkNow} />)}
            </div>}

      {wizard && (
        <Wizard movies={movies} theatres={theatres} editKey={key}
          onClose={() => setWizard(false)}
          onSaved={() => { setWizard(false); toast('Watcher created', 'ok'); load(); }} />
      )}
    </div>
  );
}

function WatcherCard({ w, unlocked, onPatch, onDelete, onCheck }: {
  w: Watcher; unlocked: boolean;
  onPatch: (id: string, b: object, ok: string) => void; onDelete: (id: string) => void; onCheck: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<{ tracked: TrackedRow[]; preview: Preview | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const r = w.rules;
  const dateLabel = w.target_date ? w.target_date
    : w.date_range_start ? `${w.date_range_start} → ${w.date_range_end}` : 'any bookable day';
  const rows = (r.rowLetters || []).join(', ') || 'any';

  const expand = async () => {
    const next = !open; setOpen(next);
    if (next && !status) {
      setBusy(true);
      const d = await fetch(`/api/watchers/${w.id}/status?live=1`).then((x) => x.json()).catch(() => null);
      setStatus(d); setBusy(false);
    }
  };

  return (
    <div className={`card ${w.poster_url ? 'with-poster' : ''}`}>
      {w.poster_url && <img className="poster" src={w.poster_url} alt="" />}
      <div>
        <div className="card-head">
          <div>
            <div className="card-title">{w.movie_title}</div>
            <div className="card-sub">{w.theatre_names?.join(' · ') || `${w.theatre_ids.length} theatre(s)`}</div>
          </div>
          <StatusPill s={w.status} />
        </div>
        <div className="meta">
          <span>📅 <b>{dateLabel}</b></span>
          {w.format_filter && <span>🎬 <b>{w.format_filter}</b></span>}
          <span>🔁 every <b>{Math.round(w.poll_interval_sec / 60) || 1}m</b></span>
          <span>{w.channels?.email ? '✉️' : ''}{w.channels?.telegram ? ' 💬' : ''}</span>
        </div>
        <div className="rulechips">
          <span className="chip">rows <span className="mono">{rows}</span></span>
          <span className="chip">seats <span className="mono">{r.seatMin}–{r.seatMax}</span></span>
          <span className="chip"><span className="mono">≥{r.minContiguous}</span> together</span>
          {r.excludeSideSeats > 0 && <span className="chip">skip <span className="mono">{r.excludeSideSeats}</span> sides</span>}
        </div>

        <div style={{ display: 'flex', gap: 8, marginTop: 16, flexWrap: 'wrap' }}>
          <button className="btn sm" onClick={expand}>{open ? 'Hide' : 'Details'}</button>
          {unlocked && <button className="btn sm" onClick={() => onCheck(w.id)}>⟳ Check now</button>}
          {unlocked && (w.status === 'paused'
            ? <button className="btn sm" onClick={() => onPatch(w.id, { status: 'active' }, 'Resumed')}>▶ Resume</button>
            : <button className="btn sm" onClick={() => onPatch(w.id, { status: 'paused' }, 'Paused')}>⏸ Pause</button>)}
          {unlocked && <button className="btn sm danger" onClick={() => onDelete(w.id)}>Delete</button>}
        </div>

        {open && (
          <div className="detail">
            {busy && <span className="spin" />}
            {status && status.tracked.length === 0 && !busy && <p className="note">No upcoming showtimes tracked yet — will populate on the next check.</p>}
            {status && status.tracked.length > 0 && (
              <>
                {status.tracked.slice(0, 12).map((t) => (
                  <div className="st-row" key={t.showtime_id}>
                    <span className="st-when">{fmt(t.starts_at)} {t.format ? `· ${t.format}` : ''}</span>
                    {t.last_signature
                      ? <span className="st-seats">✓ {sig(t.last_signature)}</span>
                      : <span className="st-remain">{t.seats_remaining ?? 0} seats left</span>}
                  </div>
                ))}
              </>
            )}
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

interface TrackedRow { showtime_id: number; starts_at: string; format: string; last_signature: string; seats_remaining: number | null }
interface Preview { map: SeatMap; match?: { matchedSeats: string[] } }

function fmt(iso: string): string {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? iso : new Intl.DateTimeFormat('en-CA', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/Toronto' }).format(d);
}
function sig(s: string): string {
  const seats = s.split(',');
  const byRow: Record<string, number[]> = {};
  for (const x of seats) { const m = x.match(/^([A-Za-z]+)(\d+)$/); if (m) (byRow[m[1]] ||= []).push(+m[2]); }
  return Object.entries(byRow).map(([r, n]) => { n.sort((a, b) => a - b); return `${r}${n[0]}${n.length > 1 ? '–' + r + n[n.length - 1] : ''}`; }).join(', ');
}

export { LETTERS };
