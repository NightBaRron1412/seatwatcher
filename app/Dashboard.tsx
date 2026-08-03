'use client';
import { useCallback, useEffect, useState } from 'react';
import type { SeatMap, Movie, Theatre, Watcher } from '@/lib/types';
import Wizard from './Wizard';
import Icon, { Logo } from './Icon';
import SeatGrid from './SeatGrid';
import { SettingsModal, HistoryModal } from './Modals';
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
  const [settings, setSettings] = useState(false);
  const [history, setHistory] = useState(false);

  // validate a stored key on load; clear it if the server rejects it
  useEffect(() => {
    const stored = localStorage.getItem('sw_key') || '';
    if (!stored) { setLoading(false); return; }
    fetch('/api/auth', { headers: { 'x-edit-key': stored } })
      .then((r) => { if (r.ok) setKey(stored); else { localStorage.removeItem('sw_key'); setLoading(false); } })
      .catch(() => setLoading(false));
  }, []);
  const unlocked = !!key; // key is only ever set after server validation

  const verifyKey = async (k: string) => {
    try { return (await fetch('/api/auth', { headers: { 'x-edit-key': k } })).ok; } catch { return false; }
  };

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
    const h = { headers: { 'x-edit-key': key } };
    if (!movies.length) fetch('/api/cineplex/movies', h).then((r) => r.json()).then((d) => Array.isArray(d) && setMovies(d)).catch(() => {});
    if (!theatres.length) fetch('/api/cineplex/theatres', h).then((r) => r.json()).then((d) => Array.isArray(d) && setTheatres(d)).catch(() => {});
  };
  const openNew = () => { setEditing(null); setWizard(true); ensureCatalog(); };
  const openEdit = (w: Watcher) => { setEditing(w); setWizard(true); ensureCatalog(); };

  const unlock = async () => {
    const k = prompt('Enter edit key');
    if (!k) return;
    if (await verifyKey(k)) { localStorage.setItem('sw_key', k); setKey(k); toast('Unlocked', 'ok'); }
    else toast('Wrong edit key', 'err');
  };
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
  const snooze = (id: string, hours: number) => patch(id, { snooze_until: new Date(Date.now() + hours * 3600e3).toISOString() }, `Snoozed ${hours >= 24 ? Math.round(hours / 24) + 'd' : hours + 'h'}`);
  const unsnooze = (id: string) => patch(id, { snooze_until: null }, 'Un-snoozed');

  const testAlert = async () => {
    toast('Sending test alert…', 'info');
    let r: Response;
    try { r = await fetch('/api/test-alert', { headers: { 'x-edit-key': key } }); }
    catch { return toast('Test failed — network error', 'err'); }
    if (r.status === 401) {
      toast('Wrong edit key — re-unlock and try again', 'err');
      localStorage.removeItem('sw_key'); setKey('');
      return;
    }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return toast(`Test failed (${r.status})`, 'err');
    if (d.email || d.telegram) toast(`Test sent — email ${d.email ? '✓' : '✗'} · telegram ${d.telegram ? '✓' : '✗'}`, 'ok');
    else toast(`Nothing sent — check ALERT_EMAIL_TO / TELEGRAM_CHAT_ID`, 'err');
  };

  return (
    <div className="wrap">
      <header className="topbar">
        <div className="brand">
          <span className="logo"><Logo /></span>
          <div><h1>SeatWatcher</h1><p>Cineplex seat alerts — email &amp; Telegram</p></div>
        </div>
        <div className="topbar-actions">
          {unlocked && <button className="btn ghost sm" onClick={() => setHistory(true)} title="Alert history"><Icon name="clock" /></button>}
          {unlocked && <button className="btn ghost sm" onClick={() => setSettings(true)} title="Settings (quiet hours)">⚙</button>}
          {unlocked && <button className="btn ghost sm" onClick={testAlert} title="Send a sample alert"><Icon name="bell" />Test</button>}
          {unlocked && <button className="btn ghost sm" onClick={lock} title="Lock"><Icon name="lock" /></button>}
          {unlocked
            ? <button className="btn primary" onClick={openNew}><Icon name="plus" />New watcher</button>
            : <button className="btn" onClick={unlock}><Icon name="lock" />Unlock</button>}
        </div>
      </header>

      <main>
      {health && !health.ok && (
        <div className="banner bad"><Icon name="bell" /> <div><b>System check:</b> {health.problems.join(' · ')}</div></div>
      )}

      {loading ? <div className="grid">{[0, 1].map((i) => <div key={i} className="card skeleton-card" />)}</div>
        : watchers.length === 0
          ? <Hero unlocked={unlocked} onPrimary={unlocked ? openNew : unlock} />
          : <div className="grid">
              {watchers.map((w) => <WatcherCard key={w.id} w={w} unlocked={unlocked} editKey={key} onEdit={openEdit} onPatch={patch} onDelete={del} onCheck={checkNow} onSnooze={snooze} onUnsnooze={unsnooze} />)}
            </div>}

      </main>

      {wizard && (
        <Wizard movies={movies} theatres={theatres} editKey={key} editing={editing}
          onClose={() => setWizard(false)} onSaved={() => { setWizard(false); load(key); }} />
      )}
      {settings && <SettingsModal editKey={key} onClose={() => setSettings(false)} />}
      {history && <HistoryModal editKey={key} names={Object.fromEntries(watchers.map((w) => [w.id, w.movie_title]))} onClose={() => setHistory(false)} />}
    </div>
  );
}

function Hero({ unlocked, onPrimary }: { unlocked: boolean; onPrimary: () => void }) {
  const feats = [
    ['seat', 'Seat-precise', 'Pick exact rows and seat numbers — get pinged only when a seat you’d actually sit in opens.'],
    ['calendar', 'Schedule-aware', 'Watching a week that isn’t posted yet? It waits and alerts you the moment it drops.'],
    ['bolt', 'Instant alerts', 'Email + Telegram within a minute, with a one-tap link straight to Cineplex checkout.'],
  ] as const;
  return (
    <section className="hero">
      <div className="hero-mark"><Logo size={76} /></div>
      <h2>Never miss the <span className="hl">seats you actually want</span>.</h2>
      <p>SeatWatcher watches Cineplex showtimes across your theatres and pings you the instant a matching seat opens — so you stop refreshing the seat map.</p>
      <div className="cta">
        <button className="btn primary" onClick={onPrimary}>
          <Icon name={unlocked ? 'plus' : 'lock'} />{unlocked ? 'Create your first watcher' : 'Unlock to start'}
        </button>
      </div>
      <div className="hero-strip">
        {Array.from({ length: 34 }, (_, i) => <span key={i} className={`seat ${[4, 5, 12, 13, 14, 25].includes(i) ? 'mt' : 'av'}`} />)}
      </div>
      <div className="feats">
        {feats.map(([ic, t, d]) => (
          <div className="feat" key={t}><Icon name={ic} /><h3>{t}</h3><p>{d}</p></div>
        ))}
      </div>
    </section>
  );
}

interface TrackedRow { showtime_id: number; theatre_id: number; starts_at: string; format: string; last_signature: string; seats_remaining: number | null; buy_url?: string }
interface Meta { lastCheckedAt: string | null; nextPollAt: string | null; pollIntervalSec: number; status: string }
interface Preview { map: SeatMap; match?: { matchedSeats: string[] } }

function WatcherCard({ w, unlocked, editKey, onEdit, onPatch, onDelete, onCheck, onSnooze, onUnsnooze }: {
  w: Watcher; unlocked: boolean; editKey: string; onEdit: (w: Watcher) => void;
  onPatch: (id: string, b: object, ok: string) => void; onDelete: (id: string) => void; onCheck: (id: string) => void;
  onSnooze: (id: string, hours: number) => void; onUnsnooze: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [snoozeMenu, setSnoozeMenu] = useState(false);
  const snoozed = !!w.snooze_until && new Date(w.snooze_until).getTime() > Date.now();
  const [status, setStatus] = useState<{ tracked: TrackedRow[]; preview: Preview | null; meta: Meta } | null>(null);
  const [busy, setBusy] = useState(false);
  const [sel, setSel] = useState<TrackedRow | null>(null);
  const [smap, setSmap] = useState<{ map: SeatMap; matched: string[] } | null>(null);
  const [smBusy, setSmBusy] = useState(false);
  const r = w.rules;
  const rows = (r.rowLetters || []).join(', ') || 'any';
  const matches = status?.tracked.filter((t) => t.last_signature).length ?? null;
  const tName = (id: number) => w.theatre_names[w.theatre_ids.indexOf(id)] || `Theatre ${id}`;

  const loadStatus = async () => {
    setBusy(true);
    const d = await fetch(`/api/watchers/${w.id}/status?live=1&t=${Date.now()}`, { headers: { 'x-edit-key': editKey } }).then((x) => x.json()).catch(() => null);
    setStatus(d); setBusy(false);
    if (d?.preview) {
      const row = (d.tracked || []).find((t: TrackedRow) => t.showtime_id === d.preview.showtimeId) || null;
      setSel(row); setSmap({ map: d.preview.map, matched: d.preview.match?.matchedSeats || [] });
    } else { setSel(null); setSmap(null); }
  };

  const expand = async () => {
    const next = !open; setOpen(next);
    if (next && !status) { await loadStatus(); return; }
  };

  // keep an open Details panel fresh
  useEffect(() => {
    if (!open) return;
    const id = setInterval(() => loadStatus(), 60000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const loadMap = async (t: TrackedRow) => {
    setSel(t); setSmBusy(true); setSmap(null);
    const d = await fetch('/api/cineplex/seatmap', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-edit-key': editKey },
      body: JSON.stringify({ theatreId: (t as { theatre_id: number }).theatre_id, showtimeId: t.showtime_id, rule: r }),
    }).then((x) => x.json()).catch(() => null);
    if (d?.map) setSmap({ map: d.map, matched: d.match?.matchedSeats || [] });
    setSmBusy(false);
  };

  return (
    <article className={`card ${w.poster_url ? 'with-poster' : ''}`}>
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
          <span><Icon name="calendar" /><b>{dateLabel(w)}</b></span>
          {(w.earliest_hour != null || w.latest_hour != null) && <span><Icon name="clock" /><b>{timeLabel(w)}</b></span>}
          {(w.formats_all?.length || w.format_filter) && <span><Icon name="film" /><b>{w.formats_all?.length ? w.formats_all.join(' + ') : w.format_filter}</b></span>}
          {w.formats_none?.length ? <span style={{ color: '#e4485c' }}>⊘ {w.formats_none.join(', ')}</span> : null}
          <span><Icon name="refresh" /><b>{Math.round(w.poll_interval_sec / 60) || 1}m</b></span>
          {w.notify_on_reopen && <span><Icon name="reopen" />reopen</span>}
          <span style={{ gap: 8 }}>{w.channels?.email && <Icon name="mail" />}{w.channels?.telegram && <Icon name="chat" />}</span>
        </div>
        <div className="rulechips">
          <span className="chip">rows <span className="mono">{rows}</span></span>
          <span className="chip">seats <span className="mono">{r.seatMin}–{r.seatMax}</span></span>
          <span className="chip"><span className="mono">≥{r.minContiguous}</span> together</span>
          {r.excludeSideSeats > 0 && <span className="chip">skip <span className="mono">{r.excludeSideSeats}</span> sides</span>}
          {r.seatType === 'dbox' && <span className="chip">🛋 D-BOX</span>}
          {r.centered && <span className="chip">🎯 centered</span>}
        </div>

        <div className="card-actions">
          <button className="btn sm" onClick={expand}><Icon name="eye" />{open ? 'Hide' : 'Details'}{matches ? ` · ${matches}` : ''}</button>
          {unlocked && <button className="btn sm" onClick={() => onCheck(w.id)}><Icon name="refresh" />Check now</button>}
          {unlocked && <button className="btn sm" onClick={() => onEdit(w)}>Edit</button>}
          {unlocked && (w.status === 'paused'
            ? <button className="btn sm" onClick={() => onPatch(w.id, { status: 'active' }, 'Resumed')}>Resume</button>
            : <button className="btn sm" onClick={() => onPatch(w.id, { status: 'paused' }, 'Paused')}>Pause</button>)}
          {unlocked && (snoozed
            ? <button className="btn sm" onClick={() => onUnsnooze(w.id)}>😴 Un-snooze</button>
            : <span style={{ position: 'relative', display: 'inline-flex' }}>
                <button className="btn sm" onClick={() => setSnoozeMenu((v) => !v)}>😴 Snooze</button>
                {snoozeMenu && (
                  <span className="snooze-menu" onMouseLeave={() => setSnoozeMenu(false)}>
                    {[['2h', 2], ['8h', 8], ['1 day', 24], ['3 days', 72]].map(([lbl, h]) => (
                      <button key={lbl} className="btn sm ghost" onClick={() => { onSnooze(w.id, h as number); setSnoozeMenu(false); }}>{lbl}</button>
                    ))}
                  </span>
                )}
              </span>)}
          {unlocked && <button className="btn sm danger" onClick={() => onDelete(w.id)}>Delete</button>}
        </div>
        {snoozed && <div className="freshness" style={{ marginTop: 10 }}>😴 Snoozed until {fmt(w.snooze_until!)}</div>}

        {open && (
          <div className="detail">
            <div className="detail-head">
              <div className="freshness">
                <Icon name="clock" className="" size={13} />
                {busy ? 'Refreshing…'
                  : status?.meta?.lastCheckedAt ? `Checked ${rel(status.meta.lastCheckedAt)} ago` : 'Not checked yet'}
                {!busy && status?.meta?.nextPollAt && status.meta.status === 'active' ? ` · next ${relFuture(status.meta.nextPollAt)}` : ''}
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button className="btn sm ghost" onClick={loadStatus} disabled={busy}>{busy ? <span className="spin" /> : '↻ Refresh'}</button>
                {unlocked && <button className="btn sm ghost" onClick={async () => { await onCheck(w.id); loadStatus(); }} title="Poll Cineplex now, then refresh">⟳ Check now</button>}
              </div>
            </div>
            {status && status.tracked.length === 0 && !busy && <p className="note">No upcoming showtimes tracked yet — populates on the next check.</p>}
            {status && status.tracked.length > 0 && (
              <>
                <div className="st-hint">Tap a showtime to see its seat map</div>
                <div className="st-list">
                  {status.tracked.map((t) => (
                    <button className={`st-row ${sel?.showtime_id === t.showtime_id ? 'sel' : ''}`} key={t.showtime_id} onClick={() => loadMap(t)}>
                      <span className="st-when">{fmt(t.starts_at)} <small>· {tName(t.theatre_id)}{t.format ? ` · ${t.format}` : ''}</small></span>
                      <span className="st-right">
                        {t.last_signature
                          ? <span className="badge-match"><Icon name="check" className="" size={12} />{sig(t.last_signature)}</span>
                          : (t.seats_remaining === 0 ? <span className="st-soldout">sold out</span> : <span className="st-remain">{t.seats_remaining ?? 0} left</span>)}
                        {t.buy_url && <a className="st-buy" href={t.buy_url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>Open ↗</a>}
                      </span>
                    </button>
                  ))}
                </div>
              </>
            )}
            {(smBusy || smap) && (
              <div className="map-block">
                {sel && <div className="map-caption"><Icon name="seat" className="" size={14} /> {fmt(sel.starts_at)} · {tName(sel.theatre_id)}{sel.format ? ` · ${sel.format}` : ''}</div>}
                {smBusy ? <div style={{ padding: 20 }}><span className="spin" /></div>
                  : smap && <SeatGrid map={smap.map} matched={smap.matched} />}
              </div>
            )}
          </div>
        )}
      </div>
    </article>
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
