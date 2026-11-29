import type { SeatMap } from '@/lib/types';

// Auditorium drawn on its real grid (x = physical column incl. area offsets), so aisles, curved rows
// and the D-BOX block show where they really are. States never rely on colour alone:
// available = outline, taken = filled with a bar, match = filled with a dot, pick = ringed, accessible = round.
export default function SeatGrid({ map, matched = [], pick = [], zone, selectedRows, onRowToggle }: {
  map: SeatMap; matched?: string[]; pick?: string[];
  zone?: Set<string>;               // rows inside the preferred-distance band
  selectedRows?: string[];          // hard row limit (editor)
  onRowToggle?: (row: string) => void;
}) {
  const mset = new Set(matched), pset = new Set(pick), sel = new Set(selectedRows || []);
  let min = Infinity, max = -Infinity, avail = 0;
  for (const r of map) for (const s of r.seats) {
    const x = s.x ?? s.col; if (x < min) min = x; if (x > max) max = x;
    if (s.status === 'Available') avail++;
  }
  if (!isFinite(min)) return <div className="smap-note">No seat layout available for this showing.</div>;
  const hasDbox = map.some((r) => r.seats.some((s) => s.type === 'D-BOX'));
  const summary = `Seat map, ${map.length} rows from the screen (${map[0]?.row}) to the back (${map[map.length - 1]?.row}). ${avail} seats available${matched.length ? `, ${matched.length} match your watch` : ''}${pick.length ? `; best: ${pick.join(', ')}` : ''}.`;

  return (
    <div>
      <div className="smap" role={onRowToggle ? 'group' : 'img'} aria-label={summary}>
        <div className="smap-in" style={{ ['--cols' as string]: max - min + 1 }}>
          <div className="screen" aria-hidden>Screen</div>
          {map.map((r) => {
            const byX = new Map(r.seats.map((s) => [s.x ?? s.col, s]));
            const cells = [];
            for (let x = min; x <= max; x++) {
              const s = byX.get(x);
              if (!s) { cells.push(<span key={x} className="seat gap" />); continue; }
              const id = s.row + s.num;
              const acc = s.type === 'Wheelchair' || s.type === 'Companion';
              const state = pset.has(id) ? 'pk' : mset.has(id) ? 'mt' : s.status === 'Available' ? (acc ? 'ac' : 'av') : 'tk';
              cells.push(<span key={x} className={`seat ${state}${s.type === 'D-BOX' ? ' db' : ''}`} title={`${id} · ${s.type === 'D-BOX' ? 'D-BOX · ' : acc ? 'accessible · ' : ''}${s.status === 'Available' ? 'available' : 'taken'}`} aria-hidden />);
            }
            const label = onRowToggle
              ? <button type="button" className="rlab" aria-pressed={sel.has(r.row)} aria-label={`Row ${r.row}`} onClick={() => onRowToggle(r.row)}>{r.row}</button>
              : <span className="rlab" aria-hidden>{r.row}</span>;
            return (
              <div key={r.row} className={`srow${zone?.has(r.row) ? ' zone' : ''}${sel.has(r.row) ? ' picked-row' : ''}`}>
                {label}{cells}<span className="rlab" aria-hidden>{r.row}</span>
              </div>
            );
          })}
        </div>
      </div>
      <div className="legend" aria-hidden>
        <span><i className="seat av" />Available</span>
        <span><i className="seat tk" />Taken</span>
        {matched.length > 0 && <span><i className="seat mt" />Matches</span>}
        {pick.length > 0 && <span><i className="seat pk" />Best pick</span>}
        <span><i className="seat ac" />Accessible</span>
        {hasDbox && <span><i className="seat db av" />D-BOX</span>}
        {zone && zone.size > 0 && <span><i className="seat" style={{ background: 'var(--accent-soft)' }} />Your ideal distance</span>}
      </div>
    </div>
  );
}

// Rows whose depth lies within ±0.12 of the target — the same band the matcher calls "ideal distance".
export function zoneRows(map: SeatMap, depth: number | undefined): Set<string> {
  if (depth == null || !map.length) return new Set();
  const ys = map.map((r, i) => r.seats[0]?.y ?? i);
  const lo = Math.min(...ys), hi = Math.max(...ys);
  return new Set(map.filter((_, i) => Math.abs((hi === lo ? 0.5 : (ys[i] - lo) / (hi - lo)) - depth) <= 0.12).map((r) => r.row));
}
