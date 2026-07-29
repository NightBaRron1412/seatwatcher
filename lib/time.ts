// Cineplex showtimes are theatre-local (ET). Display in America/Toronto; do math in UTC.
const TZ = 'America/Toronto';

export function fmtWhen(localIso: string): string {
  // localIso is ET wall-clock without offset; render its components directly.
  const d = new Date(localIso);
  if (isNaN(d.getTime())) return localIso;
  // Treat the string as ET wall-clock: format the raw parts, don't re-zone.
  const [datePart, timePart = '00:00:00'] = localIso.split('T');
  const [y, m, day] = datePart.split('-').map(Number);
  const [hh, mm] = timePart.split(':').map(Number);
  const wall = new Date(Date.UTC(y, m - 1, day, hh, mm));
  return new Intl.DateTimeFormat('en-CA', {
    weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC',
  }).format(wall);
}

export function msUntil(utcIso: string): number {
  const t = new Date(utcIso).getTime();
  return isNaN(t) ? Infinity : t - Date.now();
}

export { TZ };
