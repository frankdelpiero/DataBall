/**
 * Evalúa los pronósticos guardados en predicciones/*.json contra los resultados.
 *
 *   npx tsx scripts/evaluar-pronosticos.ts            → todos los ficheros de predicciones/
 *   npx tsx scripts/evaluar-pronosticos.ts 2026-12    → solo predicciones/2026-12.json
 *
 * Mercados evaluados (solo los partidos con resultado verificado):
 *   1X2      → pick_1x2 frente al marcador final.
 *   goles    → goles.mercado (over/under) y goles.linea frente al total de goles.
 *   ambos marcan → se pronostica «sí» si ambos_marcan_prob ≥ 50.
 *   córners y tarjetas → solo si el fichero trae resultado_corners / resultado_tarjetas
 *                        (tarjetas_fiable = false excluye el partido de tarjetas).
 *   Además compara el total esperado por el modelo con el real (sesgo y error medio).
 */

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { beatsLeague } from '../src/model/recommend';

type Side = 'local' | 'empate' | 'visitante';
type Mercado = 'over' | 'under';

interface Linea {
  mercado: Mercado;
  linea: number;
  prob: number;
  /** Frecuencia de esa línea en la liga (%), desde que se guarda. */
  media_liga?: number | null;
}

interface Partido {
  liga: string;
  jornada: string;
  local: string;
  visitante: string;
  pick_1x2: Side | null;
  prob_pick_1x2: number | null;
  goles: Linea | null;
  ambos_marcan_prob: number | null;
  corners: Linea | null;
  tarjetas: Linea | null;
  resultado: { local: number; visitante: number; fuente?: string } | null;
  resultado_corners: number | null;
  resultado_tarjetas: number | null;
  /** false = las amarillas de la fuente no son fiables y el partido se excluye de tarjetas. */
  tarjetas_fiable?: boolean;
  esperado?: { goles: number; corners: number; tarjetas: number };
  nota?: string;
}

interface Fichero {
  partidos: Partido[];
}

interface Tally {
  hit: number;
  n: number;
}

const add = (t: Tally, ok: boolean) => {
  t.n += 1;
  if (ok) t.hit += 1;
};
const pct = (t: Tally) => (t.n === 0 ? '—' : `${t.hit}/${t.n} (${Math.round((100 * t.hit) / t.n)} %)`);

function lineaHit(l: Linea, total: number): boolean {
  return l.mercado === 'over' ? total > l.linea : total < l.linea;
}

function ladoReal(local: number, visitante: number): Side {
  if (local > visitante) return 'local';
  if (visitante > local) return 'visitante';
  return 'empate';
}

const dir = resolve(process.cwd(), 'predicciones');
const filtro = process.argv[2];
if (!existsSync(dir)) {
  console.error(`No existe la carpeta ${dir}`);
  process.exit(1);
}
const ficheros = readdirSync(dir)
  .filter((f) => f.endsWith('.json') && (!filtro || f.startsWith(filtro)))
  .sort();

const partidos: Partido[] = [];
for (const f of ficheros) {
  const doc = JSON.parse(readFileSync(join(dir, f), 'utf8')) as Fichero;
  partidos.push(...doc.partidos);
}

const pendientes = partidos.filter((p) => p.resultado === null);
const evaluados = partidos.filter((p) => p.resultado !== null);

interface Fila {
  liga: string;
  txt: string;
  x1: Tally;
  goles: Tally;
  btts: Tally;
  corners: Tally;
  tarjetas: Tally;
}

const porLiga = new Map<string, Fila>();
const fila = (liga: string): Fila => {
  let f = porLiga.get(liga);
  if (!f) {
    f = {
      liga,
      txt: '',
      x1: { hit: 0, n: 0 },
      goles: { hit: 0, n: 0 },
      btts: { hit: 0, n: 0 },
      corners: { hit: 0, n: 0 },
      tarjetas: { hit: 0, n: 0 },
    };
    porLiga.set(liga, f);
  }
  return f;
};

const total: Omit<Fila, 'liga' | 'txt'> = {
  x1: { hit: 0, n: 0 },
  goles: { hit: 0, n: 0 },
  btts: { hit: 0, n: 0 },
  corners: { hit: 0, n: 0 },
  tarjetas: { hit: 0, n: 0 },
};
const bandas = new Map<string, { t: Tally; prob: number }>();
const overUnder = { over: { hit: 0, n: 0 }, under: { hit: 0, n: 0 } };
const probGoles: number[] = [];
const probX1: number[] = [];

for (const p of evaluados) {
  const r = p.resultado!;
  const total_goles = r.local + r.visitante;
  const f = fila(p.liga);

  if (p.pick_1x2 !== null) {
    const ok = p.pick_1x2 === ladoReal(r.local, r.visitante);
    add(f.x1, ok);
    add(total.x1, ok);
    if (p.prob_pick_1x2 !== null) probX1.push(p.prob_pick_1x2);
  }

  if (p.goles !== null) {
    const okGoles = lineaHit(p.goles, total_goles);
    add(f.goles, okGoles);
    add(total.goles, okGoles);
    probGoles.push(p.goles.prob);
    add(overUnder[p.goles.mercado], okGoles);
    const clave = p.goles.prob < 70 ? '60-70' : p.goles.prob < 80 ? '70-80' : '80+';
    const b = bandas.get(clave) ?? { t: { hit: 0, n: 0 }, prob: 0 };
    add(b.t, okGoles);
    b.prob += p.goles.prob;
    bandas.set(clave, b);
  }

  if (p.ambos_marcan_prob !== null) {
    const ok = (p.ambos_marcan_prob >= 50) === (r.local > 0 && r.visitante > 0);
    add(f.btts, ok);
    add(total.btts, ok);
  }
}

// Córners y tarjetas: solo cuando haya resultado de esos mercados en el fichero.
interface Serie {
  esperado: number[];
  real: number[];
  over: Tally;
  under: Tally;
}
const serieCorners: Serie = { esperado: [], real: [], over: { hit: 0, n: 0 }, under: { hit: 0, n: 0 } };
const serieTarjetas: Serie = { esperado: [], real: [], over: { hit: 0, n: 0 }, under: { hit: 0, n: 0 } };
let tarjetasExcluidas = 0;

for (const p of partidos) {
  if (p.corners && p.resultado_corners !== null) {
    const ok = lineaHit(p.corners, p.resultado_corners);
    add(fila(p.liga).corners, ok);
    add(total.corners, ok);
    add(serieCorners[p.corners.mercado], ok);
    if (p.esperado) {
      serieCorners.esperado.push(p.esperado.corners);
      serieCorners.real.push(p.resultado_corners);
    }
  }
  if (p.tarjetas && p.resultado_tarjetas !== null) {
    if (p.tarjetas_fiable === false) {
      tarjetasExcluidas += 1;
      continue;
    }
    const ok = lineaHit(p.tarjetas, p.resultado_tarjetas);
    add(fila(p.liga).tarjetas, ok);
    add(total.tarjetas, ok);
    add(serieTarjetas[p.tarjetas.mercado], ok);
    if (p.esperado) {
      serieTarjetas.esperado.push(p.esperado.tarjetas);
      serieTarjetas.real.push(p.resultado_tarjetas);
    }
  }
}

const media = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

console.log(`Partidos en ${ficheros.length} fichero(s): ${partidos.length}. Con resultado: ${evaluados.length}. Pendientes: ${pendientes.length}.\n`);

console.log('Aciertos por liga');
console.log('Liga            1X2                 Goles               Ambos marcan        Córners             Tarjetas');
for (const f of porLiga.values()) {
  console.log(
    `${f.liga.padEnd(15)} ${pct(f.x1).padEnd(19)} ${pct(f.goles).padEnd(19)} ${pct(f.btts).padEnd(19)} ${pct(f.corners).padEnd(19)} ${pct(f.tarjetas)}`,
  );
}
console.log(
  `TOTAL           ${pct(total.x1).padEnd(19)} ${pct(total.goles).padEnd(19)} ${pct(total.btts).padEnd(19)} ${pct(total.corners).padEnd(19)} ${pct(total.tarjetas)}`,
);

console.log('\nGoles: Over frente a Under');
console.log(`  Over  ${pct(overUnder.over)}   Under ${pct(overUnder.under)}`);

console.log('\nGoles: acierto por banda de probabilidad');
for (const clave of ['60-70', '70-80', '80+']) {
  const b = bandas.get(clave);
  if (!b) continue;
  console.log(`  ${clave.padEnd(6)} ${pct(b.t).padEnd(18)} probabilidad media ${Math.round(b.prob / b.t.n)} %`);
}

if (probGoles.length) {
  console.log(`\nCalibración: probabilidad media de los pronósticos de goles ${Math.round(media(probGoles))} %, acierto real ${Math.round((100 * total.goles.hit) / total.goles.n)} %.`);
}
if (probX1.length) {
  console.log(`Calibración: probabilidad media del favorito 1X2 ${Math.round(media(probX1))} %, acierto real ${Math.round((100 * total.x1.hit) / total.x1.n)} %.`);
}

function resumenSerie(nombre: string, t: Tally, s: Serie) {
  if (t.n === 0) return;
  console.log(`\n${nombre}: ${pct(t)}   Over ${pct(s.over)}   Under ${pct(s.under)}`);
  if (s.esperado.length) {
    const sesgo = media(s.real) - media(s.esperado);
    const mae = media(s.real.map((r, i) => Math.abs(r - s.esperado[i])));
    const m = media(s.real);
    const maeConst = media(s.real.map((r) => Math.abs(r - m)));
    console.log(
      `  total esperado ${media(s.esperado).toFixed(2)} frente a real ${m.toFixed(2)} (sesgo ${sesgo >= 0 ? '+' : ''}${sesgo.toFixed(2)}); error medio ${mae.toFixed(2)} frente a ${maeConst.toFixed(2)} si se predijera la media`,
    );
  }
}
resumenSerie('Córners', total.corners, serieCorners);
resumenSerie('Tarjetas (amarillas)', total.tarjetas, serieTarjetas);
// Recomendaciones que superaban claramente a la liga frente al resto.
const contra = { aporta: { t: { hit: 0, n: 0 }, liga: 0 }, resto: { t: { hit: 0, n: 0 }, liga: 0 } };
for (const p of evaluados) {
  const mercados: [Linea | null, number | null][] = [
    [p.goles, p.resultado!.local + p.resultado!.visitante],
    [p.corners, p.resultado_corners],
    [p.tarjetas, p.tarjetas_fiable === false ? null : p.resultado_tarjetas],
  ];
  for (const [l, real] of mercados) {
    if (!l || real === null || l.media_liga == null) continue;
    const g = contra[beatsLeague({ side: l.mercado, line: l.linea, prob: l.prob / 100 }, l.media_liga / 100) ? 'aporta' : 'resto'];
    add(g.t, lineaHit(l, real));
    g.liga += l.media_liga;
  }
}
if (contra.aporta.t.n + contra.resto.t.n > 0) {
  console.log('\nFrente a la media de la liga (goles, córners y tarjetas)');
  for (const [nombre, g] of [['Por encima de la liga', contra.aporta], ['En línea con la liga', contra.resto]] as const) {
    if (g.t.n) console.log(`  ${nombre.padEnd(22)} ${pct(g.t).padEnd(18)} la liga da ${Math.round(g.liga / g.t.n)} %`);
  }
}
if (tarjetasExcluidas) console.log(`  (${tarjetasExcluidas} partidos excluidos de tarjetas por datos no fiables)`);

if (pendientes.length) {
  console.log('\nSin resultado verificado:');
  for (const p of pendientes) {
    console.log(`  ${p.liga} J${p.jornada}: ${p.local} - ${p.visitante}${p.nota ? ` (${p.nota})` : ''}`);
  }
}
