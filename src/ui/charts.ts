/**
 * Gráficas SVG sin dependencias. Los colores salen de clases (is-a, is-b…) que usan los tokens
 * del tema, así que el modo claro y el oscuro funcionan sin redibujar.
 */
import type { Zones } from '../analysis/metrics';
import { h, type Attrs } from './dom';
import type { Paint } from './teamColors';

/**
 * Color de una marca: a = equipo local o serie única, b = visitante, hl = destacado,
 * rest = contexto; x e y = dos medidas que no identifican equipos.
 */
export type Tone = 'a' | 'b' | 'hl' | 'rest' | 'x' | 'y';
/** Fila del globo: [etiqueta, valor, color]. */
export type TipRow = [string, string, Tone?];

const SVG_NS = 'http://www.w3.org/2000/svg';
type SvgChild = Node | string | null | false;
function s(tag: string, attrs: Attrs = {}, ...children: SvgChild[]): SVGElement {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (typeof v === 'function') el.addEventListener(k.replace(/^on/, '').toLowerCase(), v);
    else el.setAttribute(k, String(v));
  }
  for (const c of children) if (c) el.append(c);
  return el;
}

const formats = new Map<number, Intl.NumberFormat>();
export function fmt(v: number | null | undefined, decimals = 0): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  let f = formats.get(decimals);
  if (!f) {
    f = new Intl.NumberFormat('es-ES', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    formats.set(decimals, f);
  }
  return f.format(v);
}

/* ------------------------------- Montaje -------------------------------- */

const drawers = new WeakMap<Element, (el: HTMLElement, width: number) => void>();
const widths = new WeakMap<Element, number>();
function draw(el: HTMLElement): void {
  const w = Math.floor(el.clientWidth);
  if (!w || widths.get(el) === w) return;
  widths.set(el, w);
  drawers.get(el)?.(el, w);
}
const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver((es) => es.forEach((e) => draw(e.target as HTMLElement)));

/** Hueco de una gráfica: se dibuja al conocer su ancho y se adapta si cambia. */
function chart(fn: (el: HTMLElement, width: number) => void): HTMLElement {
  const el = h('div', { class: 'chart' });
  drawers.set(el, fn);
  observer?.observe(el);
  return el;
}
/** Dibuja ya las gráficas de un contenedor recién insertado (evita saltos de altura). */
export function mountCharts(root: ParentNode): void {
  root.querySelectorAll<HTMLElement>('.chart').forEach(draw);
}

/* -------------------------------- Globo --------------------------------- */

let tip: HTMLElement | null = null;
export function hideTip(): void {
  tip?.classList.remove('is-on');
}
function showTip(x: number, y: number, title: string, rows: TipRow[]): void {
  if (!tip) {
    tip = h('div', { class: 'tip', 'aria-hidden': 'true' });
    document.body.append(tip);
    window.addEventListener('scroll', hideTip, { passive: true, capture: true });
  }
  tip.replaceChildren(
    h('strong', null, title),
    ...rows.map(([label, value, tone]) =>
      h('div', null, tone ? h('i', { class: `key is-${tone}` }) : null, value ? h('b', null, value) : null, h('span', null, label)),
    ),
  );
  tip.classList.add('is-on');
  const r = tip.getBoundingClientRect();
  tip.style.left = `${Math.max(8, Math.min(x + 14, window.innerWidth - r.width - 8))}px`;
  tip.style.top = `${y + r.height + 24 > window.innerHeight ? Math.max(8, y - r.height - 12) : y + 16}px`;
}
/** Atributos para que una marca enseñe el globo con ratón, dedo o teclado. */
export function withTip(title: string, rows: TipRow[]): Attrs {
  return {
    tabindex: 0,
    role: 'img',
    'aria-label': `${title}: ${rows.map(([l, v]) => `${l} ${v}`.trim()).join(', ')}`,
    onpointermove: ((e: PointerEvent) => showTip(e.clientX, e.clientY, title, rows)) as EventListener,
    onpointerleave: hideTip,
    onfocus: ((e: FocusEvent) => {
      const r = (e.currentTarget as Element).getBoundingClientRect();
      showTip(r.left + r.width / 2, r.bottom - 8, title, rows);
    }) as EventListener,
    onblur: hideTip,
  };
}

export function legend(items: [string, Tone][]): HTMLElement {
  return h('div', { class: 'legend' }, items.map(([label, tone]) => h('span', null, h('i', { class: `swatch is-${tone}` }), label)));
}
export const empty = (text = 'No hay datos con estos filtros.'): HTMLElement => h('p', { class: 'notice' }, text);

/* ------------------------------- Escalas -------------------------------- */

function ticks(min: number, max: number, n: number): { at: number[]; decimals: number } {
  if (min === max) {
    min -= 1;
    max += 1;
  }
  const raw = (max - min) / n;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((m) => m >= raw) ?? 10 * p;
  const at: number[] = [];
  for (let v = Math.floor(min / step + 1e-9) * step; v < max + step * 0.999; v += step) at.push(Number(v.toFixed(10)));
  return { at, decimals: Math.max(0, -Math.floor(Math.log10(step) + 1e-9)) + (step / p === 2.5 ? 1 : 0) };
}
const last = (a: number[]) => a[a.length - 1];
const average = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;

const ctx = document.createElement('canvas').getContext('2d');
function textWidth(t: string, px: number, weight = 400): number {
  if (!ctx) return t.length * px * 0.55;
  ctx.font = `${weight} ${px}px Archivo, system-ui, sans-serif`;
  return ctx.measureText(t).width;
}
/** Tamaño de todo el texto de las gráficas (--texto-s en tokens.css). */
const PX = 13;
/** Color propio de una marca, uno por tema (los lee .tc en analysis.css). */
const paintStyle = (p: Paint) => `--c-light:${p.light};--c-dark:${p.dark}`;
/** El texto en una línea o, si no cabe, en dos lo más parejas posible. */
function wrap(t: string, max: number, px: number): string[] {
  if (textWidth(t, px) <= max) return [t];
  const words = t.split(' ');
  const cuts = words.slice(1).map((_, i) => [words.slice(0, i + 1).join(' '), words.slice(i + 1).join(' ')]);
  const longest = (c: string[]) => Math.max(...c.map((x) => textWidth(x, px)));
  const best = cuts.sort((a, b) => longest(a) - longest(b))[0] ?? [t];
  return best.map((x) => fit(x, max, px));
}
function fit(t: string, max: number, px: number): string {
  if (textWidth(t, px) <= max) return t;
  while (t.length > 1 && textWidth(`${t}…`, px) > max) t = t.slice(0, -1);
  return `${t}…`;
}

/* ------------------------------ Dispersión ------------------------------ */

export interface Axis<T> {
  label: string;
  value: (o: T) => number | null;
  decimals: number;
}
type Box = [number, number, number, number];
const overlaps = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

/** Nube de puntos con las medias de cada eje, que la dividen en cuatro cuadrantes. */
export function scatter<T>(o: {
  rows: readonly T[];
  x: Axis<T>;
  y: Axis<T>;
  name: (r: T) => string;
  tone: (r: T) => Tone;
  tip: (r: T) => TipRow[];
  /** Color propio de la marca (por ejemplo el de su equipo); null usa el del tono. */
  color?: (r: T) => Paint | null;
  /** Rótulo de cada cuadrante. */
  zones?: Zones;
  /** Cuántos nombres se escriben como máximo. */
  labels: number;
  onPick?: (r: T) => void;
}): HTMLElement {
  return chart((el, W) => {
    const pts = o.rows.flatMap((r) => {
      const [x, y] = [o.x.value(r), o.y.value(r)];
      return x === null || y === null ? [] : [{ r, x, y, px: 0, py: 0, far: 0, tone: o.tone(r) }];
    });
    if (!pts.length) return el.replaceChildren(empty());
    const H = Math.round(Math.max(330, Math.min(520, W * 0.64)));
    const tx = ticks(Math.min(...pts.map((p) => p.x)), Math.max(...pts.map((p) => p.x)), W < 500 ? 4 : 7);
    const ty = ticks(Math.min(...pts.map((p) => p.y)), Math.max(...pts.map((p) => p.y)), 6);
    const left = 32 + Math.max(...ty.at.map((t) => textWidth(fmt(t, ty.decimals), PX)));
    const [right, top, bottom] = [16, 16, 46];
    const X = (v: number) => left + ((v - tx.at[0]) / (last(tx.at) - tx.at[0])) * (W - left - right);
    const Y = (v: number) => H - bottom - ((v - ty.at[0]) / (last(ty.at) - ty.at[0])) * (H - top - bottom);

    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': `${o.y.label} frente a ${o.x.label}` });
    for (const t of tx.at) svg.append(s('line', { class: 'grid', x1: X(t), x2: X(t), y1: top, y2: H - bottom }), s('text', { x: X(t), y: H - bottom + 17, 'text-anchor': 'middle' }, fmt(t, tx.decimals)));
    for (const t of ty.at) svg.append(s('line', { class: 'grid', x1: left, x2: W - right, y1: Y(t), y2: Y(t) }), s('text', { x: left - 8, y: Y(t) + 4, 'text-anchor': 'end' }, fmt(t, ty.decimals)));
    svg.append(
      s('text', { class: 'axis', x: (left + W - right) / 2, y: H - 7, 'text-anchor': 'middle' }, o.x.label),
      s('text', { class: 'axis', transform: `translate(13 ${(top + H - bottom) / 2}) rotate(-90)`, 'text-anchor': 'middle' }, o.y.label),
    );
    const [ax, ay] = [average(pts.map((p) => p.x)), average(pts.map((p) => p.y))];
    svg.append(s('line', { class: 'mean', x1: X(ax), x2: X(ax), y1: top, y2: H - bottom }), s('line', { class: 'mean', x1: left, x2: W - right, y1: Y(ay), y2: Y(ay) }));

    const [dx, dy] = [last(tx.at) - tx.at[0], last(ty.at) - ty.at[0]];
    for (const p of pts) {
      p.px = X(p.x);
      p.py = Y(p.y);
      p.far = Math.hypot((p.x - ax) / dx, (p.y - ay) / dy);
    }
    // Se dibujan y rotulan al final los destacados y, antes, los que más se alejan de la media
    const marked = (t: Tone) => (pts.some((p) => p.tone === 'rest') ? t !== 'rest' : t === 'hl');
    pts.sort((a, b) => Number(marked(a.tone)) - Number(marked(b.tone)) || a.far - b.far);
    const R = pts.length > 120 ? 4 : 5.5;
    const boxOf = (p: (typeof pts)[number]): Box => [p.px - R, p.py - R, p.px + R, p.py + R];
    const taken: { box: Box; owner: unknown }[] = pts.map((p) => ({ box: boxOf(p), owner: p }));
    const free = (b: Box, owner?: unknown) => !taken.some((t) => t.owner !== owner && overlaps(b, t.box));

    // Rótulos de los cuadrantes: en la esquina o, si hay puntos, en el hueco libre más cercano a ella
    (o.zones ?? []).forEach((zone, i) => {
      if (!zone) return;
      const [end, low] = [i % 2 === 1, i > 1];
      const room = (end ? W - right - X(ax) : X(ax) - left) - 9;
      if (room < 60) return;
      const text = wrap(zone, room, PX);
      const w = Math.max(...text.map((t) => textWidth(t, PX)));
      const tall = (text.length - 1) * 15;
      const xs = end ? [W - right - w - 6, X(ax) + 6] : [left + 6, X(ax) - w - 6];
      const [first, limit] = low ? [H - bottom - 8 - tall, Y(ay) + 14] : [top + 14, Y(ay) - 6 - tall];
      const rows = Array.from({ length: 6 }, (_, k) => first + (low ? -16 : 16) * k).filter((y) => (low ? y >= limit : y <= limit));
      const spots = rows.flatMap((y) => xs.map((x): [number, number] => [x, y])).filter(([x]) => x >= left && x + w <= W);
      const boxAt = ([x, y]: [number, number]): Box => [x - 2, y - 11, x + w + 2, y + 3 + tall];
      const at = spots.find((q) => free(boxAt(q)));
      if (!at) return;
      taken.push({ box: boxAt(at), owner: null });
      const anchor = end ? { x: at[0] + w, 'text-anchor': 'end' } : { x: at[0] };
      text.forEach((t, k) => svg.append(s('text', { class: 'zone', ...anchor, y: at[1] + k * 15 }, t)));
    });

    const meanLabel = (text: string, spots: (w: number) => [number, number][]) => {
      const w = textWidth(text, PX);
      const box = ([x, y]: [number, number]): Box => [x, y - 10, x + w, y + 3];
      const at = spots(w).find((q) => free(box(q)));
      if (!at) return;
      taken.push({ box: box(at), owner: null });
      svg.append(s('text', { class: 'halo', x: at[0], y: at[1] }, text));
    };
    meanLabel(`media ${fmt(ax, o.x.decimals)}`, (w) => [H - bottom - 6, top + 10, H - bottom - 24, top + 28, H - bottom - 42, top + 46].flatMap((y): [number, number][] => [[X(ax) + 5, y], [X(ax) - w - 5, y]]));
    meanLabel(`media ${fmt(ay, o.y.decimals)}`, (w) => [[W - right - w - 2, Y(ay) - 5], [W - right - w - 2, Y(ay) + 13], [left + 4, Y(ay) - 5], [left + 4, Y(ay) + 13]]);

    for (const p of pts) {
      const own = p.tone === 'hl' ? null : (o.color?.(p.r) ?? null);
      svg.append(s('circle', { class: `dot is-${p.tone}${own ? ' tc' : ''}`, style: own ? paintStyle(own) : null, cx: p.px, cy: p.py, r: marked(p.tone) ? R + 1.5 : R }));
    }
    let left_ = o.labels;
    for (const p of [...pts].reverse()) {
      if (left_ <= 0) break;
      const text = o.name(p.r);
      const w = textWidth(text, PX, 700);
      for (const [ox, oy, anchor] of [[9, 4, 'start'], [-9, 4, 'end'], [0, -10, 'middle'], [0, 19, 'middle']] as const) {
        const x0 = p.px + ox - (anchor === 'end' ? w : anchor === 'middle' ? w / 2 : 0);
        const box: Box = [x0 - 1, p.py + oy - 11, x0 + w + 1, p.py + oy + 3];
        if (box[0] < left || box[2] > W - 2 || box[1] < 2 || box[3] > H - bottom || !free(box, p)) continue;
        svg.append(s('text', { class: 'name halo', x: p.px + ox, y: p.py + oy, 'text-anchor': anchor }, text));
        taken.push({ box, owner: null });
        left_--;
        break;
      }
    }

    // Responde el punto más cercano al puntero: no hace falta acertar encima
    const ring = s('circle', { class: 'ring-mark', r: R + 4 });
    svg.append(ring);
    const nearest = (e: PointerEvent | MouseEvent) => {
      const b = svg.getBoundingClientRect();
      const k = W / b.width;
      let best: (typeof pts)[number] | null = null;
      let d = 900;
      for (const p of pts) {
        const q = (p.px - (e.clientX - b.left) * k) ** 2 + (p.py - (e.clientY - b.top) * k) ** 2;
        if (q < d) [d, best] = [q, p];
      }
      return best;
    };
    svg.addEventListener('pointermove', (e) => {
      const p = nearest(e);
      ring.classList.toggle('is-on', !!p);
      svg.style.cursor = p && o.onPick ? 'pointer' : '';
      if (!p) return hideTip();
      ring.setAttribute('cx', String(p.px));
      ring.setAttribute('cy', String(p.py));
      showTip(e.clientX, e.clientY, o.name(p.r), o.tip(p.r));
    });
    svg.addEventListener('pointerleave', () => {
      ring.classList.remove('is-on');
      hideTip();
    });
    if (o.onPick) svg.addEventListener('click', (e) => { const p = nearest(e); if (p) o.onPick?.(p.r); });
    el.replaceChildren(svg);
  });
}

/* ------------------------------- Ranking -------------------------------- */

/** Barras horizontales ordenadas, con la media como referencia. */
export function ranking<T>(o: {
  rows: readonly T[];
  value: (r: T) => number;
  decimals: number;
  name: (r: T) => string;
  sub?: (r: T) => string | null;
  icon?: (r: T) => HTMLElement;
  tone: (r: T) => Tone;
  color?: (r: T) => Paint | null;
  tip: (r: T) => TipRow[];
  mean?: number | null;
}): HTMLElement {
  if (!o.rows.length) return empty();
  const vals = o.rows.map(o.value);
  const min = Math.min(0, ...vals);
  const span = Math.max(0, ...vals) - min || 1;
  const pos = (v: number) => ((v - min) / span) * 100;
  return h(
    'div',
    { class: 'rank' },
    o.rows.map((r, i) => {
      const v = vals[i];
      const from = Math.min(pos(0), pos(v));
      const own = o.tone(r) === 'hl' ? null : (o.color?.(r) ?? null);
      return h(
        'div',
        { class: 'rank__row', ...withTip(o.name(r), o.tip(r)) },
        h('span', { class: 'rank__name' }, o.icon?.(r), h('span', null, o.name(r), o.sub?.(r) ? h('small', null, o.sub(r)) : null)),
        h(
          'span',
          { class: 'rank__track' },
          h('i', { class: `rank__bar is-${o.tone(r)}${v < 0 ? ' is-neg' : ''}${own ? ' tc' : ''}`, style: `${own ? `${paintStyle(own)};` : ''}left:${from}%;width:${Math.abs(pos(v) - pos(0))}%` }),
          o.mean == null ? null : h('i', { class: 'rank__mean', style: `left:${pos(o.mean)}%` }),
        ),
        h('b', null, fmt(v, o.decimals)),
      );
    }),
    o.mean == null ? null : h('p', { class: 'muted small rank__note' }, h('i', { class: 'rank__mean' }), `Media: ${fmt(o.mean, o.decimals)}`),
  );
}

/* ---------------------------- Barras espejo ----------------------------- */

export interface MirrorRow {
  label: string;
  a: number | null;
  b: number | null;
  textA: string;
  textB: string;
  lowerBetter?: boolean;
  tip?: Attrs;
}
/**
 * Filas enfrentadas local / visitante: una barra partida según lo que suma cada uno, con la mitad marcada.
 * En negrita, quien sale mejor. Con valores negativos no hay reparto posible y solo se muestran las cifras.
 */
export function mirror(rows: MirrorRow[]): HTMLElement {
  const best = (x: number | null, y: number | null, low?: boolean) => x !== null && y !== null && x !== y && (low ? x < y : x > y);
  return h(
    'div',
    { class: 'versus' },
    rows.map((r) => {
      const [a, b] = [r.a ?? 0, r.b ?? 0];
      const share = a >= 0 && b >= 0 && a + b > 0 ? (100 * a) / (a + b) : null;
      return h(
        'div',
        { class: 'versus__row', ...(r.tip ?? {}) },
        h('b', { class: best(r.a, r.b, r.lowerBetter) ? 'is-best' : '' }, r.textA),
        h('span', { class: 'versus__label' }, r.label),
        h('b', { class: best(r.b, r.a, r.lowerBetter) ? 'is-best' : '' }, r.textB),
        share === null
          ? null
          : h('span', { class: 'versus__bar' }, h('i', { class: 'is-a', style: `width:${share.toFixed(1)}%` }), h('i', { class: 'is-b', style: `width:${(100 - share).toFixed(1)}%` })),
      );
    }),
  );
}

/* ------------------------------- Columnas ------------------------------- */

/** Columnas agrupadas para medidas con la misma unidad. */
export function columns<T>(o: { rows: readonly T[]; name: (r: T) => string; series: { label: string; tone: Tone; value: (r: T) => number }[] }): HTMLElement {
  if (!o.rows.length) return empty();
  const plot = chart((el, W) => {
    const [H, left, top, bottom] = [280, 34, 10, 50];
    const t = ticks(0, Math.max(1, ...o.rows.flatMap((r) => o.series.map((q) => q.value(r)))), 5);
    const band = (W - left) / o.rows.length;
    const bw = Math.min(20, band / 3.2);
    const Y = (v: number) => H - bottom - (v / last(t.at)) * (H - top - bottom);
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H });
    for (const v of t.at) svg.append(s('line', { class: v ? 'grid' : 'base', x1: left, x2: W, y1: Y(v), y2: Y(v) }), s('text', { x: left - 6, y: Y(v) + 4, 'text-anchor': 'end' }, fmt(v, t.decimals)));
    o.rows.forEach((r, i) => {
      const cx = left + band * (i + 0.5);
      const g = s('g', withTip(o.name(r), o.series.map((q): TipRow => [q.label, fmt(q.value(r)), q.tone])));
      g.append(s('rect', { x: left + band * i, y: top, width: band, height: H - top, fill: 'transparent' }));
      o.series.forEach((q, k) => {
        const height = H - bottom - Y(q.value(r));
        if (height <= 0) return;
        const c = Math.min(4, height);
        g.append(s('path', { class: `col is-${q.tone}`, d: `M${k ? cx + 1 : cx - bw - 1} ${H - bottom}v${-(height - c)}q0 ${-c} ${c} ${-c}h${bw - 2 * c}q${c} 0 ${c} ${c}v${height - c}z` }));
      });
      const words = o.name(r).split(' ');
      const cut = Math.ceil(words.length / 2);
      [words.slice(0, cut), words.slice(cut)].forEach((w, k) => g.append(s('text', { x: cx, y: H - bottom + 17 + k * 16, 'text-anchor': 'middle' }, fit(w.join(' '), band - 4, PX))));
      svg.append(g);
    });
    el.replaceChildren(svg);
  });
  return h('div', null, legend(o.series.map((q) => [q.label, q.tone])), plot);
}

/* -------------------------------- Líneas -------------------------------- */

export interface LineSeries {
  label: string;
  tone: Tone;
  points: { value: number; label: string }[];
}
export function lines(o: { series: LineSeries[]; xLabel: string; yLabel: string; decimals: number }): HTMLElement {
  const n = Math.max(...o.series.map((q) => q.points.length));
  if (!n) return empty('Sin partidos con xG.');
  const plot = chart((el, W) => {
    const [H, left, right, top, bottom] = [260, 42, 12, 12, 40];
    const all = o.series.flatMap((q) => q.points.map((p) => p.value));
    const t = ticks(Math.min(0, ...all), Math.max(0, ...all), 5);
    const X = (i: number) => left + (n > 1 ? i / (n - 1) : 0.5) * (W - left - right);
    const Y = (v: number) => H - bottom - ((v - t.at[0]) / (last(t.at) - t.at[0])) * (H - top - bottom);
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': o.yLabel });
    for (const v of t.at) svg.append(s('line', { class: v ? 'grid' : 'base', x1: left, x2: W - right, y1: Y(v), y2: Y(v) }), s('text', { x: left - 7, y: Y(v) + 4, 'text-anchor': 'end' }, fmt(v, t.decimals)));
    const step = Math.ceil(n / (W / 55));
    for (let i = 0; i < n; i += step) svg.append(s('text', { x: X(i), y: H - bottom + 18, 'text-anchor': 'middle' }, String(i + 1)));
    svg.append(s('text', { class: 'axis', x: (left + W) / 2, y: H - 4, 'text-anchor': 'middle' }, o.xLabel));
    const cross = s('line', { class: 'cross', y1: top, y2: H - bottom });
    svg.append(cross);
    for (const q of o.series) {
      svg.append(s('path', { class: `line is-${q.tone}`, d: q.points.map((p, i) => `${i ? 'L' : 'M'}${X(i)} ${Y(p.value)}`).join('') }));
      const end = q.points[q.points.length - 1];
      if (end) svg.append(s('circle', { class: `dot is-${q.tone}`, cx: X(q.points.length - 1), cy: Y(end.value), r: 5 }));
    }
    svg.addEventListener('pointermove', (e) => {
      const b = svg.getBoundingClientRect();
      const i = Math.max(0, Math.min(n - 1, Math.round((((e.clientX - b.left) * (W / b.width) - left) / (W - left - right)) * (n - 1))));
      cross.setAttribute('x1', String(X(i)));
      cross.setAttribute('x2', String(X(i)));
      cross.classList.add('is-on');
      showTip(e.clientX, e.clientY, `${o.xLabel} ${i + 1}`, o.series.filter((q) => q.points[i]).map((q): TipRow => [q.points[i].label, fmt(q.points[i].value, o.decimals), q.tone]));
    });
    svg.addEventListener('pointerleave', () => {
      cross.classList.remove('is-on');
      hideTip();
    });
    el.replaceChildren(svg);
  });
  return h('div', null, legend(o.series.map((q) => [q.label, q.tone])), plot);
}

/* -------------------------------- Radar --------------------------------- */

/** Radar de percentiles (0 = centro, 100 = borde). */
export function radar(o: { axes: string[]; series: { label: string; tone: Tone; values: number[]; texts: string[] }[] }): HTMLElement {
  const plot = chart((el, width) => {
    const W = Math.min(width, 480);
    const R = Math.max(64, W / 2 - 84);
    const n = o.axes.length;
    const [cx, cy] = [W / 2, R + 32];
    const H = cy + R + 32;
    const at = (i: number, v: number): [number, number] => {
      const a = (i / n) * 2 * Math.PI - Math.PI / 2;
      return [cx + (Math.cos(a) * R * v) / 100, cy + (Math.sin(a) * R * v) / 100];
    };
    const svg = s('svg', { class: 'radar', viewBox: `0 0 ${W} ${H}`, width: W, height: H });
    for (const v of [25, 50, 75, 100]) svg.append(s('polygon', { class: 'grid', points: o.axes.map((_, i) => at(i, v).join()).join(' ') }));
    o.axes.forEach((label, i) => {
      const [x, y] = at(i, 100);
      const [lx, ly] = at(i, 100 + 1100 / R);
      const anchor = Math.abs(lx - cx) < 12 ? 'middle' : lx > cx ? 'start' : 'end';
      // Si el rótulo no cabe hasta el borde, en dos líneas
      const room = anchor === 'middle' ? 180 : anchor === 'start' ? W - lx : lx;
      const wrapped = wrap(label, room, PX);
      svg.append(
        s('line', { class: 'grid', x1: cx, y1: cy, x2: x, y2: y }),
        ...wrapped.map((t, k) => s('text', { x: lx, y: ly + 4 + (k - (wrapped.length - 1) / 2) * 15, 'text-anchor': anchor }, t)),
      );
    });
    for (const q of o.series) svg.append(s('polygon', { class: `area is-${q.tone}`, points: q.values.map((v, i) => at(i, v).join()).join(' ') }));
    for (const q of o.series) {
      q.values.forEach((v, i) => {
        const [x, y] = at(i, v);
        const rows = o.series.map((z): TipRow => [z.label, `${z.texts[i]} (percentil ${fmt(z.values[i])})`, z.tone]);
        svg.append(s('circle', { class: `dot is-${q.tone}`, cx: x, cy: y, r: 4.5 }), s('circle', { class: 'hit', cx: x, cy: y, r: 13, ...withTip(o.axes[i], rows) }));
      });
    }
    el.replaceChildren(svg);
  });
  return h('div', null, legend(o.series.map((q) => [q.label, q.tone])), plot);
}

/* ------------------------------- Medidor -------------------------------- */

export function gauge(o: { title: string; value: number | null; mean: number; min: number; max: number; tone: Tone }): HTMLElement {
  const [W, R, cx, cy] = [220, 86, 110, 100];
  const f = (v: number) => Math.max(0, Math.min(1, (v - o.min) / (o.max - o.min || 1)));
  const at = (q: number, r = R): [number, number] => [cx + Math.cos(Math.PI * (1 - q)) * r, cy - Math.sin(Math.PI * (1 - q)) * r];
  const arc = (q: number) => `M${at(0).join(' ')}A${R} ${R} 0 0 1 ${at(q).join(' ')}`;
  const [x1, y1] = at(f(o.mean), R - 15);
  const [x2, y2] = at(f(o.mean), R + 15);
  const svg = s(
    'svg',
    { viewBox: `0 0 ${W} 126`, role: 'img', 'aria-label': `${o.title}: ${fmt(o.value, 1)} %, media ${fmt(o.mean, 1)} %` },
    s('path', { class: 'arc', d: arc(1) }),
    o.value !== null && f(o.value) > 0 && s('path', { class: `arc is-${o.tone}`, d: arc(f(o.value)) }),
    s('line', { class: 'arc-mean', x1, y1, x2, y2 }),
    s('text', { class: 'figure', x: cx, y: cy - 10, 'text-anchor': 'middle' }, o.value === null ? '—' : `${fmt(o.value, 1)} %`),
    s('text', { x: cx, y: cy + 8, 'text-anchor': 'middle' }, `media ${fmt(o.mean, 1)} %`),
    s('text', { x: cx - R, y: cy + 20, 'text-anchor': 'middle' }, fmt(o.min)),
    s('text', { x: cx + R, y: cy + 20, 'text-anchor': 'middle' }, fmt(o.max)),
  );
  return h('figure', { class: 'gauge' }, h('figcaption', null, h('i', { class: `swatch is-${o.tone}` }), o.title), h('div', null, svg as unknown as HTMLElement));
}
