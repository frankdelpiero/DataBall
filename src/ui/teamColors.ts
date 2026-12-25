/**
 * Colores de equipo para las gráficas: el principal de la camiseta si se distingue del fondo. Si no
 * (Real Madrid en tema claro), se usa el secundario o se ajusta la luminosidad. Cada color se calcula
 * para los dos temas y el CSS elige, así que cambiar de tema no obliga a redibujar.
 */
import { kitFor } from './kits';

type Rgb = [number, number, number];
type Theme = 'light' | 'dark';
/** Color en tema claro y en tema oscuro. */
export interface Paint {
  light: string;
  dark: string;
}

const toRgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const toHex = (c: Rgb) => `#${c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
const dist = (a: Rgb, b: Rgb) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Superficie de cada tema (--color-superficie en tokens.css) y contraste mínimo con ella. */
const SURFACE: Record<Theme, string> = { light: '#ffffff', dark: '#18201b' };
const MIN_CONTRAST: Record<Theme, number> = { light: 1.7, dark: 2 };
const NEUTRAL: Record<Theme, string> = { light: '#6b7570', dark: '#a9b4ae' };
/** Distancia mínima (RGB, 0 a 441) para considerar que dos colores se distinguen. */
const MIN_DISTANCE = 110;

function luminance(c: Rgb): number {
  const [r, g, b] = c.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(toRgb(a)), luminance(toRgb(b))];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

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

/** El color, ajustado si hace falta para verse sobre el fondo; null si es un blanco o negro que no se ve. */
function visible(hex: string, theme: Theme): string | null {
  const ok = (c: string) => contrast(c, SURFACE[theme]) >= MIN_CONTRAST[theme];
  if (ok(hex)) return hex;
  const rgb = toRgb(hex);
  if (Math.max(...rgb) - Math.min(...rgb) < 30) return null;
  const [h, s, l] = toHsl(rgb);
  for (let step = 0.03; step < 1; step += 0.03) {
    const c = toHex(fromHsl(h, s, theme === 'light' ? l - step : l + step));
    if (ok(c)) return c;
  }
  return null;
}

function paintFor(team: string, theme: Theme, avoid?: string): string {
  const kit = kitFor(team);
  const options = [kit.primary, kit.secondary].flatMap((c) => visible(c, theme) ?? []);
  if (!avoid) return options[0] ?? NEUTRAL[theme];
  const far = options.find((c) => dist(toRgb(c), toRgb(avoid)) >= MIN_DISTANCE);
  if (far) return far;
  // Ni el principal ni el secundario se distinguen del rival: el opuesto al suyo
  const [h, s] = toHsl(toRgb(avoid));
  return visible(toHex(fromHsl((h + 180) % 360, Math.max(0.65, s), 0.5)), theme) ?? NEUTRAL[theme];
}

export function teamPaint(team: string): Paint {
  return { light: paintFor(team, 'light'), dark: paintFor(team, 'dark') };
}

/** Colores de local y visitante, evitando que se confundan. */
export function matchPaint(home: string, away: string): [Paint, Paint] {
  const h = teamPaint(home);
  return [h, { light: paintFor(away, 'light', h.light), dark: paintFor(away, 'dark', h.dark) }];
}

/** Fija los colores de local y visitante que usan las marcas `is-a` e `is-b` de toda la página. */
export function setMatchColors(home: string, away: string): void {
  const root = document.documentElement.style;
  matchPaint(home, away).forEach((p, i) => {
    root.setProperty(`--team-${i ? 'b' : 'a'}-light`, p.light);
    root.setProperty(`--team-${i ? 'b' : 'a'}-dark`, p.dark);
  });
}
/** Vuelve a los colores del tema (vistas que no enfrentan a dos equipos). */
export function clearMatchColors(): void {
  for (const k of ['a-light', 'a-dark', 'b-light', 'b-dark']) document.documentElement.style.removeProperty(`--team-${k}`);
}
