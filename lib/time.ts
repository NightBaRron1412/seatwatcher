// Cineplex showtimes are theatre-local (ET) wall-clock strings: format their parts directly, never re-zone.
export function msUntil(utcIso: string): number {
  const t = new Date(utcIso).getTime();
  return isNaN(t) ? Infinity : t - Date.now();
}


// ET wall-clock ISO -> parts for alerts: "Fri, Dec 18" and "7:10 PM"
function wallParts(localIso: string) {
  const [datePart, timePart = '00:00:00'] = localIso.split('T');
  const [y, m, d] = datePart.split('-').map(Number);
  const [hh, mm] = timePart.split(':').map(Number);
  return new Date(Date.UTC(y, m - 1, d, hh, mm));
}
export function fmtDay(localIso: string): string {
  return new Intl.DateTimeFormat('en-CA', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(wallParts(localIso));
}
export function fmtClock(localIso: string): string {
  return new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).format(wallParts(localIso));
}
