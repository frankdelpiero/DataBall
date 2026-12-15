/**
 * Colores de equipo para las gráficas: el color principal de la camiseta, tal cual (Villarreal amarillo,
 * Real Madrid blanco). Los colores muy claros u oscuros se rodean de un contorno en CSS para que se vean.
 *
 * En un enfrentamiento, si el local y el visitante tienen colores parecidos, el visitante usa el color
 * secundario de su camiseta; si ese también se parece, usa el opuesto al del local.
 */
import { kitFor } from './kits';

type Rgb = [number, number, number];

const toRgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const toHex = (c: Rgb) => `#${c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
const dist = (a: Rgb, b: Rgb) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Distancia mínima (RGB, 0 a 441) para considerar que dos colores se distinguen. */
const MIN_DISTANCE = 110;

function toHsl([r, g, b]: Rgb): [number, number, number] {
  const [x, y, z] = [r / 255, g / 255, b / 255];
  const [mx, mn] = [Math.max(x, y, z), Math.min(x, y, z)];
  const l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn;
  const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === x ? (y - z) / d + (y < z ? 6 : 0) : mx === y ? (z - x) / d + 2 : (x - y) / d + 4;
  return [h * 60, s, l];
}
function fromHsl(h: number, s: number, l: number): Rgb {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}

/** Color opuesto (complementario) del de otro equipo. */
function opposite(c: Rgb): Rgb {
  const [h, s] = toHsl(c);
  return fromHsl((h + 180) % 360, Math.max(0.65, s), 0.5);
}

/** Color principal de la camiseta del equipo. */
export function teamPaint(team: string): string {
  return kitFor(team).primary;
}

/** Colores de local y visitante, evitando que se confundan. */
export function matchPaint(home: string, away: string): [string, string] {
  const h = toRgb(kitFor(home).primary);
  const awayKit = kitFor(away);
  for (const hex of [awayKit.primary, awayKit.secondary]) if (dist(h, toRgb(hex)) >= MIN_DISTANCE) return [toHex(h), hex];
  return [toHex(h), toHex(opposite(h))];
}

/** Fija los colores de local y visitante que usan las marcas `is-a` e `is-b` de toda la página. */
export function setMatchColors(home: string, away: string): void {
  const [a, b] = matchPaint(home, away);
  const root = document.documentElement;
  root.style.setProperty('--team-a', a);
  root.style.setProperty('--team-b', b);
  root.classList.add('team-colors');
}
/** Vuelve a los colores del tema (vistas que no enfrentan a dos equipos). */
export function clearMatchColors(): void {
  const root = document.documentElement;
  root.style.removeProperty('--team-a');
  root.style.removeProperty('--team-b');
  root.classList.remove('team-colors');
}
