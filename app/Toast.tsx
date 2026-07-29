'use client';
import { useEffect, useState } from 'react';

type T = { id: number; msg: string; kind: 'ok' | 'err' | 'info' };

export function toast(msg: string, kind: T['kind'] = 'info') {
  window.dispatchEvent(new CustomEvent('sw-toast', { detail: { msg, kind } }));
}

export function ToastHost() {
  const [items, setItems] = useState<T[]>([]);
  useEffect(() => {
    let n = 0;
    const on = (e: Event) => {
      const d = (e as CustomEvent).detail as { msg: string; kind: T['kind'] };
      const id = ++n;
      setItems((x) => [...x, { id, ...d }]);
      setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), 4200);
    };
    window.addEventListener('sw-toast', on);
    return () => window.removeEventListener('sw-toast', on);
  }, []);
  return (
    <div style={{ position: 'fixed', bottom: 20, left: '50%', transform: 'translateX(-50%)', display: 'flex', flexDirection: 'column', gap: 8, zIndex: 100 }}>
      {items.map((i) => (
        <div key={i.id} className={`toast ${i.kind}`}>{i.msg}</div>
      ))}
    </div>
  );
}
