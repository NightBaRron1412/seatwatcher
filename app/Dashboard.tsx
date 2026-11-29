'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { MatchTier, Movie, SeatMap, Theatre, Watcher } from '@/lib/types';
import { describeWatch, summarize } from '@/lib/describe';
import Wizard from './Wizard';
import Icon, { Logo } from './Icon';
import SeatGrid from './SeatGrid';
import { SettingsSheet } from './Modals';
import { toast } from './Toast';
import { ago, api, fmtShow, fmtTime, until } from './ui';

export interface HealthView {
  ok: boolean; database?: boolean; monitoring: 'ok' | 'stale' | 'never'; lastPollAgoSec: number | null; activeWatchers: number;
  cineplexReachable: boolean; notifyFailures: number; recentErrors: number; problems: string[];
}
interface Match {
  watcherId: string; showtimeId: number; theatreId: number; startsAt: string; format: string; seats: string[]; pick: string[];
  tier: MatchTier; seatsRemaining: number | null; buyUrl: string; checkedAt: string; notifiedAt: string | null;
}
const TIER_TEXT: Record<MatchTier, string> = { ideal: 'Ideal seats', great: 'Great seats', acceptable: 'Fits your rules' };
const TIER_RANK: Record<MatchTier, number> = { ideal: 0, great: 1, acceptable: 2 };
const fmtTags = (f: string) => f.split(',').map((x) => x.trim()).filter((x) => x && x !== 'D-BOX').join(' · ') || 'Regular';

export default function Dashboard() {
  const [key, setKey] = useState<string | null>(null); // null = still checking the stored key
  const [watchers, setWatchers] = useState<Watcher[] | null>(null);
  const [matches, setMatches] = useState<Match[]>([]);
  const [health, setHealth] = useState<HealthView | null>(null);
  const [movies, setMovies] = useState<Movie[]>([]);
  const [theatres, setTheatres] = useState<Theatre[]>([]);
  const [editor, setEditor] = useState<{ editing?: Watcher; template?: Watcher } | null>(null);
  const [settings, setSettings] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const stored = localStorage.getItem('sw_key') || '';
    if (!stored) { setKey(''); return; }
    fetch('/api/auth', { headers: { 'x-edit-key': stored } })
      .then((r) => { if (r.ok) setKey(stored); else { localStorage.removeItem('sw_key'); setKey(''); } })
      .catch(() => setKey(stored)); // offline: keep the key, requests will surface errors
  }, []);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 4);
    window.addEventListener('scroll', on, { passive: true }); return () => window.removeEventListener('scroll', on);
  }, []);

  const load = useCallback(async () => {
    if (!key) return;
    try {
      const [w, m] = await Promise.all([api<Watcher[]>(key, '/api/watchers'), api<Match[]>(key, '/api/matches')]);
      setWatchers(w); setMatches(m);
    } catch (e) {
      if ((e as { status?: number }).status === 401) { localStorage.removeItem('sw_key'); setKey(''); toast('Your access key changed. Unlock again', 'err'); }
      else { setWatchers((x) => x ?? []); toast((e as Error).message, 'err'); }
    }
    fetch('/api/health').then((r) => r.json()).then(setHealth).catch(() => {});
  }, [key]);
  useEffect(() => { load(); }, [load]);
  // keep the home screen current while it's visible; seat availability changes by the minute
  useEffect(() => {
    if (!key) return;
    const id = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 60_000);
    const vis = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', vis);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', vis); };
  }, [key, load]);

  const ensureCatalog = () => {
    if (!key) return;
    if (!movies.length) api<Movie[]>(key, '/api/cineplex/movies').then(setMovies).catch(() => toast('Couldn’t load movies from Cineplex', 'err'));
    if (!theatres.length) api<Theatre[]>(key, '/api/cineplex/theatres').then(setTheatres).catch(() => toast('Couldn’t load theatres from Cineplex', 'err'));
  };
  const openEditor = (o: { editing?: Watcher; template?: Watcher } = {}) => { setEditor(o); ensureCatalog(); };

  if (key === null) return <div className="shell"><div className="skeleton" style={{ height: 64, marginTop: 16 }} /></div>;
  if (!key) return <Landing onUnlock={(k) => { localStorage.setItem('sw_key', k); setKey(k); }} />;

  const monitoringOk = !health || (health.database !== false && health.monitoring === 'ok' && health.cineplexReachable);
  const active = (watchers || []).filter((w) => w.status !== 'done');
  const ended = (watchers || []).filter((w) => w.status === 'done');

  return (
    <div className="shell">
      <header className={`topbar ${scrolled ? 'scrolled' : ''}`}>
        <a className="wordmark" href="/"><Logo />SeatWatcher</a>
        <span className="spacer" />
        <button className="pulse" onClick={() => setSettings(true)} aria-label="Monitoring status and settings">
          <span className={`dot ${!health ? 'idle' : monitoringOk ? 'ok' : 'warn'}`} aria-hidden />
          <span className="lbl">{!health ? 'Checking status…' : monitoringOk
            ? `Monitoring · last check ${health.lastPollAgoSec == null ? '—' : ago(new Date(Date.now() - health.lastPollAgoSec * 1000).toISOString())}`
            : 'Needs attention'}</span>
        </button>
        <button className="btn quiet icon" onClick={() => setSettings(true)} aria-label="Settings"><Icon name="settings" /></button>
        <button className="btn primary new-top" onClick={() => openEditor()}><Icon name="plus" />New watch</button>
      </header>

      <main>
        {health && !monitoringOk && active.some((w) => w.status !== 'paused') && <MonitoringNotice h={health} />}
        {health && health.notifyFailures > 0 && (
          <div className="notice" role="status"><Icon name="alert" /><div><b>{health.notifyFailures} alert{health.notifyFailures === 1 ? '' : 's'} couldn’t be delivered today.</b> SeatWatcher keeps retrying. Check your email and Telegram setup in <button className="link" style={{ background: 'none', border: 0, cursor: 'pointer' }} onClick={() => setSettings(true)}>Settings</button>.</div></div>
        )}

        {watchers === null ? <div className="section"><div className="skeleton" style={{ height: 180 }} /><div className="skeleton" style={{ height: 88, marginTop: 16 }} /></div>
          : watchers.length === 0 ? <FirstRun onCreate={() => openEditor()} />
            : <>
                <MatchesSection matches={matches} watchers={watchers} />
                <section className="section" aria-labelledby="watching-h">
                  <div className="section-head"><h2 id="watching-h">Watching</h2><span className="faint">{active.length} watch{active.length === 1 ? '' : 'es'}</span></div>
                  {active.length === 0 ? <p className="muted">Nothing active. <button className="link" style={{ background: 'none', border: 0, cursor: 'pointer' }} onClick={() => openEditor()}>Start a new watch</button></p>
                    : <div className="watches">{active.map((w) => (
                        <WatchRow key={w.id} w={w} editKey={key} matches={matches.filter((m) => m.watcherId === w.id)} monitoringOk={monitoringOk}
                          onChanged={load} onEdit={() => openEditor({ editing: w })} onDuplicate={() => openEditor({ template: w })} />
                      ))}</div>}
                </section>
                {ended.length > 0 && (
                  <details className="section">
                    <summary className="section-head" style={{ cursor: 'pointer', listStyle: 'none' }}><h2 style={{ fontSize: 20 }}>Finished</h2><span className="faint">{ended.length}</span></summary>
                    <div className="watches">{ended.map((w) => (
                      <WatchRow key={w.id} w={w} editKey={key} matches={[]} monitoringOk onChanged={load}
                        onEdit={() => openEditor({ editing: w })} onDuplicate={() => openEditor({ template: w })} />
                    ))}</div>
                  </details>
                )}
              </>}
      </main>

      <div className="fab"><button className="btn primary lg" onClick={() => openEditor()}><Icon name="plus" />New watch</button></div>

      {editor && (
        <Wizard movies={movies} theatres={theatres} editKey={key} editing={editor.editing} template={editor.template}
          onClose={() => setEditor(null)} onSaved={() => { setEditor(null); load(); }} />
      )}
      {settings && <SettingsSheet editKey={key} health={health} names={Object.fromEntries((watchers || []).map((w) => [w.id, w.movie_title]))}
        onClose={() => setSettings(false)} onLock={() => { localStorage.removeItem('sw_key'); setKey(''); setSettings(false); }} />}
    </div>
  );
}

function MonitoringNotice({ h }: { h: HealthView }) {
  const msg = h.database === false
    ? 'SeatWatcher can’t reach its database, so nothing is being checked and saved watches can’t load. The server credentials need updating.'
    : !h.cineplexReachable
    ? 'Cineplex isn’t responding, so seat checks are paused. They resume on their own when it’s back.'
    : h.monitoring === 'never'
      ? 'Your watches haven’t been checked yet: the scheduled checker has never run. Matches can’t be found until it does.'
      : `Your watches aren’t being checked: the scheduled checker last ran ${Math.round((h.lastPollAgoSec || 0) / 60)} minutes ago. Matches shown below may be out of date.`;
  return <div className="notice" role="alert"><Icon name="alert" /><div><b>Monitoring is down.</b> {msg}</div></div>;
}

// ---------------- matches ----------------
function MatchesSection({ matches, watchers }: { matches: Match[]; watchers: Watcher[] }) {
  const byId = useMemo(() => new Map(watchers.map((w) => [w.id, w])), [watchers]);
  const live = matches.filter((m) => byId.get(m.watcherId)?.status !== 'done');
  const sorted = live.slice().sort((a, b) => TIER_RANK[a.tier] - TIER_RANK[b.tier] || a.startsAt.localeCompare(b.startsAt));
  if (!sorted.length) return null;
  const [top, ...rest] = sorted;
  const w = byId.get(top.watcherId);
  const tName = (m: Match) => { const ww = byId.get(m.watcherId); return ww?.theatre_names[ww.theatre_ids.indexOf(m.theatreId)] || 'Cineplex'; };
  const stale = (m: Match) => Date.now() - new Date(m.checkedAt).getTime() > 20 * 60e3;

  return (
    <section className="section" aria-labelledby="found-h">
      <div className="section-head"><h2 id="found-h">Seats found</h2><span className="faint">{sorted.length} showing{sorted.length === 1 ? '' : 's'} · best first</span></div>
      <article className="feature">
        {w?.poster_url && <div className="feature-bg" style={{ backgroundImage: `url(${w.poster_url})` }} aria-hidden />}
        <div className="feature-in">
          {w?.poster_url ? <img src={w.poster_url} alt="" /> : <div className="thumb-ph" style={{ width: 120 }} />}
          <div style={{ minWidth: 0 }}>
            <span className={`tier ${top.tier}`}><Icon name="check" />{TIER_TEXT[top.tier]}</span>
            <h3>{w?.movie_title}</h3>
            <div className="seatline">{summarize(top.pick.length ? top.pick : top.seats)}</div>
            {top.seats.length > top.pick.length && <div className="faint" style={{ fontSize: 13 }}>+{top.seats.length - top.pick.length} more matching seats in this showing</div>}
            <div className="facts">
              <span><b>{fmtShow(top.startsAt)}</b> · <b>{fmtTime(top.startsAt)}</b></span>
              <span>{tName(top)}</span>
              <span>{fmtTags(top.format)}</span>
            </div>
            <div className="stamp">{stale(top) ? 'Last seen available' : 'Available when checked'} {ago(top.checkedAt)}. Seats aren’t held — they can sell before you check out.</div>
          </div>
          <div className="feature-cta">
            <a className="btn match lg" href={top.buyUrl} target="_blank" rel="noreferrer">Choose seats on Cineplex <Icon name="external" /></a>
            <span className="faint" style={{ fontSize: 13, textAlign: 'center' }}>Price shown at checkout</span>
          </div>
        </div>
      </article>
      {rest.length > 0 && (
        <div className="matches">
          {rest.map((m) => {
            const ww = byId.get(m.watcherId);
            return (
              <div className="mrow" key={`${m.watcherId}-${m.showtimeId}`}>
                {ww?.poster_url ? <img src={ww.poster_url} alt="" loading="lazy" /> : <div className="thumb-ph" />}
                <div style={{ minWidth: 0 }}>
                  <div className="t">{fmtShow(m.startsAt)} · {fmtTime(m.startsAt)} <span className="faint" style={{ fontWeight: 400 }}>· {ww?.movie_title}</span></div>
                  <div className="sub"><span className={`tier ${m.tier}`} style={{ fontSize: 12 }}>{TIER_TEXT[m.tier]}</span> · <span className="seats">{summarize(m.pick.length ? m.pick : m.seats)}</span> · {tName(m)} · {fmtTags(m.format)} · <span className="faint">checked {ago(m.checkedAt)}</span></div>
                </div>
                <div><a className="btn sm" href={m.buyUrl} target="_blank" rel="noreferrer">Choose seats <Icon name="external" /></a></div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

// ---------------- watch row ----------------
interface Tracked { showtime_id: number; theatre_id: number; starts_at: string; format: string; last_signature: string; seats_remaining: number | null; buy_url?: string }
interface Status { tracked: Tracked[]; meta: { lastCheckedAt: string | null; nextPollAt: string | null; status: string } }

function stateOf(w: Watcher, nMatches: number, monitoringOk: boolean): { text: string; cls: string } {
  const snoozed = w.snooze_until && new Date(w.snooze_until).getTime() > Date.now();
  const lastCheck = new Date(new Date(w.next_poll_at).getTime() - w.poll_interval_sec * 1000);
  const checked = lastCheck.getTime() > Date.now() ? 'first check in progress' : `checked ${ago(lastCheck.toISOString())}`;
  if (w.status === 'done') return { text: 'Finished: its dates have passed', cls: '' };
  if (w.status === 'paused') return { text: 'Paused', cls: '' };
  if (!monitoringOk) return { text: 'Not being checked right now: monitoring is down', cls: 'warn' };
  if (snoozed) return { text: `Alerts muted until ${fmtShow(w.snooze_until!)} ${fmtTime(w.snooze_until!)}`, cls: '' };
  if (nMatches) return { text: `Seats found in ${nMatches} showing${nMatches === 1 ? '' : 's'}`, cls: 'found' };
  if (w.status === 'waiting_schedule') return { text: `Waiting for showtimes to go on sale · ${checked}`, cls: '' };
  return { text: `Watching for your seats · ${checked}`, cls: '' };
}

function WatchRow({ w, editKey, matches, monitoringOk, onChanged, onEdit, onDuplicate }: {
  w: Watcher; editKey: string; matches: Match[]; monitoringOk: boolean; onChanged: () => void; onEdit: () => void; onDuplicate: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [muteMenu, setMuteMenu] = useState(false);
  const [sel, setSel] = useState<Tracked | null>(null);
  const [seatmap, setSeatmap] = useState<{ map: SeatMap; matched: string[]; pick: string[] } | 'loading' | 'error' | null>(null);
  const st = stateOf(w, matches.length, monitoringOk);
  const tName = (id: number) => w.theatre_names[w.theatre_ids.indexOf(id)] || `Theatre ${id}`;
  const snoozed = !!w.snooze_until && new Date(w.snooze_until).getTime() > Date.now();

  const loadStatus = useCallback(async () => {
    try { setStatus(await api<Status>(editKey, `/api/watchers/${w.id}/status`)); } catch { /* keep last */ }
  }, [editKey, w.id]);
  useEffect(() => { if (open) loadStatus(); }, [open, loadStatus, w.next_poll_at]);

  const act = async (label: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(label);
    try { await fn(); toast(ok, 'ok'); onChanged(); if (open) loadStatus(); }
    catch (e) { toast((e as Error).message, 'err'); }
    setBusy(null);
  };
  const patch = (body: object) => api(editKey, `/api/watchers/${w.id}`, { method: 'PATCH', body: JSON.stringify(body) });
  const showMap = async (t: Tracked) => {
    setSel(t); setSeatmap('loading');
    try {
      const d = await api<{ map: SeatMap; match?: { matchedSeats: string[]; pick: { seats: string[] } | null } }>(editKey, '/api/cineplex/seatmap',
        { method: 'POST', body: JSON.stringify({ theatreId: t.theatre_id, showtimeId: t.showtime_id, watcherId: w.id }) });
      setSeatmap({ map: d.map, matched: d.match?.matchedSeats || [], pick: d.match?.pick?.seats || [] });
    } catch { setSeatmap('error'); }
  };

  return (
    <div className={`watch ${w.status === 'done' ? 'ended' : ''}`} data-open={open}>
      <button className="watch-row" aria-expanded={open} onClick={() => setOpen(!open)}>
        {w.poster_url ? <img src={w.poster_url} alt="" loading="lazy" /> : <div className="thumb-ph" />}
        <div style={{ minWidth: 0 }}>
          <div className="w-title">{w.movie_title}</div>
          <div className="w-sum">{describeWatch(w).replace(` for ${w.movie_title}`, '')}</div>
          <div className={`w-state ${st.cls}`}><span className={`dot ${st.cls === 'found' ? 'ok' : st.cls === 'warn' ? 'warn' : 'idle'}`} aria-hidden />{st.text}</div>
        </div>
        <Icon name="chevron" className="icon chev" />
      </button>

      {open && (
        <div className="detail">
          <div className="actions">
            {w.status !== 'done' && w.status !== 'paused' && (
              <button className="btn sm" disabled={!!busy} onClick={() => act('check', () => api(editKey, `/api/watchers/${w.id}/poll`, { method: 'POST' }), 'Checked just now')}>
                {busy === 'check' ? <span className="spin" /> : <Icon name="refresh" />}Check now
              </button>
            )}
            <button className="btn sm" onClick={onEdit}>Edit</button>
            <button className="btn sm" onClick={onDuplicate}>Duplicate</button>
            {w.status === 'paused'
              ? <button className="btn sm" disabled={!!busy} onClick={() => act('resume', () => patch({ status: 'active' }), 'Resumed, checking now')}>Resume</button>
              : w.status !== 'done' && <button className="btn sm" disabled={!!busy} onClick={() => act('pause', () => patch({ status: 'paused' }), 'Paused')}>Pause</button>}
            {w.status !== 'done' && (snoozed
              ? <button className="btn sm" onClick={() => act('unmute', () => patch({ snooze_until: null }), 'Alerts back on')}>Unmute</button>
              : <span className="menu-wrap">
                  <button className="btn sm" aria-haspopup="menu" aria-expanded={muteMenu} onClick={() => setMuteMenu(!muteMenu)}>Mute alerts</button>
                  {muteMenu && (
                    <span className="menu" role="menu" onKeyDown={(e) => e.key === 'Escape' && setMuteMenu(false)}>
                      {([['For 2 hours', 2], ['Until tomorrow', 12], ['For 3 days', 72]] as const).map(([l, h]) => (
                        <button key={l} role="menuitem" onClick={() => { setMuteMenu(false); act('mute', () => patch({ snooze_until: new Date(Date.now() + h * 3600e3).toISOString() }), `Muted ${l.toLowerCase()}`); }}>{l}</button>
                      ))}
                    </span>
                  )}
                </span>)}
            <button className="btn sm quiet danger" onClick={() => { if (confirm(`Delete the watch for ${w.movie_title}? This can’t be undone.`)) act('del', () => api(editKey, `/api/watchers/${w.id}`, { method: 'DELETE' }), 'Watch deleted'); }}>Delete</button>
          </div>

          <div className="fresh">
            <span>Last checked {ago(status?.meta.lastCheckedAt)}</span>
            {w.status === 'active' && status?.meta.nextPollAt && monitoringOk && <span>Next check {until(status.meta.nextPollAt)}</span>}
            {w.status === 'active' && <span>Checks get faster near showtime and when seats are scarce</span>}
          </div>

          {!status ? <div className="skeleton" style={{ height: 120 }} />
            : status.tracked.length === 0 ? (
              <p className="muted" style={{ fontSize: 14 }}>
                {w.status === 'waiting_schedule' ? 'No showtimes are on sale for your dates yet. You’ll get an alert the moment they are.'
                  : w.status === 'paused' ? 'Paused. Resume to start checking again.'
                    : 'No showings currently match your format, dates and times. SeatWatcher keeps checking for new ones.'}
              </p>
            ) : (
              <div className="shows" role="list" aria-label="Showings being watched">
                {status.tracked.map((t) => {
                  const found = !!t.last_signature;
                  return (
                    <button key={t.showtime_id} className="show" role="listitem" aria-pressed={sel?.showtime_id === t.showtime_id} onClick={() => showMap(t)}>
                      <span><span className="when">{fmtShow(t.starts_at)} · {fmtTime(t.starts_at)}</span><br /><span className="where">{tName(t.theatre_id)} · {fmtTags(t.format)}</span></span>
                      <span className="r">
                        {found ? <span className="tag-found">Seats found</span>
                          : t.seats_remaining === 0 ? <span className="tag-sold">Sold out</span>
                            : t.seats_remaining == null ? <span className="faint">Checking…</span>
                              : <span className="faint">{t.seats_remaining} left, none fit</span>}
                        {t.buy_url && <a className="link" href={t.buy_url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>Open</a>}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

          {seatmap && (
            <div style={{ marginTop: 16 }}>
              {sel && <div className="faint" style={{ fontSize: 13 }}>Live seat map · {fmtShow(sel.starts_at)} {fmtTime(sel.starts_at)} · {tName(sel.theatre_id)}</div>}
              {seatmap === 'loading' ? <div className="skeleton" style={{ height: 200, marginTop: 8 }} />
                : seatmap === 'error' ? <div className="smap-note">Couldn’t load this seat map from Cineplex. Try again in a moment.</div>
                  : <SeatGrid map={seatmap.map} matched={seatmap.matched} pick={seatmap.pick} />}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------- first run ----------------
function FirstRun({ onCreate }: { onCreate: () => void }) {
  return (
    <section className="empty">
      <div>
        <h2 className="serif">Start with a movie you don’t want to miss.</h2>
        <p>Pick the film, your theatres and what makes a seat worth having. SeatWatcher checks Cineplex around the clock and alerts you the moment seats like that open.</p>
        <button className="btn primary lg" onClick={onCreate}><Icon name="plus" />Create your first watch</button>
      </div>
      <DemoMap />
    </section>
  );
}

// ---------------- landing (locked) ----------------
function Landing({ onUnlock }: { onUnlock: (k: string) => void }) {
  const [k, setK] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try {
      const r = await fetch('/api/auth', { headers: { 'x-edit-key': k } });
      if (r.ok) onUnlock(k); else setErr('That access key isn’t right.');
    } catch { setErr('Couldn’t reach SeatWatcher. Check your connection.'); }
    setBusy(false);
  };
  return (
    <div className="shell">
      <header className="topbar"><span className="wordmark"><Logo />SeatWatcher</span></header>
      <main className="land">
        <section className="land-hero">
          <div>
            <h1>The seats you want, the moment they open</h1>
            <p className="lede">Good seats for big releases go in minutes, and come back one at a time when people cancel. SeatWatcher watches Cineplex for you and alerts you when seats that meet your rules are free, with a link straight into Cineplex checkout for that showing.</p>
            <form className="unlock" onSubmit={submit}>
              <label className="sr" htmlFor="key">Access key</label>
              <input id="key" className="input" type="password" autoComplete="current-password" placeholder="Access key" value={k} onChange={(e) => setK(e.target.value)} />
              <button className="btn primary" disabled={!k || busy}>{busy ? <span className="spin" /> : 'Unlock'}</button>
            </form>
            {err ? <p className="err" role="alert" style={{ marginTop: 8 }}>{err}</p> : <p className="hint">This is a private SeatWatcher. Enter your access key to continue.</p>}
          </div>
          <DemoMap />
        </section>
        <section className="land-steps" aria-label="How it works">
          <div><span className="n">01</span><h3>Pick the film</h3><p>On sale now or not yet announced: SeatWatcher waits for showtimes and tells you when they drop.</p></div>
          <div><span className="n">02</span><h3>Describe a good seat</h3><p>How many together, how central, how far back, which formats and nights. Exact formats only: IMAX never stands in for IMAX 70mm.</p></div>
          <div><span className="n">03</span><h3>Book in one tap</h3><p>The alert names the showing, the exact seats and why they fit, and opens Cineplex checkout for that showing. Nothing is bought for you.</p></div>
        </section>
        <footer className="land-foot"><span>Not affiliated with Cineplex. Seats aren’t held or guaranteed.</span><span>Alerts by email and Telegram</span></footer>
      </main>
    </div>
  );
}

// Illustration of the core moment: a sold-out centre opens up and an alert fires. Clearly labelled, no fake data claims.
function DemoMap() {
  const [phase, setPhase] = useState(0);
  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) { setPhase(1); return; }
    const id = setInterval(() => setPhase((p) => (p + 1) % 2), 3200);
    return () => clearInterval(id);
  }, []);
  const map: SeatMap = useMemo(() => 'ABCDEFGHIJ'.split('').map((row, ri) => ({
    row, seats: Array.from({ length: 16 }, (_, i) => {
      const x = i + (i >= 8 ? 2 : 0);
      const open = ri === 6 && (i === 7 || i === 8);
      const taken = ri >= 3 && ri <= 8 && i >= 3 && i <= 12 ? true : (i * 7 + ri * 3) % 5 === 0;
      return { row, num: 16 - i, col: x, x, y: ri, id: row + i, type: 'Standard', status: open && phase === 1 ? 'Available' : taken || open ? 'Occupied' : 'Available' };
    }),
  })), [phase]);
  const pick = phase === 1 ? ['G9', 'G8'] : [];
  return (
    <figure className="demo" aria-label="Illustration: two centre seats in row G open up and SeatWatcher sends an alert">
      <div className="eyebrow">Illustration</div>
      <SeatGrid map={map} pick={pick} matched={pick} />
      <div className={`demo-alert ${phase === 1 ? 'on' : ''}`} aria-hidden={phase !== 1}>
        <Icon name="bell" />
        <div style={{ fontSize: 14 }}><b>Ideal seats · G8–G9</b><div className="faint" style={{ fontSize: 13 }}>2 seats together, centred, about two-thirds back · Fri 7:10 PM</div></div>
      </div>
    </figure>
  );
}
