'use client';
import { useEffect, useMemo, useState } from 'react';
import type { Movie, Theatre } from '@/lib/types';
import { LETTERS } from './Dashboard';

export default function Wizard({ movies, theatres, editKey, onClose, onSaved }: {
  movies: Movie[]; theatres: Theatre[]; editKey: string; onClose: () => void; onSaved: () => void;
}) {
  const [filmId, setFilmId] = useState<number | ''>('');
  const [tSearch, setTSearch] = useState('');
  const [theatreIds, setTheatreIds] = useState<number[]>([]);
  const [dateMode, setDateMode] = useState<'any' | 'specific' | 'range'>('any');
  const [dates, setDates] = useState<string[]>([]);
  const [targetDate, setTargetDate] = useState('');
  const [rangeStart, setRangeStart] = useState('');
  const [rangeEnd, setRangeEnd] = useState('');
  const [format, setFormat] = useState('');
  const [rows, setRows] = useState<string[]>([]);
  const [seatMin, setSeatMin] = useState(1);
  const [seatMax, setSeatMax] = useState(30);
  const [minC, setMinC] = useState(2);
  const [sideEx, setSideEx] = useState(0);
  const [email, setEmail] = useState(true);
  const [telegram, setTelegram] = useState(true);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  const movie = movies.find((m) => m.id === filmId);

  useEffect(() => {
    if (!filmId) return;
    setDates([]);
    fetch(`/api/cineplex/dates?filmId=${filmId}`).then((r) => r.json()).then((d) => Array.isArray(d) && setDates(d)).catch(() => {});
  }, [filmId]);

  const shownTheatres = useMemo(() => {
    const q = tSearch.toLowerCase();
    const list = q ? theatres.filter((t) => t.theatreName.toLowerCase().includes(q)) : theatres;
    return list.slice(0, 60);
  }, [theatres, tSearch]);

  const toggle = <T,>(arr: T[], v: T, set: (x: T[]) => void) =>
    set(arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);

  const save = async () => {
    setErr('');
    if (!filmId) return setErr('Pick a movie.');
    if (!theatreIds.length) return setErr('Pick at least one theatre.');
    if (!rows.length) return setErr('Pick at least one row letter.');
    if (dateMode === 'specific' && !targetDate) return setErr('Pick a date.');
    if (dateMode === 'range' && (!rangeStart || !rangeEnd)) return setErr('Pick a start and end date.');
    setSaving(true);
    const body = {
      film_id: filmId,
      movie_title: movie?.name || String(filmId),
      poster_url: movie?.mediumPosterImageUrl || null,
      theatre_ids: theatreIds,
      theatre_names: theatreIds.map((id) => theatres.find((t) => t.theatreId === id)?.shortTheatreName || String(id)),
      target_date: dateMode === 'specific' ? targetDate : null,
      date_range_start: dateMode === 'range' ? rangeStart : null,
      date_range_end: dateMode === 'range' ? rangeEnd : null,
      format_filter: format.trim() || null,
      rules: { rowLetters: rows, seatMin, seatMax, minContiguous: minC, excludeSideSeats: sideEx },
      channels: { email, telegram },
    };
    const r = await fetch('/api/watchers', { method: 'POST', headers: { 'content-type': 'application/json', 'x-edit-key': editKey }, body: JSON.stringify(body) });
    setSaving(false);
    if (!r.ok) { const e = await r.json().catch(() => ({})); return setErr(e.error || 'Save failed'); }
    onSaved();
  };

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>New watcher</h2>
        <p className="step-sub">Pick the movie, theatres, dates, and exactly which seats you&apos;ll accept.</p>

        <div className="field">
          <label>Movie</label>
          <select className="input" value={filmId} onChange={(e) => setFilmId(e.target.value ? Number(e.target.value) : '')}>
            <option value="">{movies.length ? 'Select a movie…' : 'Loading movies…'}</option>
            {movies.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </div>

        <div className="field">
          <label>Theatres — select one or more{theatreIds.length ? ` (${theatreIds.length})` : ''}</label>
          <input className="input" placeholder="Filter theatres…" value={tSearch} onChange={(e) => setTSearch(e.target.value)} style={{ marginBottom: 8 }} />
          <div className="opt-list">
            {shownTheatres.map((t) => (
              <div key={t.theatreId} className={`opt ${theatreIds.includes(t.theatreId) ? 'on' : ''}`}
                onClick={() => toggle(theatreIds, t.theatreId, setTheatreIds)}>
                {t.shortTheatreName || t.theatreName}
              </div>
            ))}
            {!theatres.length && <span className="note">Loading theatres…</span>}
          </div>
        </div>

        <div className="field">
          <label>When</label>
          <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
            {(['any', 'specific', 'range'] as const).map((m) => (
              <div key={m} className={`opt ${dateMode === m ? 'on' : ''}`} onClick={() => setDateMode(m)}>
                {m === 'any' ? 'Any bookable day' : m === 'specific' ? 'Specific date' : 'Date range'}
              </div>
            ))}
          </div>
          {dateMode === 'specific' && (
            <select className="input" value={targetDate} onChange={(e) => setTargetDate(e.target.value)}>
              <option value="">{dates.length ? 'Pick a date…' : 'Pick a movie first (or date not yet published)'}</option>
              {dates.map((d) => <option key={d} value={d}>{d}</option>)}
              {targetDate && !dates.includes(targetDate) && <option value={targetDate}>{targetDate} (not yet published — will wait)</option>}
            </select>
          )}
          {dateMode === 'specific' && (
            <input className="input" type="date" value={targetDate} onChange={(e) => setTargetDate(e.target.value)} style={{ marginTop: 8 }} />
          )}
          {dateMode === 'range' && (
            <div className="row2">
              <input className="input" type="date" value={rangeStart} onChange={(e) => setRangeStart(e.target.value)} />
              <input className="input" type="date" value={rangeEnd} onChange={(e) => setRangeEnd(e.target.value)} />
            </div>
          )}
          <div className="note">A future date that isn&apos;t published yet → the watcher waits and pings you the moment it drops.</div>
        </div>

        <div className="field">
          <label>Format / experience filter (optional)</label>
          <input className="input" placeholder="e.g. IMAX, UltraAVX, VIP, D-BOX — blank = any" value={format} onChange={(e) => setFormat(e.target.value)} />
        </div>

        <div className="field">
          <label>Acceptable rows{rows.length ? ` (${rows.join(', ')})` : ''}</label>
          <div className="rowletters">
            {LETTERS.map((L) => (
              <button type="button" key={L} className={`rl ${rows.includes(L) ? 'on' : ''}`} onClick={() => toggle(rows, L, setRows)}>{L}</button>
            ))}
          </div>
          <div className="note">Cineplex sometimes uses double letters (AA, BB) for back/premium rows — those are matched by their first letter.</div>
        </div>

        <div className="row2">
          <div className="field">
            <label>Seat number range</label>
            <div className="range">
              <input className="input" type="number" min={1} value={seatMin} onChange={(e) => setSeatMin(Number(e.target.value))} />
              <span style={{ color: 'var(--ink-faint)' }}>to</span>
              <input className="input" type="number" min={1} value={seatMax} onChange={(e) => setSeatMax(Number(e.target.value))} />
            </div>
          </div>
          <div className="field">
            <label>Seats together / skip sides</label>
            <div className="range">
              <input className="input" type="number" min={1} value={minC} onChange={(e) => setMinC(Number(e.target.value))} title="min contiguous" />
              <span style={{ color: 'var(--ink-faint)' }}>·</span>
              <input className="input" type="number" min={0} value={sideEx} onChange={(e) => setSideEx(Number(e.target.value))} title="exclude side seats" />
            </div>
          </div>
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
          <button className="btn primary" onClick={save} disabled={saving}>{saving ? <span className="spin" /> : 'Create watcher'}</button>
        </div>
      </div>
    </div>
  );
}
