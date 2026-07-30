'use client';
import { useEffect, useMemo, useState } from 'react';
import type { Movie, SeatMap, Theatre, Watcher } from '@/lib/types';
import { toast } from './Toast';

const A2Z = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
const WD = [['Sun', 0], ['Mon', 1], ['Tue', 2], ['Wed', 3], ['Thu', 4], ['Fri', 5], ['Sat', 6]] as const;
const dow = (d: string) => new Date(d + 'T12:00:00Z').getUTCDay();
const fmtDate = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
const hourLabel = (h: number) => `${((h + 11) % 12) + 1}${h < 12 ? 'am' : 'pm'}`;

export default function Wizard({ movies, theatres, editKey, editing, onClose, onSaved }: {
  movies: Movie[]; theatres: Theatre[]; editKey: string; editing?: Watcher | null; onClose: () => void; onSaved: () => void;
}) {
  const e = editing;
  const [filmId, setFilmId] = useState<number | ''>(e?.film_id ?? '');
  const [tSearch, setTSearch] = useState('');
  const [theatreIds, setTheatreIds] = useState<number[]>(e?.theatre_ids ?? []);
  const [dateMode, setDateMode] = useState<'any' | 'dates' | 'range'>(
    e?.target_dates?.length ? 'dates' : e?.date_range_start ? 'range' : 'any');
  const [dates, setDates] = useState<string[]>([]);
  const [pickedDates, setPickedDates] = useState<string[]>(e?.target_dates ?? (e?.target_date ? [e.target_date] : []));
  const [rangeStart, setRangeStart] = useState(e?.date_range_start ?? '');
  const [rangeEnd, setRangeEnd] = useState(e?.date_range_end ?? '');
  const [weekdays, setWeekdays] = useState<number[]>(e?.weekdays ?? []);
  const [earliest, setEarliest] = useState<number | ''>(e?.earliest_hour ?? '');
  const [latest, setLatest] = useState<number | ''>(e?.latest_hour ?? '');
  const [format, setFormat] = useState(e?.format_filter ?? '');
  const [rows, setRows] = useState<string[]>(e?.rules?.rowLetters ?? []);
  const [seatMin, setSeatMin] = useState(e?.rules?.seatMin ?? 1);
  const [seatMax, setSeatMax] = useState(e?.rules?.seatMax ?? 30);
  const [minC, setMinC] = useState(e?.rules?.minContiguous ?? 2);
  const [sideEx, setSideEx] = useState(e?.rules?.excludeSideSeats ?? 0);
  const [email, setEmail] = useState(e?.channels?.email ?? true);
  const [telegram, setTelegram] = useState(e?.channels?.telegram ?? true);
  const [reopen, setReopen] = useState(e?.notify_on_reopen ?? false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  // real auditorium rows + available formats for the selected movie+theatre
  const [layout, setLayout] = useState<{ map: SeatMap; rows: { row: string; min: number; max: number }[]; formats?: string[] } | null>(null);
  const [layoutBusy, setLayoutBusy] = useState(false);

  const movie = movies.find((m) => m.id === filmId);

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (!filmId) { setDates([]); return; }
    fetch(`/api/cineplex/dates?filmId=${filmId}`).then((r) => r.json()).then((d) => Array.isArray(d) && setDates(d)).catch(() => {});
  }, [filmId]);

  // fetch a real layout once a movie + at least one theatre are chosen
  useEffect(() => {
    setLayout(null);
    if (!filmId || !theatreIds.length) return;
    setLayoutBusy(true);
    fetch(`/api/cineplex/sample-layout?theatreId=${theatreIds[0]}&filmId=${filmId}`)
      .then((r) => r.json()).then((d) => { if (d && (d.rows || d.formats)) setLayout(d); }).catch(() => {}).finally(() => setLayoutBusy(false));
  }, [filmId, theatreIds]);

  const realRows = layout?.rows?.map((r) => r.row) || null;
  const rowChoices = realRows && realRows.length ? realRows : A2Z;

  const shownTheatres = useMemo(() => {
    const q = tSearch.toLowerCase();
    return (q ? theatres.filter((t) => t.theatreName.toLowerCase().includes(q)) : theatres).slice(0, 60);
  }, [theatres, tSearch]);

  const toggle = <T,>(arr: T[], v: T, set: (x: T[]) => void) => set(arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);

  const save = async () => {
    setErr('');
    if (!filmId) return setErr('Pick a movie.');
    if (!theatreIds.length) return setErr('Pick at least one theatre.');
    if (!rows.length) return setErr('Pick at least one row.');
    if (dateMode === 'dates' && !pickedDates.length) return setErr('Pick at least one date (or switch to Any).');
    if (dateMode === 'range' && (!rangeStart || !rangeEnd)) return setErr('Pick a start and end date.');
    setSaving(true);
    const body = {
      film_id: filmId, movie_title: movie?.name || e?.movie_title || String(filmId),
      poster_url: movie?.mediumPosterImageUrl || e?.poster_url || null,
      theatre_ids: theatreIds,
      theatre_names: theatreIds.map((id) => theatres.find((t) => t.theatreId === id)?.shortTheatreName || String(id)),
      target_date: null,
      target_dates: dateMode === 'dates' ? pickedDates : null,
      date_range_start: dateMode === 'range' ? rangeStart : null,
      date_range_end: dateMode === 'range' ? rangeEnd : null,
      weekdays: weekdays.length ? weekdays : null,
      earliest_hour: earliest === '' ? null : earliest,
      latest_hour: latest === '' ? null : latest,
      format_filter: format.trim() || null,
      notify_on_reopen: reopen,
      rules: { rowLetters: rows, seatMin, seatMax, minContiguous: minC, excludeSideSeats: sideEx },
      channels: { email, telegram },
    };
    const url = e ? `/api/watchers/${e.id}` : '/api/watchers';
    const r = await fetch(url, { method: e ? 'PATCH' : 'POST', headers: { 'content-type': 'application/json', 'x-edit-key': editKey }, body: JSON.stringify(e ? { ...body, status: 'active' } : body) });
    setSaving(false);
    if (!r.ok) { const j = await r.json().catch(() => ({})); return setErr(j.error || 'Save failed'); }
    toast(e ? 'Watcher updated' : 'Watcher created', 'ok');
    onSaved();
  };

  // dates filtered by weekday for the multi-picker
  const dateOptions = weekdays.length ? dates.filter((d) => weekdays.includes(dow(d))) : dates;

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={(ev) => ev.stopPropagation()}>
        <h2>{e ? 'Edit watcher' : 'New watcher'}</h2>
        <p className="step-sub">Pick the movie, theatres, when, and exactly which seats you&apos;ll accept.</p>

        <div className="field">
          <label>Movie</label>
          <select className="input" value={filmId} onChange={(ev) => setFilmId(ev.target.value ? Number(ev.target.value) : '')}>
            <option value="">{movies.length ? 'Select a movie…' : 'Loading movies…'}</option>
            {movies.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </div>

        <div className="field">
          <label>Theatres — one or more{theatreIds.length ? ` (${theatreIds.length})` : ''}</label>
          <input className="input" placeholder="Filter theatres…" value={tSearch} onChange={(ev) => setTSearch(ev.target.value)} style={{ marginBottom: 8 }} />
          <div className="opt-list">
            {shownTheatres.map((t) => (
              <div key={t.theatreId} className={`opt ${theatreIds.includes(t.theatreId) ? 'on' : ''}`} onClick={() => toggle(theatreIds, t.theatreId, setTheatreIds)}>
                {t.shortTheatreName || t.theatreName}
              </div>
            ))}
            {!theatres.length && <span className="note">Loading theatres…</span>}
          </div>
        </div>

        <div className="field">
          <label>When</label>
          <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
            {(['any', 'dates', 'range'] as const).map((m) => (
              <div key={m} className={`opt ${dateMode === m ? 'on' : ''}`} onClick={() => setDateMode(m)}>
                {m === 'any' ? 'Any day' : m === 'dates' ? 'Pick days' : 'Date range'}
              </div>
            ))}
          </div>

          {dateMode === 'dates' && (
            <div className="opt-list" style={{ maxHeight: 150 }}>
              {dateOptions.length === 0 && <span className="note">{filmId ? 'No published dates yet — a future date you type in Range will be waited on.' : 'Pick a movie first.'}</span>}
              {dateOptions.map((d) => (
                <div key={d} className={`opt ${pickedDates.includes(d) ? 'on' : ''}`} onClick={() => toggle(pickedDates, d, setPickedDates)}>{fmtDate(d)}</div>
              ))}
            </div>
          )}
          {dateMode === 'range' && (
            <div className="row2">
              <input className="input" type="date" value={rangeStart} onChange={(ev) => setRangeStart(ev.target.value)} />
              <input className="input" type="date" value={rangeEnd} onChange={(ev) => setRangeEnd(ev.target.value)} />
            </div>
          )}

          <label style={{ marginTop: 14 }}>Only on these weekdays (optional)</label>
          <div className="rowletters">
            {WD.map(([lbl, n]) => (
              <button type="button" key={n} className={`rl ${weekdays.includes(n) ? 'on' : ''}`} style={{ width: 46 }} onClick={() => toggle(weekdays, n, setWeekdays)}>{lbl}</button>
            ))}
          </div>
          <div className="note">Weekday filter applies to every mode — e.g. &quot;Any day + Sat&quot; watches every Saturday, even weeks not published yet.</div>
        </div>

        <div className="row2">
          <div className="field">
            <label>Earliest showtime</label>
            <select className="input" value={earliest} onChange={(ev) => setEarliest(ev.target.value === '' ? '' : Number(ev.target.value))}>
              <option value="">Any</option>
              {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
            </select>
          </div>
          <div className="field">
            <label>Latest showtime</label>
            <select className="input" value={latest} onChange={(ev) => setLatest(ev.target.value === '' ? '' : Number(ev.target.value))}>
              <option value="">Any</option>
              {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
            </select>
          </div>
        </div>

        <div className="field">
          <label>Format / experience (optional)</label>
          {layout?.formats && layout.formats.length ? (
            <select className="input" value={format} onChange={(ev) => setFormat(ev.target.value)}>
              <option value="">Any format</option>
              {layout.formats.map((f) => <option key={f} value={f}>{f}</option>)}
              {format && !layout.formats.includes(format) && <option value={format}>{format}</option>}
            </select>
          ) : (
            <input className="input" placeholder="e.g. IMAX, 70mm, UltraAVX, VIP — blank = any" value={format} onChange={(ev) => setFormat(ev.target.value)} />
          )}
          <div className="note">{layout?.formats?.length ? 'Real formats available for this movie at the first selected theatre.' : 'Pick a movie + theatre to see available formats; blank = any showing.'}</div>
        </div>

        <div className="field">
          <label>
            Acceptable rows{rows.length ? ` (${rows.join(', ')})` : ''}
            {layoutBusy && <span className="spin" style={{ marginLeft: 8 }} />}
            {realRows && <span className="note" style={{ display: 'inline', marginLeft: 8 }}>real rows for this auditorium</span>}
          </label>
          <div className="rowletters">
            {rowChoices.map((L) => (
              <button type="button" key={L} className={`rl ${rows.includes(L) ? 'on' : ''}`} onClick={() => toggle(rows, L, setRows)}>{L}</button>
            ))}
          </div>
          {layout && <MiniPicker map={layout.map} rows={rows} />}
        </div>

        <div className="row2">
          <div className="field">
            <label>Seat number range</label>
            <div className="range">
              <input className="input" type="number" min={1} value={seatMin} onChange={(ev) => setSeatMin(Number(ev.target.value))} />
              <span style={{ color: 'var(--ink-faint)' }}>to</span>
              <input className="input" type="number" min={1} value={seatMax} onChange={(ev) => setSeatMax(Number(ev.target.value))} />
            </div>
          </div>
          <div className="field">
            <label>Seats together / skip sides</label>
            <div className="range">
              <input className="input" type="number" min={1} value={minC} onChange={(ev) => setMinC(Number(ev.target.value))} title="min seats together" />
              <span style={{ color: 'var(--ink-faint)' }}>·</span>
              <input className="input" type="number" min={0} value={sideEx} onChange={(ev) => setSideEx(Number(ev.target.value))} title="skip N seats each end" />
            </div>
          </div>
        </div>

        <div className="field">
          <div className={`toggle ${reopen ? 'on' : ''}`} onClick={() => setReopen(!reopen)}>
            🔄 Only alert when a sold-out showtime re-opens {reopen ? '✓' : ''}
          </div>
          <div className="note">Great for popular showtimes — skip the initial &quot;seats available&quot; noise, ping only when someone cancels.</div>
        </div>

        <div className="field">
          <label>Notify me via</label>
          <div className="row2">
            <div className={`toggle ${email ? 'on' : ''}`} onClick={() => setEmail(!email)}>✉️ Email {email ? '✓' : ''}</div>
            <div className={`toggle ${telegram ? 'on' : ''}`} onClick={() => setTelegram(!telegram)}>💬 Telegram {telegram ? '✓' : ''}</div>
          </div>
        </div>

        {err && <div className="err">{err}</div>}
        <div className="modal-foot">
          <button className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" onClick={save} disabled={saving}>{saving ? <span className="spin" /> : e ? 'Save changes' : 'Create watcher'}</button>
        </div>
      </div>
    </div>
  );
}

// visual auditorium: highlights seats whose row is currently selected
function MiniPicker({ map, rows }: { map: SeatMap; rows: string[] }) {
  const sel = new Set(rows);
  return (
    <div className="seatmap" style={{ marginTop: 12 }}>
      <div className="screen" /><div className="screen-label">SCREEN</div>
      {map.map((r) => {
        const out: React.ReactNode[] = [];
        let prev: number | null = null;
        for (const s of r.seats) {
          if (prev != null && s.col - prev > 1) out.push(<span key={s.id + '-g'} className="seat gap" />);
          out.push(<span key={s.id} className={`seat ${sel.has(s.row) ? 'mt' : 'av'}`} title={`${s.row}${s.num}`} />);
          prev = s.col;
        }
        return <div className="smrow" key={r.row}><span className="lbl">{r.row}</span>{out}</div>;
      })}
      <div className="legend"><span><i style={{ background: '#58d69a' }} />in your rows</span><span><i style={{ background: '#3f7d5f' }} />other rows</span></div>
    </div>
  );
}
