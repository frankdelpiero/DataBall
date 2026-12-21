/**
 * Rellena los resultados de predicciones/*.json con los partidos de public/data/leagues.
 *
 *   npx tsx scripts/actualizar-resultados.ts
 *
 * Usa los nombres de equipos_datos y la fecha del partido (±2 días). Solo toca registros sin
 * resultado o sin córners / amarillas; nunca sobrescribe un dato ya puesto. Conviene lanzarlo
 * después de npm run ingest (lo hace la actualización semanal).
 */

import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { LeagueData, Match } from '../src/types';

interface Registro {
  liga_id?: string;
  fecha_partido?: string;
  local: string;
  visitante: string;
  equipos_datos?: { local: string; visitante: string };
  resultado: { local: number; visitante: number; fuente?: string } | null;
  resultado_corners: number | null;
  resultado_tarjetas: number | null;
  resultado_rojas?: number | null;
}

const root = process.cwd();
const dir = resolve(root, 'predicciones');
const leagues = new Map<string, LeagueData | null>();
const loadLeague = (id: string) => {
  if (!leagues.has(id)) {
    const f = resolve(root, 'public', 'data', 'leagues', `${id}.json`);
    leagues.set(id, existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')) as LeagueData) : null);
  }
  return leagues.get(id)!;
};
const days = (a: string, b: string) => Math.abs(new Date(a.slice(0, 10)).getTime() - new Date(b.slice(0, 10)).getTime()) / 86400000;

let filled = 0, pending = 0;
for (const f of readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
  const path = join(dir, f);
  const doc = JSON.parse(readFileSync(path, 'utf8')) as { partidos: Registro[] };
  let changed = false;
  for (const r of doc.partidos) {
    const needs = r.resultado === null || r.resultado_corners === null || r.resultado_tarjetas === null;
    if (!needs) continue;
    if (!r.liga_id || !r.fecha_partido || !r.equipos_datos) {
      pending++;
      continue;
    }
    const data = loadLeague(r.liga_id);
    const m: Match | undefined = data?.matches.find(
      (x) => x.home === r.equipos_datos!.local && x.away === r.equipos_datos!.visitante && days(x.date, r.fecha_partido!) <= 2,
    );
    if (!m) {
      if (r.resultado === null) pending++;
      continue;
    }
    if (r.resultado === null) {
      r.resultado = { local: m.homeGoals, visitante: m.awayGoals, fuente: 'DataBall (football-data.co.uk / ESPN)' };
      changed = true;
      filled++;
    }
    if (r.resultado_corners === null && m.homeCorners !== null && m.awayCorners !== null) {
      r.resultado_corners = m.homeCorners + m.awayCorners;
      changed = true;
    }
    if (r.resultado_tarjetas === null && m.homeYellow !== null && m.awayYellow !== null) {
      r.resultado_tarjetas = m.homeYellow + m.awayYellow;
      changed = true;
    }
    if ((r.resultado_rojas ?? null) === null && m.homeRed !== null && m.awayRed !== null) {
      r.resultado_rojas = m.homeRed + m.awayRed;
      changed = true;
    }
  }
  if (changed) writeFileSync(path, JSON.stringify(doc, null, 2) + '\n');
}
console.log(`Resultados nuevos: ${filled}. Partidos aún sin resultado: ${pending}.`);
