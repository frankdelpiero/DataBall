import type { HitRate } from '../types';

const pctFmt = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0 });
const dec1 = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const dec2 = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function pct(p: number | null | undefined): string {
  if (p === null || p === undefined || !Number.isFinite(p)) return '—';
  return `${pctFmt.format(p * 100)}%`;
}

export function num1(x: number | null | undefined): string {
  return x === null || x === undefined || !Number.isFinite(x) ? '—' : dec1.format(x);
}

export function num2(x: number | null | undefined): string {
  return x === null || x === undefined || !Number.isFinite(x) ? '—' : dec2.format(x);
}

/** Línea de mercado: 2.5 → "2,5". */
export function line(l: number): string {
  return dec1.format(l);
}

/** "7/10 · 70%" estilo AdamChoi. */
export function hit(hr: HitRate): string {
  if (hr.total === 0 || hr.rate === null) return '—';
  return `${hr.hits}/${hr.total} · ${pct(hr.rate)}`;
}

export type Level = 'high' | 'mid' | 'low';
export function level(p: number): Level {
  return p >= 0.65 ? 'high' : p >= 0.45 ? 'mid' : 'low';
}

/** Fecha "YYYY-MM-DD" sin hora → Date local (evita desfase por zona horaria). */
function parseDate(iso: string): { d: Date; hasTime: boolean } {
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const [y, m, d] = iso.split('-').map(Number);
    return { d: new Date(y, m - 1, d), hasTime: false };
  }
  return { d: new Date(iso), hasTime: true };
}

const dateTimeFmt = new Intl.DateTimeFormat('es-ES', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});
const dateFmt = new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

export function fmtDate(iso: string, withTime = true): string {
  const { d, hasTime } = parseDate(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return withTime && hasTime ? dateTimeFmt.format(d) : dateFmt.format(d);
}

/** Fecha local de hoy en formato YYYY-MM-DD. */
export function todayLocal(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function tierLabel(tier: number): string {
  return tier === 0 ? 'Copa / UEFA' : `Nivel ${tier}`;
}
