'use client';
import { useEffect, useMemo, useState } from 'react';
import type { MatchTier, Movie, SeatMap, SeatRule, Theatre, Watcher } from '@/lib/types';
import { describeWatch, depthLabel, dayLabel, hourLabel } from '@/lib/describe';
import { toast } from './Toast';
import SeatGrid, { zoneRows } from './SeatGrid';
import Icon from './Icon';
import { Seg, Sheet, Switch, api } from './ui';

const WD: [number, string][] = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']];
const HOURS = Array.from({ length: 24 }, (_, h) => h);
// Labels exactly as Cineplex sends them (verified Nov 2026). Shown only until real formats for the movie load.
const KNOWN_FORMATS = ['UltraAVX', 'Dolby Atmos', 'Laser Projection', '3D', 'D-BOX', 'VIP 19+'];
type DateMode = 'any' | 'from' | 'range' | 'days';
type FmtState = 'any' | 'need' | 'never';

interface Prefs { theatreIds: number[]; theatreNames: string[]; group: number; depth: number | null; centered: boolean }
const loadPrefs = (): Partial<Prefs> => { try { return JSON.parse(localStorage.getItem('sw_prefs') || '{}'); } catch { return {}; } };
const loadFavs = (): number[] => { try { return JSON.parse(localStorage.getItem('sw_fav_theatres') || '[]'); } catch { return []; } };

const availLabel = (m: Movie) => {
  const d = m.releaseDate ? dayLabel(m.releaseDate) : '';
  if (m.availability === 'announced') return d ? `Opens ${d} · not on sale yet` : 'Not on sale yet';
  if (m.availability === 'presale') return d ? `On sale · opens ${d}` : 'On sale';
  return 'In theatres';
};

export default function Wizard({ movies, theatres, editKey, editing, template, onClose, onSaved }: {
  movies: Movie[]; theatres: Theatre[]; editKey: string; editing?: Watcher | null; template?: Watcher | null;
  onClose: () => void; onSaved: () => void;
}) {
  const src = editing || template || null;
  const prefs = useMemo(() => (src ? {} : loadPrefs()), [src]);
  const r0: Partial<SeatRule> = src?.rules || {};

  const [filmId, setFilmId] = useState<number | null>(src?.film_id ?? null);
  const [movieQ, setMovieQ] = useState('');
  const [tab, setTab] = useState<'sale' | 'soon'>('sale');
  const [theatreIds, setTheatreIds] = useState<number[]>(src?.theatre_ids ?? prefs.theatreIds ?? []);
  const [tQ, setTQ] = useState('');
  const [favs, setFavs] = useState<number[]>([]);
  useEffect(() => setFavs(loadFavs()), []);

  const [fmt, setFmt] = useState<Record<string, FmtState>>(() => {
    const o: Record<string, FmtState> = {};
    for (const f of src?.formats_all ?? (src?.format_filter ? [src.format_filter] : [])) o[f] = 'need';
    for (const f of src?.formats_none ?? []) o[f] = 'never';
    return o;
  });

  const [dateMode, setDateMode] = useState<DateMode>(
    src?.target_dates?.length ? 'days' : src?.date_range_start && src?.date_range_end ? 'range' : src?.date_range_start ? 'from' : 'any');
  const [from, setFrom] = useState(src?.date_range_start ?? '');
  const [to, setTo] = useState(src?.date_range_end ?? '');
  const [days, setDays] = useState<string[]>(src?.target_dates ?? (src?.target_date ? [src.target_date] : []));
  const [weekdays, setWeekdays] = useState<number[]>(src?.weekdays ?? []);
  const [earliest, setEarliest] = useState<number | null>(src?.earliest_hour ?? null);
  const [latest, setLatest] = useState<number | null>(src?.latest_hour ?? null);
  const [preferFrom, setPreferFrom] = useState<number | null>(r0.preferFromHour ?? null);
  const [offPeak, setOffPeak] = useState<MatchTier>(r0.offPeakMinTier ?? 'acceptable');

  const [group, setGroup] = useState(r0.minContiguous ?? prefs.group ?? 2);
  const [centered, setCentered] = useState(r0.centered ?? prefs.centered ?? false);
  const [depth, setDepth] = useState<number | null>(src ? (r0.depth ?? null) : (prefs.depth === undefined ? 0.6 : prefs.depth));
  const [rows, setRows] = useState<string[]>(r0.rowLetters ?? []);
  const [seatMin, setSeatMin] = useState(r0.seatMin ?? 1);
  const [seatMax, setSeatMax] = useState(r0.seatMax ?? 999);
  const [side, setSide] = useState(r0.excludeSideSeats ?? 0);
  const [seatType, setSeatType] = useState<'any' | 'standard' | 'dbox'>(r0.seatType ?? 'any');

  const [emailOn, setEmailOn] = useState(src?.channels?.email ?? true);
  const [tgOn, setTgOn] = useState(src?.channels?.telegram ?? true);
  const [newShows, setNewShows] = useState(r0.notifyNewShowtimes ?? true);
  const [reopen, setReopen] = useState(src?.notify_on_reopen ?? false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  const movie = movies.find((m) => m.id === filmId) || null;
  const need = Object.entries(fmt).filter(([, v]) => v === 'need').map(([k]) => k);
  const never = Object.entries(fmt).filter(([, v]) => v === 'never').map(([k]) => k);

  // published dates (for "specific days") + a real auditorium for this movie/theatre/format
  const [pubDates, setPubDates] = useState<string[] | null>(null);
  const [layout, setLayout] = useState<{ map: SeatMap | null; formats: string[]; when?: string } | null>(null);
  const [layoutState, setLayoutState] = useState<'idle' | 'loading' | 'error'>('idle');
  useEffect(() => {
    if (!filmId) { setPubDates(null); return; }
    api<string[]>(editKey, `/api/cineplex/dates?filmId=${filmId}`).then(setPubDates).catch(() => setPubDates(null));
  }, [filmId, editKey]);
  const needKey = need.join(','), neverKey = never.join(',');
  useEffect(() => {
    if (!filmId || !theatreIds.length) { setLayout(null); return; }
    setLayoutState('loading');
    const q = new URLSearchParams({ theatreId: String(theatreIds[0]), filmId: String(filmId) });
    if (needKey) q.set('formats', needKey);
    if (neverKey) q.set('exclude', neverKey);
    let live = true;
    api<{ map: SeatMap | null; formats: string[]; when?: string }>(editKey, `/api/cineplex/sample-layout?${q}`)
      .then((d) => { if (live) { setLayout(d); setLayoutState('idle'); } })
      .catch(() => { if (live) { setLayout(null); setLayoutState('error'); } });
    return () => { live = false; };
  }, [filmId, theatreIds, needKey, neverKey, editKey]);

  const formatChoices = useMemo(() => {
    const base = layout?.formats?.length ? layout.formats : KNOWN_FORMATS;
    return [...new Set([...base, ...Object.keys(fmt)])];
  }, [layout, fmt]);
  const map = layout?.map || null;
  const hasDbox = !!map?.some((r) => r.seats.some((s) => s.type === 'D-BOX'));
  const zone = useMemo(() => (map ? zoneRows(map, depth ?? undefined) : new Set<string>()), [map, depth]);

  // ---- movie list ----
  const shownMovies = useMemo(() => {
    const q = movieQ.trim().toLowerCase();
    const list = movies.filter((m) => (q ? m.name.toLowerCase().includes(q) : tab === 'sale' ? m.availability !== 'announced' : m.availability === 'announced'));
    return list.slice(0, 120);
  }, [movies, movieQ, tab]);

  // ---- theatres ----
  const tName = (id: number) => theatres.find((t) => t.theatreId === id)?.shortTheatreName
    || src?.theatre_names?.[src.theatre_ids.indexOf(id)] || prefs.theatreNames?.[prefs.theatreIds?.indexOf(id) ?? -1] || `Theatre ${id}`;
  const shownTheatres = useMemo(() => {
    const q = tQ.trim().toLowerCase();
    const list = q ? theatres.filter((t) => `${t.theatreName} ${t.city || ''}`.toLowerCase().includes(q)) : theatres;
    const fav = new Set(favs);
    return [...list.filter((t) => fav.has(t.theatreId)), ...list.filter((t) => !fav.has(t.theatreId))].slice(0, 60);
  }, [theatres, tQ, favs]);
  const toggleFav = (id: number) => {
    const next = favs.includes(id) ? favs.filter((x) => x !== id) : [...favs, id];
    setFavs(next); localStorage.setItem('sw_fav_theatres', JSON.stringify(next));
  };
  const toggle = <T,>(arr: T[], v: T, set: (x: T[]) => void) => set(arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);

  // ---- assemble ----
  const rules: SeatRule = {
    rowLetters: rows, seatMin, seatMax, minContiguous: group, excludeSideSeats: side, seatType, centered,
    ...(depth != null ? { depth } : {}),
    ...(preferFrom != null ? { preferFromHour: preferFrom, offPeakMinTier: offPeak } : {}),
    ...(newShows ? { notifyNewShowtimes: true } : {}),
  };
  const body = {
    film_id: filmId, movie_title: movie?.name || src?.movie_title || '', label: movie?.name || src?.movie_title || '',
    poster_url: movie?.mediumPosterImageUrl || src?.poster_url || null,
    theatre_ids: theatreIds, theatre_names: theatreIds.map(tName),
    target_date: null,
    target_dates: dateMode === 'days' ? days.slice().sort() : null,
    date_range_start: dateMode === 'from' || dateMode === 'range' ? from || null : null,
    date_range_end: dateMode === 'range' ? to || null : null,
    weekdays, earliest_hour: earliest, latest_hour: latest, format_filter: null,
    formats_all: need, formats_none: never, notify_on_reopen: reopen, rules,
    channels: { email: emailOn, telegram: tgOn },
  };
  const ready = !!filmId && theatreIds.length > 0;
  const summary = ready
    ? describeWatch({ ...body, movie_title: body.movie_title, theatre_ids: theatreIds, rules } as never)
    : !filmId ? 'Choose a movie to start.' : 'Choose at least one theatre.';

  const save = async () => {
    setErr('');
    if (!filmId) return setErr('Choose a movie.');
    if (!theatreIds.length) return setErr('Choose at least one theatre.');
    if ((dateMode === 'from' || dateMode === 'range') && !from) return setErr('Choose a start date.');
    if (dateMode === 'range' && !to) return setErr('Choose an end date.');
    if (dateMode === 'days' && !days.length) return setErr('Choose at least one day.');
    if (!emailOn && !tgOn) return setErr('Turn on at least one alert channel.');
    setSaving(true);
    try {
      await api(editKey, editing ? `/api/watchers/${editing.id}` : '/api/watchers', {
        method: editing ? 'PATCH' : 'POST', body: JSON.stringify(editing ? { ...body, status: 'active' } : body),
      });
      localStorage.setItem('sw_prefs', JSON.stringify({ theatreIds, theatreNames: theatreIds.map(tName), group, depth, centered }));
      toast(editing ? 'Watch updated, checking now' : 'Watching. First check runs within a minute', 'ok');
      onSaved();
    } catch (e) { setErr((e as Error).message); }
    setSaving(false);
  };

  const footer = (
    <>
      <p className="summary" aria-live="polite">{summary}</p>
      {err && <span className="err" role="alert">{err}</span>}
      <button className="btn quiet" onClick={onClose}>Cancel</button>
      <button className="btn primary lg" onClick={save} disabled={saving || !ready}>
        {saving ? <span className="spin" /> : editing ? 'Save changes' : 'Start watching'}
      </button>
    </>
  );

  return (
    <Sheet title={editing ? 'Edit watch' : template ? 'Duplicate watch' : 'New watch'} onClose={onClose} footer={footer}>
      {/* 1 — movie */}
      <section className="step" aria-labelledby="s1">
        <div className="step-h"><span className="n">01</span><h3 id="s1">Movie</h3></div>
        {movie || (filmId && src) ? (
          <div className="picked">
            {(movie?.mediumPosterImageUrl || src?.poster_url) && <img src={movie?.mediumPosterImageUrl || src!.poster_url!} alt="" />}
            <div style={{ flex: 1 }}>
              <div className="serif">{movie?.name || src?.movie_title}</div>
              {movie && <div className="faint" style={{ fontSize: 13 }}>{availLabel(movie)}{movie.runtimeInMinutes ? ` · ${Math.floor(movie.runtimeInMinutes / 60)}h ${movie.runtimeInMinutes % 60}m` : ''}</div>}
              {movie?.availability === 'announced' && <div className="hint">SeatWatcher waits for showtimes, tells you when they’re out, then watches your seats</div>}
            </div>
            {!editing && <button className="btn sm" onClick={() => setFilmId(null)}>Change</button>}
          </div>
        ) : (
          <>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
              <div style={{ position: 'relative', flex: '1 1 220px' }}>
                <input className="input" data-autofocus placeholder="Search movies" value={movieQ} onChange={(e) => setMovieQ(e.target.value)} aria-label="Search movies" />
              </div>
              {!movieQ && <Seg label="Movie list" value={tab} onChange={setTab} options={[['sale', 'On sale'], ['soon', 'Coming soon']]} />}
            </div>
            {!movies.length ? <div className="posters">{Array.from({ length: 10 }, (_, i) => <div key={i} className="skeleton" style={{ aspectRatio: '2/3' }} />)}</div>
              : shownMovies.length === 0 ? <p className="hint">No movies match “{movieQ}”.</p>
                : <div className="posters">
                    {shownMovies.map((m) => (
                      <button key={m.id} type="button" className="poster" aria-pressed={filmId === m.id} onClick={() => setFilmId(m.id)}>
                        <div className="img">{m.mediumPosterImageUrl ? <img src={m.mediumPosterImageUrl} alt="" loading="lazy" /> : null}</div>
                        <div className="name">{m.name}</div>
                        <div className="when">{availLabel(m)}</div>
                      </button>
                    ))}
                  </div>}
          </>
        )}
      </section>

      {/* 2 — where */}
      <section className="step" aria-labelledby="s2">
        <div className="step-h"><span className="n">02</span><h3 id="s2">Theatres</h3><span className="faint">Any of these is fine</span></div>
        {theatreIds.length > 0 && (
          <div className="chips" style={{ marginBottom: 8 }}>
            {theatreIds.map((id) => (
              <button key={id} type="button" className="chip" aria-pressed="true" onClick={() => toggle(theatreIds, id, setTheatreIds)} aria-label={`Remove ${tName(id)}`}>
                {tName(id)} <Icon name="x" />
              </button>
            ))}
          </div>
        )}
        <input className="input" placeholder="Search theatres or cities" value={tQ} onChange={(e) => setTQ(e.target.value)} aria-label="Search theatres" />
        <div className="tlist">
          {!theatres.length && <div className="topt faint">Loading theatres…</div>}
          {shownTheatres.map((t) => (
            <div key={t.theatreId} style={{ display: 'flex', alignItems: 'center' }}>
              <button type="button" role="checkbox" aria-checked={theatreIds.includes(t.theatreId)} className="topt" onClick={() => toggle(theatreIds, t.theatreId, setTheatreIds)}>
                <span className="box">{theatreIds.includes(t.theatreId) && <Icon name="check" size={12} />}</span>
                <span>{t.shortTheatreName || t.theatreName}</span>
                {t.city && <span className="city">{t.city}</span>}
              </button>
              <button type="button" className="star" aria-pressed={favs.includes(t.theatreId)} aria-label={`${favs.includes(t.theatreId) ? 'Unfavourite' : 'Favourite'} ${t.shortTheatreName}`} onClick={() => toggleFav(t.theatreId)}>
                <Icon name="star" size={16} />
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* 3 — format */}
      <section className="step" aria-labelledby="s3">
        <div className="step-h"><span className="n">03</span><h3 id="s3">Format</h3><span className="faint">Matched exactly, never loosely</span></div>
        <div className="fmt-table">
          {formatChoices.map((f) => (
            <div className="fmt-row" key={f}>
              <span>{f}{f === 'D-BOX' && <span className="faint" style={{ fontSize: 13 }}> · motion seats</span>}</span>
              <Seg small label={f} value={fmt[f] || 'any'} onChange={(v) => setFmt({ ...fmt, [f]: v })}
                options={[['any', 'Either'], ['need', 'Required'], ['never', 'Never']]} />
            </div>
          ))}
        </div>
        <p className="hint">
          {layout?.formats?.length ? 'Formats this movie actually plays in at your first theatre. ' : 'This movie’s formats appear once its showtimes load; these are Cineplex’s exact labels. '}
          “IMAX” and “IMAX 70mm” are different formats and never stand in for each other.
        </p>
      </section>

      {/* 4 — when */}
      <section className="step" aria-labelledby="s4">
        <div className="step-h"><span className="n">04</span><h3 id="s4">When</h3><span className="faint">Theatre local time</span></div>
        <Seg label="Dates" value={dateMode} onChange={setDateMode} options={[['any', 'Any day'], ['from', 'From a date'], ['range', 'Between dates'], ['days', 'Specific days']]} />
        {(dateMode === 'from' || dateMode === 'range') && (
          <div className="pair field">
            <label><span className="label">From</span><input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
            {dateMode === 'range' && <label><span className="label">Until</span><input className="input" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></label>}
          </div>
        )}
        {dateMode === 'days' && (
          <div className="field">
            {pubDates === null ? <p className="hint">Choose a movie to see bookable days</p>
              : pubDates.length === 0 ? <p className="hint">No days are on sale yet. Use “From a date” to wait for them.</p>
                : <div className="chips">{pubDates.map((d) => <button key={d} type="button" className="chip" aria-pressed={days.includes(d)} onClick={() => toggle(days, d, setDays)}>{dayLabel(d)}</button>)}</div>}
          </div>
        )}
        <div className="field">
          <span className="label">On these days of the week</span>
          <div className="chips" role="group" aria-label="Days of the week">
            {WD.map(([n, l]) => <button key={n} type="button" className="chip" aria-pressed={weekdays.includes(n)} onClick={() => toggle(weekdays, n, setWeekdays)}>{l}</button>)}
          </div>
          <p className="hint">{weekdays.length ? 'Only these days, including weeks not on sale yet' : 'None selected means every day'}</p>
        </div>
        <div className="pair field">
          <label><span className="label">Only showings starting after</span>
            <select className="input" value={earliest ?? ''} onChange={(e) => setEarliest(e.target.value === '' ? null : Number(e.target.value))}>
              <option value="">Any time</option>{HOURS.map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
            </select></label>
          <label><span className="label">…and starting by</span>
            <select className="input" value={latest ?? ''} onChange={(e) => setLatest(e.target.value === '' ? null : Number(e.target.value))}>
              <option value="">Any time</option>{HOURS.map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
            </select></label>
        </div>
        <div className="pair field">
          <label><span className="label">Preferred showings start from</span>
            <select className="input" value={preferFrom ?? ''} onChange={(e) => setPreferFrom(e.target.value === '' ? null : Number(e.target.value))}>
              <option value="">No preference</option>{HOURS.map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
            </select></label>
          {preferFrom != null && (
            <label><span className="label">At other times, alert me for</span>
              <select className="input" value={offPeak} onChange={(e) => setOffPeak(e.target.value as MatchTier)}>
                <option value="acceptable">Any matching seats</option>
                <option value="great">Great or ideal seats</option>
                <option value="ideal">Only ideal seats</option>
              </select></label>
          )}
        </div>
      </section>

      {/* 5 — seats */}
      <section className="step" aria-labelledby="s5">
        <div className="step-h"><span className="n">05</span><h3 id="s5">Seats</h3></div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
          <span className="label" style={{ margin: 0 }} id="grp">Seats together</span>
          <div className="stepper" role="group" aria-labelledby="grp">
            <button type="button" onClick={() => setGroup(Math.max(1, group - 1))} disabled={group <= 1} aria-label="Fewer seats">−</button>
            <output aria-live="polite">{group}</output>
            <button type="button" onClick={() => setGroup(Math.min(10, group + 1))} disabled={group >= 10} aria-label="More seats">+</button>
          </div>
          <span className="hint" style={{ margin: 0 }}>{group > 1 ? 'Side by side in one row, with no aisle between' : 'Any single seat'}</span>
        </div>
        <Switch on={centered} onChange={setCentered} title="Centre seats only" desc="Requires seats in the middle half of the auditorium. A hard rule: side seats never alert." />
        <Switch on={depth != null} onChange={(v) => setDepth(v ? 0.6 : null)} title="I have a favourite distance from the screen"
          desc="A preference, not a rule: it ranks matches as ideal, great or acceptable" />
        {depth != null && (
          <div style={{ padding: '0 0 8px 48px' }}>
            <label className="label" htmlFor="depth">Ideal spot: <b style={{ color: 'var(--text)' }}>{depthLabel(depth)}</b></label>
            <input id="depth" className="depth" type="range" min={0} max={1} step={0.05} value={depth} onChange={(e) => setDepth(Number(e.target.value))} aria-valuetext={depthLabel(depth)} />
            <div className="depth-scale" aria-hidden><span>Screen</span><span>Middle</span><span>Back wall</span></div>
          </div>
        )}
        {layoutState === 'loading' && <div className="skeleton" style={{ height: 180, marginTop: 12 }} />}
        {layoutState !== 'loading' && map && (
          <>
            <p className="hint" style={{ marginTop: 12 }}>
              Real auditorium for {layout?.when ? `the ${dayLabel(layout.when.slice(0, 10))} showing` : 'this movie'} at {tName(theatreIds[0])}.
              {depth != null ? ' Shaded rows are your ideal distance.' : ''} Tap row letters to limit the watch to those rows (optional).
            </p>
            <SeatGrid map={map} zone={zone} selectedRows={rows} onRowToggle={(r) => toggle(rows, r, setRows)} />
            {rows.length > 0 && <p className="hint">Only rows {rows.join(', ')}. <button className="link" style={{ background: 'none', border: 0, cursor: 'pointer' }} onClick={() => setRows([])}>Clear</button></p>}
          </>
        )}
        {layoutState !== 'loading' && !map && filmId && theatreIds.length > 0 && (
          <div className="smap-note">
            {layoutState === 'error' ? 'Couldn’t load the auditorium from Cineplex right now. Your rules still work; the map is only a preview.'
              : 'No showing in this format is on sale yet, so there’s no auditorium to preview. Distance and centring still apply to whichever auditorium it plays in.'}
          </div>
        )}
        <details className="field">
          <summary className="label" style={{ cursor: 'pointer' }}>More seat rules</summary>
          <div className="pair field">
            <label><span className="label">Seat numbers from</span><input className="input" type="number" min={1} value={seatMin} onChange={(e) => setSeatMin(Number(e.target.value) || 1)} /></label>
            <label><span className="label">to</span><input className="input" type="number" min={1} value={seatMax} onChange={(e) => setSeatMax(Number(e.target.value) || 999)} /></label>
          </div>
          <label className="field" style={{ display: 'block' }}><span className="label">Skip this many seats at each end of a row</span>
            <input className="input" type="number" min={0} max={20} value={side} onChange={(e) => setSide(Number(e.target.value) || 0)} style={{ maxWidth: 120 }} /></label>
          <div className="field">
            <span className="label">Seat type</span>
            <Seg label="Seat type" value={seatType} onChange={setSeatType}
              options={hasDbox || seatType === 'dbox' ? [['any', 'Any'], ['standard', 'Standard'], ['dbox', 'D-BOX only']] : [['any', 'Any'], ['standard', 'Standard']]} />
            <p className="hint">Wheelchair and companion spaces are never suggested</p>
          </div>
        </details>
      </section>

      {/* 6 — alerts */}
      <section className="step" aria-labelledby="s6">
        <div className="step-h"><span className="n">06</span><h3 id="s6">Alerts</h3></div>
        <Switch on={emailOn} onChange={setEmailOn} title="Email" />
        <Switch on={tgOn} onChange={setTgOn} title="Telegram" />
        <Switch on={newShows} onChange={setNewShows} title="Tell me about new screenings" desc="When a showing that fits your format and time is added, even before your seats are free" />
        <Switch on={reopen} onChange={setReopen} title="Only after a sell-out" desc="Stay quiet until a sold-out showing gets seats back" />
      </section>
    </Sheet>
  );
}
