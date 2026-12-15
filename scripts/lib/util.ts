import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Raíz del proyecto (scripts/lib/ → ../..). */
export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const p = (...parts: string[]) => resolve(ROOT, ...parts);

export const USER_AGENT = 'Mozilla/5.0 (compatible; football-stats-fetcher/1.0)';

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function ensureDir(dir: string): void {
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
}

export function writeJson(file: string, data: unknown, pretty = false): void {
  ensureDir(dirname(file));
  writeFileSync(file, pretty ? JSON.stringify(data, null, 2) : JSON.stringify(data));
}

export function readJson<T>(file: string): T | null {
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as T;
  } catch {
    return null;
  }
}

/** Carga .env de la raíz si existe (sin dependencias). */
export function loadEnv(): void {
  const file = p('.env');
  if (!existsSync(file)) return;
  try {
    process.loadEnvFile(file);
    return;
  } catch {
    /* fallback manual */
  }
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m || line.trimStart().startsWith('#')) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}

/* ---------------- CSV ---------------- */

/** Parser CSV RFC4180 básico: comillas, BOM, CRLF. Devuelve filas de celdas. */
export function parseCsvRows(text: string): string[][] {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else inQuotes = false;
      } else cell += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** Filas como objetos indexados por cabecera; ignora columnas sin nombre y filas vacías. */
export function parseCsv(text: string): Record<string, string>[] {
  const rows = parseCsvRows(text);
  if (!rows.length) return [];
  const header = rows[0].map((h) => h.trim());
  const out: Record<string, string>[] = [];
  for (let r = 1; r < rows.length; r++) {
    const cells = rows[r];
    if (cells.every((c) => c.trim() === '')) continue;
    const rec: Record<string, string> = {};
    header.forEach((h, i) => {
      if (h && !(h in rec)) rec[h] = (cells[i] ?? '').trim();
    });
    out.push(rec);
  }
  return out;
}

/** ¿Parece un CSV (y no una página HTML de error)? */
export function looksLikeCsv(text: string): boolean {
  const head = text.slice(0, 200).replace(/^﻿/, '').trimStart().toLowerCase();
  return !head.startsWith('<') && head.includes(',');
}

/* ---------------- Fechas ---------------- */

/** "dd/mm/yyyy" o "dd/mm/yy" → "yyyy-mm-dd" (null si no válida). */
export function dmyToIso(s: string): string | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(s.trim());
  if (!m) return null;
  let y = Number(m[3]);
  if (y < 100) y += 2000;
  return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

/** Desfase (min) de Europe/London respecto a UTC en un instante dado. */
function londonOffsetMinutes(utcMs: number): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London',
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(new Date(utcMs));
  const g = (t: string) => Number(parts.find((x) => x.type === t)?.value);
  const asUtc = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'));
  return Math.round((asUtc - utcMs) / 60000);
}

/** Fecha "yyyy-mm-dd" + hora "HH:MM" en hora de Londres (football-data) → ISO UTC. */
export function londonToUtcIso(isoDate: string, time: string | undefined): string {
  const [y, mo, d] = isoDate.split('-').map(Number);
  const tm = /^(\d{1,2}):(\d{2})/.exec(time ?? '');
  const h = tm ? Number(tm[1]) : 12;
  const mi = tm ? Number(tm[2]) : 0;
  const naive = Date.UTC(y, mo - 1, d, h, mi);
  const off = londonOffsetMinutes(naive - 60 * 60000);
  return new Date(naive - off * 60000).toISOString().replace('.000Z', 'Z');
}

export const daysBetween = (a: string, b: string) =>
  Math.abs(Date.parse(a.slice(0, 10)) - Date.parse(b.slice(0, 10))) / 86400000;

/** Saneado para ids: minúsculas, sin acentos, guiones. */
export function slug(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
