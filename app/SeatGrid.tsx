import type { SeatMap } from '@/lib/types';

// Renders a seat map positioned by ABSOLUTE column so rows align like a real auditorium
// (empty cells = aisles / curved edges). Accessible seats (wheelchair/companion) shown separately.
export default function SeatGrid({ map, matched = [], rowHighlight }: {
  map: SeatMap; matched?: string[]; rowHighlight?: string[];
}) {
  const mset = new Set(matched);
  const hi = rowHighlight ? new Set(rowHighlight) : null;
  let min = Infinity, max = -Infinity;
  for (const r of map) for (const s of r.seats) { if (s.col < min) min = s.col; if (s.col > max) max = s.col; }
  if (!isFinite(min)) { min = 0; max = 0; }

  return (
    <div>
      <div className="seatmap">
        <div className="screen" /><div className="screen-label">SCREEN</div>
        {map.map((r) => {
          const byCol = new Map(r.seats.map((s) => [s.col, s]));
          const cells: React.ReactNode[] = [];
          for (let c = min; c <= max; c++) {
            const s = byCol.get(c);
            if (!s) { cells.push(<span key={c} className="seat gap" />); continue; }
            const wc = s.type === 'Wheelchair' || s.type === 'Companion';
            const db = s.type === 'D-BOX';
            // colour ALWAYS reflects real availability; selected rows get an overlay ring (wizard)
            const base = wc ? 'wc' : mset.has(s.row + s.num) ? 'mt' : s.status === 'Available' ? 'av' : '';
            const cls = `${base}${db ? ' db' : ''}${hi && hi.has(s.row) ? ' sel' : ''}`;
            cells.push(<span key={c} className={`seat ${cls}`} title={`${s.row}${s.num}${wc ? ' · accessible' : db ? ` · D-BOX · ${s.status}` : ` — ${s.status}`}`} />);
          }
          return <div className="smrow" key={r.row}><span className="lbl">{r.row}</span>{cells}</div>;
        })}
      </div>
      <div className="legend">
        <span><i style={{ background: '#3f7d5f' }} />available</span>
        {hi ? <span><i style={{ background: 'transparent', boxShadow: 'inset 0 0 0 2px #f5b642' }} />your rows</span>
            : <span><i style={{ background: '#58d69a' }} />matches</span>}
        <span><i style={{ background: '#2a231d' }} />taken</span>
        <span><i style={{ background: '#4a7ea8' }} />accessible</span>
        {map.some((r) => r.seats.some((s) => s.type === 'D-BOX')) && <span><i style={{ background: 'transparent', boxShadow: 'inset 0 0 0 2px #f5b642' }} />D-BOX</span>}
      </div>
    </div>
  );
}
