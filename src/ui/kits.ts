/**
 * Equipaciones (colores de la camiseta de casa) y participantes de las competiciones UEFA.
 * Datos estáticos: public/data/kits.json y public/data/uefa/participants.json.
 */
import { normName } from './text';

export type KitPattern = 'plain' | 'stripes' | 'hoops' | 'halves' | 'sash' | 'sleeves';

export interface Kit {
  primary: string;
  secondary: string;
  pattern: KitPattern;
  sleeves?: string;
}

export interface Participant {
  name: string;
  country: string;
  countryCode: string;
  leagueId: string | null;
  dataName: string | null;
  kit?: Kit;
}

interface ParticipantsFile {
  season: string;
  updatedAt?: string;
  competitions: Record<string, Participant[]>;
}

const kitByName = new Map<string, Kit>();
const kitByNorm = new Map<string, Kit>();
let participants: ParticipantsFile | null = null;

async function optionalJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) return null;
    // El servidor de desarrollo puede devolver index.html para rutas inexistentes.
    if ((res.headers.get('content-type') ?? '').includes('text/html')) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

const HEX = /^#[0-9a-f]{6}$/i;
const PATTERNS = new Set<KitPattern>(['plain', 'stripes', 'hoops', 'halves', 'sash', 'sleeves']);

function validKit(k: unknown): k is Kit {
  if (!k || typeof k !== 'object') return false;
  const o = k as Record<string, unknown>;
  return (
    typeof o.primary === 'string' &&
    HEX.test(o.primary) &&
    typeof o.secondary === 'string' &&
    HEX.test(o.secondary) &&
    PATTERNS.has(o.pattern as KitPattern) &&
    (o.sleeves === undefined || (typeof o.sleeves === 'string' && HEX.test(o.sleeves)))
  );
}

function addKit(name: string | null | undefined, kit: Kit): void {
  if (!name) return;
  if (!kitByName.has(name)) kitByName.set(name, kit);
  const n = normName(name);
  if (n && !kitByNorm.has(n)) kitByNorm.set(n, kit);
}

let loading: Promise<void> | null = null;

/** Carga equipaciones y participantes una sola vez (si faltan los ficheros, se usan colores generados). */
export function loadKits(): Promise<void> {
  loading ??= (async () => {
    const [kits, parts] = await Promise.all([
      optionalJson<Record<string, Record<string, unknown>>>('./data/kits.json'),
      optionalJson<ParticipantsFile>('./data/uefa/participants.json'),
    ]);
    if (kits) {
      for (const teams of Object.values(kits)) {
        if (!teams || typeof teams !== 'object') continue;
        for (const [team, kit] of Object.entries(teams)) if (validKit(kit)) addKit(team, kit);
      }
    }
    if (parts && parts.competitions && typeof parts.competitions === 'object') {
      participants = parts;
      for (const list of Object.values(parts.competitions)) {
        if (!Array.isArray(list)) continue;
        for (const p of list) {
          if (!validKit(p.kit)) {
            delete p.kit;
            continue;
          }
          addKit(p.dataName, p.kit);
          addKit(p.name, p.kit);
        }
      }
    }
  })();
  return loading;
}

/** Participantes de una competición UEFA (null si no hay lista). */
export function competitionParticipants(compId: string): Participant[] | null {
  const list = participants?.competitions?.[compId];
  return Array.isArray(list) && list.length > 0 ? list : null;
}

export function participantsSeason(): string | null {
  return participants?.season ?? null;
}

/* ------------------------- Color generado (fallback) ------------------------- */

const FALLBACK_COLORS = ['#1f5fbf', '#1c8a4c', '#c62828', '#6a3fb5', '#0b7fa3', '#c2510c', '#b0185d', '#0d8a7d', '#3f4fc4', '#a8650a'];

export function hashColor(team: string): string {
  let hsh = 2166136261;
  for (let i = 0; i < team.length; i++) {
    hsh ^= team.charCodeAt(i);
    hsh = Math.imul(hsh, 16777619);
  }
  return FALLBACK_COLORS[(hsh >>> 0) % FALLBACK_COLORS.length];
}

export function kitFor(team: string): Kit {
  return kitByName.get(team) ?? kitByNorm.get(normName(team)) ?? { primary: hashColor(team), secondary: '#ffffff', pattern: 'plain' };
}

/** Color representativo del equipo (para brillos y barras). */
export function teamColor(team: string): string {
  const k = kitFor(team);
  // Si el color principal es casi blanco o casi negro, usar el secundario como acento.
  const lum = luminance(k.primary);
  if ((lum > 0.85 || lum < 0.03) && luminance(k.secondary) <= 0.85 && luminance(k.secondary) >= 0.03) return k.secondary;
  return k.primary;
}

function luminance(hex: string): number {
  const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
}

/* --------------------------------- Camiseta --------------------------------- */

const SVG_NS = 'http://www.w3.org/2000/svg';
function svg(tag: string, attrs: Record<string, string>): SVGElement {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

/** Silueta de camiseta (viewBox 64×64). */
const SHIRT = 'M23 5 L13 8.5 L3 18 L9.5 28 L16 24 L16 59 L48 59 L48 24 L54.5 28 L61 18 L51 8.5 L41 5 Q32 12 23 5 Z';
const LEFT_SLEEVE = 'M13 8.5 L3 18 L9.5 28 L16 24 L16 12 Z';
const RIGHT_SLEEVE = 'M51 8.5 L61 18 L54.5 28 L48 24 L48 12 Z';
const COLLAR = 'M23 5 Q32 12 41 5';

let shirtSeq = 0;

/** Dibujo SVG de la camiseta de un equipo con sus colores. */
export function shirtSvg(team: string): SVGElement {
  const kit = kitFor(team);
  const id = `shirt-clip-${++shirtSeq}`;
  const root = svg('svg', { viewBox: '0 0 64 64', 'aria-hidden': 'true', focusable: 'false', class: 'shirt__svg' });
  const defs = svg('defs', {});
  const clip = svg('clipPath', { id });
  clip.append(svg('path', { d: SHIRT }));
  defs.append(clip);
  root.append(defs);

  const g = svg('g', { 'clip-path': `url(#${id})` });
  g.append(svg('rect', { x: '0', y: '0', width: '64', height: '64', fill: kit.primary }));
  const sec = kit.secondary;
  switch (kit.pattern) {
    case 'stripes':
      for (const x of [20, 30, 40]) g.append(svg('rect', { x: String(x - 2.5), y: '0', width: '5', height: '64', fill: sec }));
      for (const x of [8, 56]) g.append(svg('rect', { x: String(x - 2.5), y: '0', width: '5', height: '64', fill: sec }));
      break;
    case 'hoops':
      for (const y of [18, 32, 46]) g.append(svg('rect', { x: '0', y: String(y), width: '64', height: '7', fill: sec }));
      break;
    case 'halves':
      g.append(svg('rect', { x: '32', y: '0', width: '32', height: '64', fill: sec }));
      break;
    case 'sash':
      g.append(svg('path', { d: 'M14 10 L24 6 L52 58 L42 62 Z', fill: sec }));
      break;
    default:
      break;
  }
  const sleeveColor = kit.sleeves ?? (kit.pattern === 'sleeves' ? sec : null);
  if (sleeveColor) {
    g.append(svg('path', { d: LEFT_SLEEVE, fill: sleeveColor }), svg('path', { d: RIGHT_SLEEVE, fill: sleeveColor }));
  }
  // Puños y bajo con el color secundario (detalle), y sombreado suave.
  if (kit.pattern === 'plain' || kit.pattern === 'sleeves') {
    g.append(
      svg('path', { d: 'M3 18 L9.5 28', stroke: sec, 'stroke-width': '3.2', fill: 'none' }),
      svg('path', { d: 'M61 18 L54.5 28', stroke: sec, 'stroke-width': '3.2', fill: 'none' }),
    );
  }
  g.append(svg('rect', { x: '0', y: '0', width: '64', height: '64', fill: 'url(#shirt-shade)' }));
  root.append(g);
  root.append(
    svg('path', { d: COLLAR, fill: 'none', stroke: kit.pattern === 'plain' || kit.pattern === 'sleeves' ? sec : '#ffffff', 'stroke-width': '2.6', 'stroke-linecap': 'round' }),
    svg('path', { d: SHIRT, fill: 'none', stroke: 'rgba(0,0,0,0.45)', 'stroke-width': '1.2', 'stroke-linejoin': 'round' }),
  );
  return root;
}

/** Degradado compartido de sombreado (se inserta una vez en el documento). */
export function installShirtDefs(): void {
  if (document.getElementById('shirt-shade')) return;
  const root = svg('svg', { width: '0', height: '0', style: 'position:absolute', 'aria-hidden': 'true' });
  const defs = svg('defs', {});
  const grad = svg('linearGradient', { id: 'shirt-shade', x1: '0', y1: '0', x2: '1', y2: '1' });
  grad.append(
    svg('stop', { offset: '0%', 'stop-color': '#ffffff', 'stop-opacity': '0.18' }),
    svg('stop', { offset: '55%', 'stop-color': '#ffffff', 'stop-opacity': '0' }),
    svg('stop', { offset: '100%', 'stop-color': '#000000', 'stop-opacity': '0.22' }),
  );
  defs.append(grad);
  root.append(defs);
  document.body.append(root);
}
