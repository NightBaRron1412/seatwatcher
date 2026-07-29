// Live proof: showtimes -> seat map -> normalize -> rule match. No secrets needed.
const BASE = 'https://apis.cineplex.com/prod';
const KEY = 'REDACTED';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125 Safari/537.36';
const H = { 'Ocp-Apim-Subscription-Key': KEY, Accept: 'application/json', 'User-Agent': UA };
const get = async (u) => { const r = await fetch(u, { headers: H }); if (!r.ok) throw new Error(`${r.status} ${u}`); return r.json(); };

// seat label "CC1" -> {row:"CC", num:1}
const parseLabel = (label) => {
  const m = /^([A-Za-z]+)\s*0*(\d+)$/.exec(label || '');
  return m ? { row: m[1].toUpperCase(), num: +m[2] } : null;
};

// normalize layout+availability -> rows[]
function normalize(layout, avail) {
  const status = avail.seatAvailabilities || {};
  const rows = {};
  for (const group of [layout.standardSeats, layout.dboxSeats, layout.balconySeats]) {
    for (const r of group?.rows || []) {
      for (const s of r.seats || []) {
        const p = parseLabel(s.label);
        if (!p) continue;
        (rows[p.row] ||= []).push({ row: p.row, num: p.num, col: s.column, id: s.id, status: status[s.id] || 'Unknown' });
      }
    }
  }
  return Object.values(rows).map((seats) => ({ row: seats[0].row, seats: seats.sort((a, b) => a.col - b.col) }));
}

// rule engine: rowLetters set, [seatMin,seatMax], minContiguous, excludeSideSeats
function match(norm, { rowLetters, seatMin = 1, seatMax = 999, minContiguous = 1, excludeSideSeats = 0 }) {
  const want = new Set(rowLetters.map((x) => x.toUpperCase()));
  let best = null, total = 0;
  for (const r of norm) {
    if (!want.has(r.row)) continue;
    const zone = r.seats.slice(excludeSideSeats, r.seats.length - excludeSideSeats);
    let run = [];
    const flush = () => { if (run.length >= minContiguous && (!best || run.length > best.length)) best = { row: r.row, startSeat: run[0].num, endSeat: run[run.length - 1].num, length: run.length }; run = []; };
    for (const s of zone) {
      const ok = s.status === 'Available' && s.num >= seatMin && s.num <= seatMax;
      if (ok) { total++; run.push(s); } else flush();
    }
    flush();
  }
  return { hasMatch: !!best, bestBlock: best, totalAvailable: total };
}

(async () => {
  const d = new Date(Date.now() + 864e5); const date = `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()}`;
  const theatreId = 7115, filmId = 37617; // Fairview, The Odyssey
  console.log(`Fairview(${theatreId}) Odyssey(${filmId}) ${date}`);
  const st = await get(`${BASE}/cpx/theatrical/api/v1/showtimes?language=en&locationId=${theatreId}&date=${date}&filmId=${filmId}`);
  const sessions = [];
  for (const t of st) for (const dd of t.dates || []) for (const m of dd.movies || []) for (const e of m.experiences || []) for (const s of e.sessions || []) sessions.push(s);
  const live = sessions.filter((s) => !s.isInThePast && !s.isSoldOut && s.isReservedSeating);
  console.log(`sessions: ${sessions.length}, bookable+reserved: ${live.length}`);
  const s = live[0]; if (!s) return console.log('no bookable reserved session today+1');
  const id = s.vistaSessionId;
  console.log(`session ${id} @ ${s.showStartDateTime}  seatsRemaining=${s.seatsRemaining}`);
  const [layout, avail] = await Promise.all([
    get(`${BASE}/ticketing/api/v1/theatre/${theatreId}/showtime/${id}/seat-layout`),
    get(`${BASE}/ticketing/api/v1/theatre/${theatreId}/showtime/${id}/seat-availability`),
  ]);
  const norm = normalize(layout, avail);
  const avn = norm.reduce((a, r) => a + r.seats.filter((x) => x.status === 'Available').length, 0);
  console.log(`rows: ${norm.map((r) => r.row).join(',')}`);
  console.log(`total available seats: ${avn}`);
  const rule = { rowLetters: ['G', 'H', 'J', 'K', 'L', 'M'], seatMin: 5, seatMax: 20, minContiguous: 2, excludeSideSeats: 2 };
  console.log('rule:', JSON.stringify(rule));
  console.log('MATCH:', JSON.stringify(match(norm, rule)));
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
