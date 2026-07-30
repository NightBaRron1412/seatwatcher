// Lucide-style stroke icons, currentColor. Replaces emoji for a consistent, crisp UI.
const P: Record<string, React.ReactNode> = {
  calendar: <><rect x="3" y="4.5" width="18" height="16" rx="2" /><path d="M3 9h18M8 2.5v4M16 2.5v4" /></>,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  film: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M7 4v16M17 4v16M3 9h4M17 9h4M3 15h4M17 15h4" /></>,
  refresh: <><path d="M21 12a9 9 0 1 1-2.6-6.3" /><path d="M21 4v5h-5" /></>,
  reopen: <><path d="M3 12a9 9 0 0 1 15.5-6.3" /><path d="M21 12a9 9 0 0 1-15.5 6.3" /><path d="M18 3v4h-4M6 21v-4h4" /></>,
  mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></>,
  chat: <><path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></>,
  bell: <><path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.7 21a2 2 0 0 1-3.4 0" /></>,
  seat: <><path d="M4 18v-6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v6" /><path d="M6 18v2M18 18v2M8 10V6a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v4" /></>,
  ticket: <><path d="M3 8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2 2 2 0 0 0 0 4 2 2 0 0 1-2 2H5a2 2 0 0 1-2-2 2 2 0 0 0 0-4Z" /><path d="M13 6v10" strokeDasharray="1.6 2.2" /></>,
  check: <path d="M20 6 9 17l-5-5" />,
  lock: <><rect x="4.5" y="10.5" width="15" height="10" rx="2" /><path d="M8 10.5V7a4 4 0 0 1 8 0v3.5" /></>,
  plus: <><path d="M12 5v14M5 12h14" /></>,
  bolt: <path d="M13 2 4.5 13.5H11l-1 8.5 8.5-11.5H12l1-8.5Z" />,
  eye: <><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" /><circle cx="12" cy="12" r="3" /></>,
  pin: <><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" /><circle cx="12" cy="10" r="3" /></>,
};

export default function Icon({ name, className = 'icon', size }: { name: keyof typeof P | string; className?: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round"
      className={className} width={size} height={size} aria-hidden>
      {P[name] ?? null}
    </svg>
  );
}

// Brand mark — a ticket stub with a seat grid, gold→crimson.
export function Logo({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden>
      <defs>
        <linearGradient id="lg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f5b642" /><stop offset="1" stopColor="#e4485c" />
        </linearGradient>
      </defs>
      <rect x="2" y="8" width="44" height="32" rx="9" fill="url(#lg)" />
      <circle cx="2" cy="24" r="4" fill="#0c0a09" /><circle cx="46" cy="24" r="4" fill="#0c0a09" />
      <g fill="#1a1206" opacity="0.92">
        <rect x="13" y="17" width="5" height="5" rx="1.4" /><rect x="21.5" y="17" width="5" height="5" rx="1.4" /><rect x="30" y="17" width="5" height="5" rx="1.4" />
        <rect x="13" y="25" width="5" height="5" rx="1.4" /><rect x="21.5" y="25" width="5" height="5" rx="1.4" /><rect x="30" y="25" width="5" height="5" rx="1.4" />
      </g>
    </svg>
  );
}
